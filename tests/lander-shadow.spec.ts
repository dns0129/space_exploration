import { expect, test } from "@playwright/test";

test("停船复用阴影且海面继续变化，转向、改画质和离舱后恢复更新", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { writeGraphics, graphicsPreset } = await import("/src/graphics-settings.ts");
    const { lightingQuality } = await import("/src/lighting-quality.ts");
    const host = document.createElement("div");
    host.style.cssText = "width:256px;height:160px;position:fixed;left:0;top:0";
    document.body.append(host);
    writeGraphics(graphicsPreset("standard"));
    const scene: any = new SolarScene(host, () => {}, (e: string) => { throw Error(e); });
    try {
      await scene.enterFlight("miller", world, () => {}, { kind: "ship", normal: tidalLandingPoint("miller") });
      cancelAnimationFrame(scene.frame);
      const surface = scene.surfaceScene, ship = scene.dynamics;
      const light = surface.light, gl = scene.renderer.getContext();
      const reads: number[] = [];
      let draws = 0;
      scene.explorerView.group.traverse((mesh: any) => {
        if (mesh.castShadow && mesh.isMesh) mesh.onBeforeShadow = () => { ++draws; };
      });
      const capture = (force = false) => {
        scene.updateFlightCamera(1);
        if (force) light.shadow.needsUpdate = true;
        draws = 0;
        scene.renderFlightWorld(ship.environment);
        reads.push(draws);
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const difference = (a: Uint8Array, b: Uint8Array) => {
        let changed = 0;
        for (let i = 0; i < a.length; ++i) if (a[i] !== b[i]) ++changed;
        return changed;
      };
      const hasMap = !!light.shadow.map && !light.shadow.autoUpdate;
      const absentCompanion = !surface.secondaryLight.visible;
      const original = capture();
      ship.elapsed += 1;
      const later = capture();
      const fresh = capture(true);
      const shadowError = difference(later, fresh);
      const seaChange = difference(original, later);
      ship.orientation.premultiply(ship.orientation.clone().setFromAxisAngle(ship.environment.outward, 0.25));
      capture();
      capture();
      surface.configureLighting(lightingQuality("high"));
      capture();
      const resized = light.shadow.map?.width;
      const exitError = await scene.walkFlight();
      const dynamic = light.shadow.autoUpdate;
      capture();
      capture();
      const boardError = await scene.walkFlight();
      capture();
      capture();
      return { reads, shadowError, seaChange, hasMap, resized, dynamic, absentCompanion,
        exitError, boardError, glError: gl.getError() };
    } finally {
      scene.dispose();
      host.remove();
    }
  });
  expect(result).toMatchObject({ hasMap: true, shadowError: 0, resized: 1024, dynamic: true,
    absentCompanion: true, exitError: null, boardError: null, glError: 0 });
  expect(result.seaChange).toBeGreaterThan(100);
  expect(result.reads.map(n => n > 0)).toEqual([false, false, true, true, false, true, true, true, true, false]);
  expect(errors).toEqual([]);
});
