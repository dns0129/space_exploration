import { expect, test } from "@playwright/test";

test("七个有大气的地表上下行切换时保持同一地平线，金星云图独立于岩面", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html");
  const results = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    writeGraphics(graphicsPreset("standard"));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;width:320px;height:180px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    const readings = [];
    try {
      await scene.enterFlight("earth", world, () => {});
      cancelAnimationFrame(scene.frame);
      scene.setPhotoMode(true);
      scene.setFlightPaused(true);
      const gl = scene.renderer.getContext();
      const surface = scene.surfaceScene;
      for (const id of ["earth", "venus", "mars", "titan", "proxima-b", "proxima-c", "echo-thalassa"]) {
        const body = world.bodies.find(b => b.id === id);
        const source = world.bodies.find(b => b.id === (body.hostStarId ?? "sun"));
        await scene.prepareFlightSystem(world, body.systemId);
        const center = new THREE.Vector3().fromArray(body.position);
        const up = new THREE.Vector3().fromArray(source.position).sub(center).normalize();
        const tangent = new THREE.Vector3(0, 1, 0).cross(up).normalize();
        const height = body.atmosphereKm;
        function place(km: number, tilt: number) {
          const view = tangent.clone().addScaledVector(up, -tilt);
          const orientation = new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().lookAt(new THREE.Vector3(), view, up));
          if (!scene.restoreFlight({ version: 2, worldLayoutVersion: world.layoutVersion, systemId: body.systemId,
            position: center.clone().addScaledVector(up, body.radius + km / world.unitsKm).toArray(),
            velocity: [0, 0, 0], orientation: orientation.toArray(), target: id, camera: "cockpit",
            assist: true, elapsed: 0 })) throw Error("Could not restore " + id);
        }
        const frame = (km: number, tilt: number) => {
          place(km, tilt);
          scene.renderFlightWorld(scene.dynamics.environment);
          const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          const model = scene.flightModelById.get(id);
          return { pixels, mode: scene.renderPolicy.mode, ok: !gl.getError() && surface.sky.visible &&
            !!model?.group.visible && !model.layers.atmosphere?.visible &&
            (scene.renderPolicy.mode === "space" || !surface.group.visible) };
        };
        place(height * .45, .6);
        await scene.touchSurfaceMap(id, id)?.loading;
        place(height * .45, .6);
        const fields = surface.terrainUniforms;
        const hasCloudMap = !!fields.groundHorizonCloudMap.value;
        const hasGround = !!fields.groundHorizonMap.value;
        if (id === "venus") {
          place(15, .8);
          if (fields.groundCloudMapBlend.value !== 0) throw Error("Cloud image on the rocks");
          place(125, .6);
          if (fields.groundCloudMapBlend.value !== 1) throw Error("Missing cloud deck from above");
        }
        for (const [h, sign] of [[1.1, -1], [1, 1]]) {
          // Compare one metre across each side of the hysteresis. Aim at
          // the limb on the way out and over the near hemisphere on return.
          const tilt = sign < 0 ? Math.sqrt((1 + h * height / (body.radius * world.unitsKm)) ** 2 - 1) : 1.2;
          const a = frame(h * height + sign * .0005, tilt);
          const b = frame(h * height - sign * .0005, tilt);
          let change = 0, light = 0;
          for (let i = 0; i < a.pixels.length; i += 4) {
            let delta = 0;
            for (let c = 0; c < 3; ++c) delta = Math.max(delta, Math.abs(a.pixels[i + c] - b.pixels[i + c]));
            change += delta;
            light += a.pixels[i] + a.pixels[i + 1] + a.pixels[i + 2];
          }
          readings.push({ id, h, modes: [a.mode, b.mode], ok: a.ok && b.ok, hasCloudMap, hasGround,
            change: change * 4 / a.pixels.length, light: light * 4 / (3 * a.pixels.length) });
        }
      }
    } finally { scene.dispose(); }
    return readings;
  });
  expect(errors).toEqual([]);
  await test.info().attach("atmosphere-boundaries", {
    body: JSON.stringify(results, null, 2), contentType: "application/json",
  });
  expect(results).toHaveLength(14);
  for (const sample of results) {
    const label = JSON.stringify(sample);
    expect(sample.ok, label).toBe(true);
    expect(sample.modes, label).toEqual(sample.h === 1.1 ? ["surface", "space"] : ["space", "surface"]);
    expect(sample.hasCloudMap, label).toBe(["earth", "venus"].includes(sample.id));
    if (sample.id === "venus" || sample.id === "earth") expect(sample.hasGround, label).toBe(sample.id === "earth");
    expect(sample.light, label).toBeGreaterThan(1);
    expect(sample.change, label).toBeLessThan(1);
  }
});
