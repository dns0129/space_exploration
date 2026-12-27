import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createVoyagerServer } from '../server/server.mjs';
import { benchmarkDevices, chromiumOptions, sampleScene } from './frame-sample.mjs';

// Use the same high preset and viewports as the orbital benchmark. The first
// two phases share a landing site. Optionally walk away on the same heading.
const adaptive = process.argv.includes('--adaptive');
const walk = process.argv.includes('--walk');
const hardware = process.argv.includes('--hardware');
const quick = process.argv.includes('--quick');
const worlds = [['miller', '米勒星'], ['mann', '曼恩星'], ['edmunds', '埃德蒙斯星']];
const output = 'test-results/performance';
const report = `${output}/surface-${adaptive ? 'adaptive' : 'fixed'}${quick ? '-quick' : ''}.json`;
const results = [];
const warmupMs = 24000;
const sampleMs = 8000;
await mkdir(output, { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), 'voyager-surface-'));
const server = createVoyagerServer({ staticRoot: resolve('dist'), dataDir });
let browser;
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch(chromiumOptions(hardware));
  for (const { device, ...profile } of benchmarkDevices(quick)) {
    for (const [target, name] of worlds.slice(0, quick ? 1 : worlds.length)) {
      console.log(`Preparing ${device}/${target}`);
      const page = await browser.newPage(profile);
      page.setDefaultTimeout(120000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      await page.addInitScript(adaptive => {
        localStorage.setItem('voyager-graphics-v2', JSON.stringify({
          preset: adaptive ? 'custom' : 'high', baseQuality: 'high', adaptive,
        }));
      }, adaptive);
      await page.goto(`http://127.0.0.1:${server.address().port}/#map=black-hole&orbit=${target}`);
      await page.locator('#map-land').waitFor();
      await page.locator('#canvas-host canvas').evaluate(canvas => {
        let firstSurface;
        const observer = new MutationObserver(() => {
          if (canvas.dataset.renderMode !== 'surface') return;
          const now = performance.now(), frame = Number(canvas.dataset.worldRenderCount);
          if (!firstSurface) {
            firstSurface = { time: now, frame, scale: Number(canvas.dataset.renderScale) };
            window.surfaceStartup = { initialCanvas: [canvas.width, canvas.height],
              initialScale: firstSurface.scale, initialLightingLevel: canvas.dataset.lightingLevel,
              firstReductionMs: null, firstReductionFrame: null };
          } else if (Number(canvas.dataset.renderScale) < firstSurface.scale) {
            // The map and the flight HUD can occupy different amounts of
            // space. Measure an adaptive scale change, not that CSS resize.
            window.surfaceStartup.firstReductionMs = Math.round(now - firstSurface.time);
            window.surfaceStartup.firstReductionFrame = frame - firstSurface.frame;
            window.surfaceStartup.firstReducedCanvas = [canvas.width, canvas.height];
            observer.disconnect();
          } else {
            window.surfaceStartup.initialCanvas = [canvas.width, canvas.height];
          }
        });
        observer.observe(canvas, { attributes: true,
          attributeFilter: ['data-render-mode', 'data-render-scale', 'width', 'height'] });
      });
      await page.locator('#map-land').click();
      await page.locator('#flight-ui[data-landed="true"]').waitFor();
      await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
      for (const phase of (walk ? ['ship', 'walking', 'traverse'] : ['ship', 'walking'])) {
        const moving = phase === 'traverse';
        const exploration = moving ? 'walking' : phase;
        if (phase === 'walking') await page.locator('#flight-exit').click();
        await page.locator(`#canvas-host canvas[data-render-mode="surface"][data-exploration="${exploration}"]`).waitFor();
        if (moving) await page.keyboard.down('KeyW');
        const warmup = moving ? 2500 : warmupMs;
        let sample;
        try { sample = await sampleScene(page, warmup, sampleMs); }
        finally { if (moving) await page.keyboard.up('KeyW'); }
        const startup = phase === 'ship' ? await page.evaluate(() => window.surfaceStartup) : undefined;
        const result = { device, target, phase, warmupMs: warmup, startup, ...sample };
        results.push(result);
        console.log(JSON.stringify(result));
        await writeFile(report, JSON.stringify({ adaptive, hardware, walk, warmupMs, sampleMs, results }, null, 2));
        assert.deepEqual(errors, []);
        assert.equal(sample.coarsePointer, device === 'mobile');
        assert.equal(sample.nearest, name);
        assert.equal(sample.graphicsPreset, adaptive ? 'custom' : 'high');
        assert.equal(sample.textureQuality, 'medium');
        assert.equal(sample.externalCamera, 'true', 'Expected the default third-person view');
        assert.equal(sample.renderMode, 'surface');
        for (const state of [sample.startState, sample.endState]) {
          assert.deepEqual(state, { phase: exploration, idle: false, paused: 'false' }, 'Expected continuous live rendering');
        }
        if (moving) assert.ok(sample.walkingEnd.shipDistanceM > sample.walkingStart.shipDistanceM + 1,
          'Expected the player to walk away from the lander');
        if (phase === 'ship') {
          assert.ok(startup, 'No surface startup recorded');
          assert.ok(startup.initialScale > 0);
          assert.equal(startup.initialLightingLevel, '1', 'High and adaptive high should start at the same effect level');
          if (!adaptive) assert.equal(startup.firstReductionMs, null);
        }
        assert.ok(sample.worldFrames > 0 && sample.drawCalls > 0 && sample.triangles > 0, 'No active world rendering');
        assert.ok(sample.minPixels > 0 && sample.sceneTextureMiB > 0, 'Missing framebuffer or texture metrics');
        if (!adaptive) assert.equal(sample.minPixels, sample.maxPixels, 'Fixed resolution changed');
      }
      await page.close();
    }
  }
  console.log(`Wrote ${results.length} surface measurements to ${report}`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
}
