import { expect, test } from "@playwright/test";

test("跨越暗渊行星轨道大气切换点时，日照面和逆光边缘都不闪烁", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html");
  const views = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    writeGraphics(graphicsPreset("high"));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:0;left:0;width:432px;height:244px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    const source = world.bodies.find(b => b.id === "gargantua");
    const results = [];
    try {
      await scene.enterFlight("miller", world, () => {});
      cancelAnimationFrame(scene.frame);
      scene.setPhotoMode(true);
      scene.setFlightPaused(true);
      const gl = scene.renderer.getContext();
      for (const id of ["miller", "mann", "edmunds"]) {
        const body = world.bodies.find(b => b.id === id);
        const center = new THREE.Vector3().fromArray(body.position);
        const sun = new THREE.Vector3().fromArray(source.position).sub(center).normalize();
        for (const elevation of [-0.31, 0.14]) {
          const up = new THREE.Vector3(0, 1, 0).projectOnPlane(sun).normalize()
            .addScaledVector(sun, Math.tan(elevation)).normalize();
          // Point the cockpit at the tangent to the globe. Keep the disk
          // grazing the limb in one view and above the lit side in the other.
          const place = (deltaKm: number) => {
            const distance = body.radius + (4 * body.atmosphereKm + deltaKm) / world.unitsKm;
            const cos = body.radius / distance;
            const ahead = sun.clone().projectOnPlane(up).normalize().multiplyScalar(cos)
              .addScaledVector(up, -Math.sqrt(1 - cos * cos));
            const orientation = new THREE.Quaternion().setFromRotationMatrix(
              new THREE.Matrix4().lookAt(new THREE.Vector3(), ahead, up));
            const ok = scene.restoreFlight({ version: 2, worldLayoutVersion: world.layoutVersion,
              systemId: "black-hole", position: center.clone().addScaledVector(up, distance).toArray(),
              velocity: [0, 0, 0], orientation: orientation.toArray(), target: id, camera: "cockpit", assist: true, elapsed: 0 });
            if (!ok) throw Error("Cannot position camera for " + id);
            scene.updateSurfaceMaps(1);
            scene.updateFlightCamera(1);
          };
          place(.0005);
          scene.touchSurfaceMap(id);
          await Promise.all([...scene.textures.surfaceMaps.values()].map(entry => entry.loading));
          const sample = (deltaKm: number) => {
            place(deltaKm);
            scene.renderFlightWorld(scene.dynamics.environment);
            const model = scene.flightModelById.get(id);
            const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            return { pixels, shell: model.group.visible && model.layers.atmosphere.visible,
              sky: scene.surfaceScene.sky.visible, error: gl.getError() };
          };
          const far = sample(.0005), near = sample(-.0005);
          let changed = 0, total = 0, bright = 0;
          for (let i = 0; i < far.pixels.length; i += 4) {
            let delta = 0;
            for (let c = 0; c < 3; c++) delta = Math.max(delta, Math.abs(near.pixels[i+c] - far.pixels[i+c]));
            if (delta > 8) changed++;
            if (far.pixels[i] > 120) bright++;
            total += delta;
          }
          const count = far.pixels.length / 4;
          results.push({ id, elevation, changed: changed / count, mean: total / count, bright: bright / count,
            layers: [far.shell, far.sky, near.shell, near.sky], errors: [far.error, near.error] });
        }
      }
    } finally { scene.dispose(); }
    return results;
  });
  expect(errors).toEqual([]);
  expect(views).toHaveLength(6);
  for (const view of views) {
    const label = JSON.stringify(view);
    expect(view.errors, label).toEqual([0, 0]);
    expect(view.layers, label).toEqual([true, false, false, true]);
    expect(view.bright, label).toBeGreaterThan(.001);
    // One metre of actual displacement can still move individual star,
    // cloud and silhouette samples. It must not change the whole limb.
    expect(view.changed, label).toBeLessThan(.003);
    expect(view.mean, label).toBeLessThan(.6);
  }
});

test("星舰驾驶室窗景在米勒星大气交界处沿用轨道光向和遮挡", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/site.html");
  const samples = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;width:320px;height:180px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    try {
      await scene.enterFlight("miller", world, () => {});
      cancelAnimationFrame(scene.frame);
      scene.setFlightPaused(true);
      const body = world.bodies.find(b => b.id === "miller");
      const source = world.bodies.find(b => b.id === "gargantua");
      const center = new THREE.Vector3().fromArray(body.position);
      const sun = new THREE.Vector3().fromArray(source.position).sub(center).normalize();
      const radius = body.radius + 4 * body.atmosphereKm / world.unitsKm;
      // Aim at a partial eclipse. The hull sees the disk grazed by Miller,
      // whereas the atmospheric shell uses the unoccluded planet-centred light.
      const elevation = -Math.acos(body.radius / radius) + .02;
      const up = new THREE.Vector3(0, 1, 0).projectOnPlane(sun).normalize()
        .addScaledVector(sun, Math.tan(elevation)).normalize();
      const orientation = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(new THREE.Vector3(), sun, up));
      const sample = (deltaKm: number) => {
        const restored = scene.restoreFlight({ version: 2, worldLayoutVersion: world.layoutVersion,
          systemId: "black-hole", target: "miller", camera: "cockpit", assist: true, elapsed: 0,
          position: center.clone().addScaledVector(up, radius + deltaKm / world.unitsKm).toArray(),
          orientation: orientation.toArray(), velocity: [0, 0, 0],
          stationVisit: { bodyId: "earth-station", vessel: true, piloting: true,
            positionM: [0, 0, -36], yaw: 0, pitch: 0, camera: "first" } });
        if (!restored || !scene.pilotingStarship || !scene.bridgeView) throw Error("未恢复星舰驾驶室视角");
        const shell = scene.flightModelById.get("miller").layers.atmosphere;
        const sky = scene.surfaceScene.sky;
        const drawn = sky.visible ? sky : shell.children[0];
        let windowDraw = false;
        drawn.onBeforeRender = (renderer: any) => { windowDraw = renderer.getScissorTest(); };
        scene.renderFlightWorld(scene.dynamics.environment);
        const uniforms = drawn.material.uniforms;
        return { shell: shell.visible, sky: sky.visible, windowDraw, hull: scene.flightLight.illumination,
          directionError: (sky.visible ? uniforms.sun : uniforms.sunDirection).value.distanceTo(sun),
          visibility: uniforms.stellarVisibility.value, glError: scene.renderer.getContext().getError() };
      };
      return [sample(.0005), sample(-.0005)];
    } finally { scene.dispose(); }
  });
  expect(samples.map(s => [s.shell, s.sky])).toEqual([[true, false], [false, true]]);
  for (const sample of samples) {
    expect(sample).toMatchObject({ windowDraw: true, glError: 0 });
    expect(sample.hull).toBeGreaterThan(.2);
    expect(sample.hull).toBeLessThan(.8);
    expect(sample.directionError).toBeLessThan(1e-6);
    expect(sample.visibility).toBeCloseTo(1, 6);
  }
});
