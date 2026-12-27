import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createVoyagerServer } from '../server/server.mjs';
import { world } from '../shared/flight-state.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { benchmarkDevices, chromiumOptions, sampleScene } from './frame-sample.mjs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import * as THREE from 'three';

const baselineIndex = process.argv.indexOf('--baseline');
const hardware = process.argv.includes('--hardware');
const quick = process.argv.includes('--quick');
const roots = baselineIndex >= 0
  ? [['baseline', resolve(process.argv[baselineIndex + 1])], ['current', resolve('dist')]]
  : [['current', resolve('dist')]];
const launchOptions = chromiumOptions(hardware);
const comparisonFields = ['entryRoute', 'graphicsRenderer', 'viewport', 'deviceScaleFactor', 'canvas', 'coarsePointer',
  'colorPipeline', 'graphicsPreset', 'textureQuality', 'lightingLevel', 'shadowsEnabled', 'shadowSize',
  'atmosphereSteps', 'cloudSteps', 'reflections', 'sceneTextureBudgetMiB'];
let browser;
const results = [];
await mkdir('test-results/performance', { recursive: true });
try {
  for (const [version, staticRoot] of roots) {
    // Isolate driver caches and resource retirement between compared builds.
    browser = await chromium.launch(launchOptions);
    const dataDir = await mkdtemp(join(tmpdir(), 'voyager-performance-'));
    const server = createVoyagerServer({ staticRoot, dataDir });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      for (const { device, ...profile } of benchmarkDevices(quick)) {
        const origin = `http://127.0.0.1:${server.address().port}`;
        const context = await browser.newContext({ ...profile, baseURL: origin });
        // Allow the same cold shader compilation budget on both builds.
        // Measurements and thresholds start only after the fixed warm-up.
        context.setDefaultTimeout(120000);
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        await page.goto(origin + '/#planet=earth');
        await page.locator('#canvas-host[data-ready="true"]').waitFor({ timeout: 45000 });
        for (const [target, altitude] of (quick ? [['earth',1100]] : [['earth',1100], ['mars',1100], ['jupiter',3000]])) {
          console.log(`Preparing ${version} ${device}/${target}`);
          if (await page.locator('#canvas-host[data-mode="flight"]').count()) {
            // Both builds open the map asynchronously. Wait for the control
            // so old and new never reload from different observation modes.
            await page.locator("#mode-observe").click();
            await page.locator("#map-observe").click();
            await page.locator('#canvas-host[data-mode="observe"][data-ready="true"]').waitFor();
          }
          const entryRoute = new URL(page.url()).hash;
          assert.match(entryRoute, /^#planet=/);
          const body = world.bodies.find(body => body.id === target);
          const radial = new THREE.Vector3(0,0,-1), forward = new THREE.Vector3(1,0,0.25).normalize();
          const orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), forward, radial));
          const state = { version: 2, worldLayoutVersion: world.layoutVersion, systemId: 'solar',
            position: new THREE.Vector3().fromArray(body.position).addScaledVector(radial, body.radius + altitude / world.unitsKm).toArray(),
            velocity: [0,0,0], orientation: orientation.toArray(), target, camera: 'cockpit', assist: true, elapsed: 0 };
          await page.evaluate(state => localStorage.setItem('voyager-flight-v1', JSON.stringify(state)), state);
          await page.request.post('/api/flight/save', { data: state });
          await page.reload();
          await page.locator('#canvas-host[data-ready="true"]').waitFor({ timeout: 45000 });
          await page.getByRole('button', { name: '自由航行', exact: true }).click();
          await page.locator('#canvas-host[data-mode="flight"]').waitFor().catch(async error => {
            const status = await page.locator('#loading-text, #error-message').allTextContents();
            console.error({ version, device, target, status, errors });
            throw error;
          });
          await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
          await page.locator('#flight-quality').selectOption('high');
          await page.locator('#flight-resume').click();
          const sample = await sampleScene(page);
          if (sample.coarsePointer !== (device === 'mobile')) throw new Error(`Incorrect pointer emulation for ${device}`);
          const expected = ({ earth: '地球', mars: '火星', jupiter: '木星' })[target];
          if (sample.destination !== expected || sample.nearest !== expected || sample.renderMode !== 'space'
            || sample.externalCamera !== 'false' || sample.graphicsPreset !== 'high' || sample.textureQuality !== 'medium'
            || !sample.altitude.startsWith(altitude.toLocaleString('en-US') + ' km')) throw new Error(`Wrong scene: ${JSON.stringify(sample)}`);
          const result = { version, device, target, entryRoute, ...sample };
          results.push(result); console.log(JSON.stringify(result));
          // Persist measurements before assertions so a slow scenario remains diagnosable.
          await writeFile('test-results/performance/metrics.json', JSON.stringify({
            renderer: hardware ? 'Chromium system backend (see graphicsRenderer)' : 'Chromium SwiftShader (CPU, no hardware GPU)',
            compositor: hardware ? 'system' : 'software', results }, null, 2));
          for (const state of [sample.startState, sample.endState]) {
            assert.deepEqual(state, { phase: 'ship', idle: false, paused: 'false' }, 'Expected continuous orbital flight');
          }
          if (!(sample.worldFrames > 0)) throw new Error(`No measured world frames: ${version}/${device}/${target}`);
          if (sample.minPixels <= 0 || sample.minPixels !== sample.maxPixels)
            throw new Error(`Expected fixed resolution: ${sample.minPixels} to ${sample.maxPixels} pixels`);
          if (version === 'current') {
            const reference = results.find(item => item.version === 'baseline' && item.device === device && item.target === target);
            if (reference) {
              assertComparison(reference, result);
            } else if (rate(sample, 'frames') < 55 || rate(sample, 'worldFrames') < 55 || sample.p95Ms > 22) {
              throw new Error(`Frame budget exceeded: ${JSON.stringify(result)}; use a same-driver --baseline comparison when the software environment cannot meet the absolute target`);
            }
          }
          if (version === 'current') await page.screenshot({ path: `test-results/performance/${device}-${target}.png` });
        }
        if (errors.length) throw new Error(errors.join('\n'));
        await context.close();
      }
    } finally {
      await browser.close();
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  }
} finally { await browser?.close(); }

function rate(sample, counter) {
  return 1000 * sample[counter] / sample.durationMs;
}

function assertComparison(reference, current) {
  for (const field of comparisonFields) {
    assert.deepEqual(current[field], reference[field], `Baseline mismatch in ${field}`);
  }
  if (rate(current, 'frames') < rate(reference, 'frames') * 0.90
    || rate(current, 'worldFrames') < rate(reference, 'worldFrames') * 0.90
    || current.p95Ms > Math.max(22, reference.p95Ms * 1.25))
    throw new Error(`Relative frame-budget regression: ${JSON.stringify({ reference, current })}`);
  console.log(`PASS ${current.device}/${current.target}: same-driver world FPS, RAF frequency, P95 and fixed pixels`);
}
