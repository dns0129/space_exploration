import { existsSync } from 'node:fs';

export function benchmarkDevices(quick) {
  const devices = [{ device: 'desktop', viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 }];
  // Compact textures depend on coarse input or device memory. A narrow
  // desktop window alone would exercise the desktop texture budget.
  if (!quick) devices.push({
    device: 'mobile', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625,
    isMobile: true, hasTouch: true,
  });
  return devices;
}

export function chromiumOptions(hardware) {
  return {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: hardware ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  };
}

export async function sampleScene(page, warmupMs = 12000, sampleMs = 8000) {
  await page.evaluate(ms => new Promise(resolve => setTimeout(resolve, ms)), warmupMs);
  return page.evaluate(async windowMs => {
    const canvas = document.querySelector('#canvas-host canvas');
    // Start and end on RAF timestamps. Mixing performance.now() with the first
    // queued frame can introduce a negative interval on a busy software driver.
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const start = await nextFrame();
    const renderedAtStart = Number(canvas.dataset.worldRenderCount);
    const flightState = () => ({
      phase: canvas.dataset.exploration,
      idle: canvas.dataset.surfaceFrameIdle === 'true',
      paused: document.querySelector('#flight-pause')?.getAttribute('aria-pressed'),
    });
    const startState = flightState();
    const readWalking = () => {
      if (canvas.dataset.exploration !== 'walking') return undefined;
      const range = document.querySelector('#flight-distance-summary')?.textContent ?? '';
      return { shipDistanceM: parseFloat(range) * (range.endsWith('km') ? 1000 : 1),
        speedMps: Number(document.querySelector('#flight-speed')?.textContent) };
    };
    const walkingStart = readWalking();
    const samples = [];
    let previous = start, minPixels = canvas.width * canvas.height, maxPixels = minPixels;
    // On CPU WebGL a fixed eight seconds may produce fewer than ten
    // intervals. Keep at least 24 so P95 is not just the single worst stall.
    while (previous - start < windowMs || samples.length < 24) {
      const now = await nextFrame();
      const pixels = canvas.width * canvas.height;
      minPixels = Math.min(minPixels, pixels);
      maxPixels = Math.max(maxPixels, pixels);
      samples.push(now - previous); previous = now;
    }
    const duration = previous - start;
    const worldFrames = Number(canvas.dataset.worldRenderCount) - renderedAtStart;
    samples.sort((a,b) => a-b);
    const mean = duration / samples.length;
    const middle = samples.length / 2;
    const median = (samples[Math.floor(middle)] + samples[Math.ceil(middle) - 1]) / 2;
    const images = performance.getEntriesByType('resource')
      .filter(entry => new URL(entry.name).pathname.includes('/textures/'));
    return { fps: Math.round(10000 / mean) / 10,
      coarsePointer: matchMedia('(pointer: coarse)').matches,
      viewport: [innerWidth, innerHeight], deviceScaleFactor: devicePixelRatio,
      minPixels, maxPixels, durationMs: duration, startState, endState: flightState(),
      walkingStart, walkingEnd: readWalking(),
      worldFrames, worldFps: Math.round(worldFrames * 10000 / duration) / 10,
      // Resident scene maps and compressed resource payloads are different
      // budgets. Neither is an estimate of total process or GPU memory.
      sceneTextureMiB: Number(canvas.dataset.textureMemoryMiB),
      sceneTextureBudgetMiB: Number(canvas.dataset.textureBudgetMiB),
      textureRequests: images.length,
      textureResources: images.map(entry => ({
        file: new URL(entry.name).pathname, encoded: entry.encodedBodySize, transfer: entry.transferSize,
      })),
      texturePayloadMiB: Math.round(10 * images.reduce((sum, entry) => sum + entry.encodedBodySize, 0) / 1048576) / 10,
      medianMs: Math.round(median * 10) / 10,
      p95Ms: Math.round(samples[Math.ceil(samples.length * .95) - 1] * 10) / 10,
      frames: samples.length, renderScale: canvas.dataset.renderScale ?? 'fixed',
      graphicsPreset: canvas.dataset.graphicsPreset, textureQuality: canvas.dataset.textureQuality,
      renderMode: canvas.dataset.renderMode, externalCamera: document.querySelector('#flight-camera')?.getAttribute('aria-pressed'),
      shadowsEnabled: canvas.dataset.shadowsEnabled, reflections: canvas.dataset.reflections,
      colorPipeline: canvas.dataset.colorPipeline, lightingLevel: canvas.dataset.lightingLevel,
      shadowSize: canvas.dataset.shadowSize, atmosphereSteps: canvas.dataset.atmosphereSteps, cloudSteps: canvas.dataset.cloudSteps,
      drawCalls: Number(canvas.dataset.drawCalls), triangles: Number(canvas.dataset.triangles),
      gpuFrameMs: canvas.dataset.gpuFrameMs ? Number(canvas.dataset.gpuFrameMs) : null, gpuTiming: canvas.dataset.gpuTiming,
      canvas: [canvas.width,canvas.height], graphicsRenderer: canvas.dataset.graphicsRenderer ?? 'not exposed by baseline',
      nearest: document.querySelector('#flight-nearest')?.textContent,
      destination: document.querySelector('#flight-target').textContent, altitude: document.querySelector('#flight-altitude').textContent };
  }, sampleMs);
}
