import { expect, test } from "@playwright/test";

test("暗渊大气层上下行共用一张行星图，云带和地表在交接两端保持连续", async ({ page }) => {
  test.setTimeout(210_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html");
  const samples = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { setSurfaceMap } = await import("/src/planet-models.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { atmosphereEntry } = await import("/src/atmosphere.ts");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    writeGraphics(graphicsPreset("high"));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:0;left:0;width:384px;height:216px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (error: string) => { throw Error(error); });
    const results = [];
    try {
      // Starting on the ground exercises an ascent without first visiting
      // orbit. Global map streaming stays suspended during the handover.
      await scene.enterFlight("miller", world, () => {}, { kind: "ship", normal: tidalLandingPoint("miller") });
      cancelAnimationFrame(scene.frame);
      scene.setPhotoMode(true);
      scene.setFlightPaused(true);
      const gl = scene.renderer.getContext();
      const source = world.bodies.find(body => body.id === "gargantua");
      const surface = scene.surfaceScene;
      for (const id of ["miller", "mann", "edmunds"]) {
        const body = world.bodies.find(body => body.id === id);
        const center = new THREE.Vector3().fromArray(body.position);
        const sun = new THREE.Vector3().fromArray(source.position).sub(center).normalize();
        const up = new THREE.Vector3(0, 1, 0).projectOnPlane(sun).normalize()
          .addScaledVector(sun, Math.tan(.14)).normalize();
        const place = (fraction: number, delta = 0) => {
          const range = body.radius + (fraction * body.atmosphereKm + delta) / world.unitsKm;
          const cosine = body.radius / range;
          const tangent = sun.clone().projectOnPlane(up).normalize().multiplyScalar(cosine)
            .addScaledVector(up, -Math.sqrt(1 - cosine * cosine));
          const orientation = new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().lookAt(new THREE.Vector3(), tangent, up));
          if (!scene.restoreFlight({ version: 2, worldLayoutVersion: world.layoutVersion, systemId: "black-hole",
            position: center.clone().addScaledVector(up, range).toArray(), velocity: [0, 0, 0],
            orientation: orientation.toArray(), target: id, camera: "cockpit", assist: true, elapsed: 0 }))
            throw Error("Could not place the camera over " + id);
        };
        place(.55);
        await scene.touchSurfaceMap(id, id)?.loading;
        place(.55);
        const map = surface.terrainUniforms.groundHorizonMap.value;
        const frame = (height: number, delta: number) => {
          place(height, delta);
          scene.renderFlightWorld(scene.dynamics.environment);
          const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          const model = scene.flightModelById.get(id);
          return { pixels, mode: scene.renderPolicy.mode, globe: !!model?.group.visible, ground: surface.group.visible,
            cloud: model?.orbitalCloudOpacity.value, groundOpacity: surface.horizon?.material.opacity,
            sameMap: !!map && map === model?.mapUniforms.detailMap.value && model?.mapUniforms.mapReady.value === 1,
            sky: surface.sky.visible && !(model?.group.visible && model.layers.atmosphere.visible),
            error: gl.getError() };
        };
        const middle = frame((atmosphereEntry.lower + atmosphereEntry.upper) / 2, 0);
        const trimmed = surface.visibleGround.stats;
        const avoided = trimmed.original - trimmed.visible;
        // The mode change is at 1.1 H on ascent and H on descent. Check the
        // start and end of the blend as well so a flash cannot move inwards.
        const edges = [];
        for (const h of [1.1, 1, atmosphereEntry.upper, atmosphereEntry.lower]) {
          const sign = h === 1.1 ? -1 : 1;
          const a = frame(h, sign * .0005), b = frame(h, -sign * .0005);
          let total = 0, changed = 0, lit = 0;
          const count = a.pixels.length / 4;
          for (let i = 0; i < a.pixels.length; i += 4) {
            let delta = 0;
            for (let c = 0; c < 3; ++c) delta = Math.max(delta, Math.abs(a.pixels[i+c] - b.pixels[i+c]));
            total += delta;
            if (delta > 32) changed++;
            if (a.pixels[i] > 100) lit++;
          }
          edges.push({ h, modes: [a.mode, b.mode], drawn: [a.globe, b.globe, a.ground, b.ground],
            ok: a.sky && b.sky && !a.error && !b.error, mean: total / count, changed: changed / count, lit: lit / count });
        }
        const fade = [];
        if (id === "mann") {
          // Replay completion of the first texture just before descent. Start
          // with the actual orbital upload path, then cross both scene modes
          // and let the animation finish with time paused in the cockpit.
          place(1.15);
          const model = scene.flightModelById.get(id);
          setSurfaceMap(model, null, 0);
          scene.pendingSurfaceMaps.add(model.surfaceMap.file);
          scene.updateSurfaceMaps(.14);
          const read = () => model.mapUniforms.mapReady.value;
          fade.push(read());
          place(.999);
          fade.push(read());
          place(.83);
          scene.setFlightPaused(true);
          scene.lastTime = performance.now();
          scene.stillSeconds = 1;
          for (let i = 0; i < 5; ++i) {
            scene.animate(scene.lastTime + 140);
            cancelAnimationFrame(scene.frame);
            fade.push(read(), surface.terrainUniforms.groundMapBlend.value);
          }
          if (scene.mapFades.has(model)) throw Error("Local fade never finished");
          // The first image can also finish downloading inside the overlap.
          // Re-entering space must then continue that same fade in reverse flight.
          setSurfaceMap(model, null, 0);
          scene.pendingSurfaceMaps.add(model.surfaceMap.file);
          scene.surfaceMapBody = null;
          place(.83);
          fade.push(read(), surface.terrainUniforms.groundMapBlend.value);
          scene.animate(scene.lastTime + 140);
          cancelAnimationFrame(scene.frame);
          fade.push(read(), surface.terrainUniforms.groundMapBlend.value);
          place(1.15);
          scene.updateSurfaceMaps(.14);
          fade.push(read());
          scene.updateSurfaceMaps(.7);
          fade.push(read());
        }
        results.push({ id, edges, avoided, cloud: middle.cloud, ground: middle.groundOpacity, sameMap: middle.sameMap, fade });
      }
    } finally { scene.dispose(); }
    return results;
  });
  expect(errors).toEqual([]);
  for (const sample of samples) {
    if (sample.id === "mann") {
      const expected = [.2, .2, .4, .4, .6, .6, .8, .8, 1, 1, 1, 1, 0, 0, .2, .2, .4, 1];
      expect(sample.fade).toHaveLength(expected.length);
      sample.fade.forEach((value, i) => expect(value, "fade " + i).toBeCloseTo(expected[i], 5));
    }
    expect(sample.sameMap, sample.id).toBe(true);
    expect(sample.cloud).toBeCloseTo(.5, 4);
    expect(sample.ground).toBeCloseTo(.5, 4);
    expect(sample.avoided).toBeGreaterThan(0);
    expect(sample.edges.map(e => e.modes)).toEqual([["surface", "space"], ["space", "surface"],
      ["surface", "surface"], ["surface", "surface"]]);
    // Ground visibility in space is controlled by the scene, not its group.
    expect(sample.edges[2].drawn).toEqual([true, true, false, true]);
    expect(sample.edges[3].drawn).toEqual([true, false, true, true]);
    for (const edge of sample.edges) {
      const label = sample.id + " " + JSON.stringify(edge);
      expect(edge.ok, label).toBe(true);
      expect(edge.lit, label).toBeGreaterThan(.001);
      expect(edge.changed, label).toBeLessThan(.001);
      expect(edge.mean, label).toBeLessThan(.65);
    }
  }
});
