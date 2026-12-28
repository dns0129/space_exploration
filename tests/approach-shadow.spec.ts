import { expect, test } from "@playwright/test";

test("曼恩星低空飞船的投影随高度移动，触地后连续并复用阴影", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html");
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { emptyInput } = await import("/src/ship-dynamics.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    writeGraphics(graphicsPreset("standard"));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;width:256px;height:160px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    try {
      await scene.enterFlight("mann", world, () => {}, { kind: "ship", normal: tidalLandingPoint("mann") });
      cancelAnimationFrame(scene.frame);
      await scene.touchSurfaceMap("mann", "mann")?.loading;
      const ship = scene.dynamics, flight = scene.ship, surface = scene.surfaceScene;
      const contact = ship.position.clone(), up = ship.environment.outward.clone();
      const lander = scene.explorerView.lander, light = surface.light;
      const gl = scene.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const input = emptyInput();
      let writes = 0;
      lander.group.traverse((mesh: any) => {
        if (mesh.isMesh && mesh.castShadow) mesh.onBeforeShadow = () => { ++writes; };
      });
      const sync = () => {
        // Physics is stepped explicitly. Refresh the real engine state without
        // advancing the clock, then settle the same chase camera at every sample.
        scene.animateFlight(0, ship.elapsed * 1000, 0);
        scene.updateFlightCamera(1);
        const hull = lander.group;
        const local = new THREE.Vector3(), rotation = new THREE.Quaternion();
        hull.getWorldPosition(local);
        hull.getWorldQuaternion(rotation);
        const unit = scene.renderedShipScale * ship.scale.metresPerUnit;
        const expected = ship.localPositionM.addScaledVector(flight.group.position, unit);
        let visible = false, jets = 0;
        scene.surfaceWorldScene.traverseVisible((object: any) => {
          if (object === hull) visible = true;
          if (object.isMesh && object.geometry === flight.exhaust.children[0].geometry
            && object.material === flight.exhaust.children[0].material) ++jets;
        });
        return { phase: ship.landingPhase, altitude: ship.environment.groundAltitudeKm * 1000,
          external: flight.group.visible, visible, jets, casting: light.castShadow, dynamic: light.shadow.autoUpdate,
          length: hull.getWorldScale(new THREE.Vector3()).z * lander.hullLength,
          angle: rotation.angleTo(flight.group.quaternion), offset: local.distanceTo(expected),
          level: new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).dot(ship.environment.outward) };
      };
      const draw = () => {
        writes = 0;
        scene.renderFlightWorld(ship.environment);
        return writes;
      };
      const read = () => {
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const shadow = () => {
        const pose = sync(), draws = draw(), shaded = read();
        // Only change the ground receiver. Keep self-shadowing, the plume,
        // clouds, camera and the ship's pose identical for the reference.
        const ground = surface.horizon;
        ground.receiveShadow = false;
        try { draw(); } finally { ground.receiveShadow = true; }
        const clear = read(), mask = new Uint8Array(width * height);
        let area = 0, x = 0, y = 0;
        for (let i = 0; i < mask.length; ++i) {
          const p = i * 4;
          const loss = clear[p] + clear[p+1] + clear[p+2] - shaded[p] - shaded[p+1] - shaded[p+2];
          if (loss < 4) continue;
          mask[i] = 1;
          ++area;
          x += i % width;
          y += Math.floor(i / width);
        }
        return { pose, draws, mask, area, x: x / area, y: y / area };
      };
      const takeoff = ship.takeOff();
      ship.step(.25, input);
      const rising = sync(), risingDraws = draw();
      ship.camera = "cockpit";
      const cockpit = sync();
      ship.camera = "chase";
      ship.step(.25, input);
      const interrupt = scene.landFlight("ascending");
      const manual = sync();
      scene.setFlightPaused(true);
      scene.animateFlight(.25, ship.elapsed * 1000, .25);
      const paused = sync();
      scene.setFlightPaused(false);
      for (let i = 0; i < 3; ++i) scene.animateFlight(.25, (ship.elapsed + .25) * 1000, .25);
      const released = sync();
      const landing = ship.startLanding();
      // 7.5 m after takeoff. The last stretch descends at 5 m/s.
      for (let i = 0; i < 4; ++i) ship.step(.25, input);
      const high = shadow();
      ship.step(.25, input);
      ship.step(.249, input);
      const low = shadow();
      ship.step(.002, input);
      const parked = shadow();
      const reused = draw();
      let common = 0;
      for (let i = 0; i < low.mask.length; ++i) common += low.mask[i] & parked.mask[i];
      // Sample the pitch transition and kilometre boundary without extra draws.
      ship.takeOff();
      const ascend = (km: number) => {
        for (let i = 0; i < 64 && ship.environment.groundAltitudeKm < km; ++i) ship.step(.25, input);
        return sync();
      };
      const pitching = ascend(.023), vertical = ascend(.05);
      const below = ascend(.78), above = ascend(1.1);
      // The terrain pass takes over the hull at 1 km. On a settled descent,
      // two centimetres across the boundary must not relight the entire ship.
      ship.cancelLanding();
      if (ship.startLanding()) throw Error("Could not arm the final descent");
      ship.step(.01, input);
      const boundary = (heightM: number) => {
        ship.position.copy(contact).addScaledVector(up, heightM / ship.scale.metresPerUnit);
        const pose = sync();
        draw();
        return { pose, image: read() };
      };
      const far = boundary(1000.01), near = boundary(999.99);
      let changed = 0;
      for (let i = 0; i < far.image.length; i += 4) {
        if ([0, 1, 2].some(c => Math.abs(far.image[i+c] - near.image[i+c]) > 32)) ++changed;
      }
      return { takeoff, landing, interrupt, rising, risingDraws, cockpit, manual, paused, released, pitching, vertical, below, above, reused,
        switchViews: [far.pose.external, near.pose.external], changed: changed / (width * height),
        samples: [high, low, parked].map(({ pose, draws, area }) => ({ pose, draws, area })),
        movement: Math.hypot(high.x - low.x, high.y - low.y) / width,
        overlap: common / (low.area + parked.area - common), glError: gl.getError() };
    } finally { scene.dispose(); }
  });
  expect(errors).toEqual([]);
  expect(result).toMatchObject({ takeoff: null, landing: null, reused: 0, glError: 0 });
  expect(result.rising).toMatchObject({ phase: "ascending", casting: true, dynamic: true });
  expect(result.rising.level).toBeGreaterThan(.98);
  expect(result.pitching.level).toBeGreaterThan(.1);
  expect(result.pitching.level).toBeLessThan(.98);
  expect(Math.abs(result.vertical.level)).toBeLessThan(.001);
  expect(result.risingDraws).toBeGreaterThan(0);
  expect(result.cockpit).toMatchObject({ external: false, visible: false, jets: 0, casting: false });
  expect(result.interrupt).toBeNull();
  expect(result.manual.phase).toBe("manual");
  expect(result.manual.level).toBeGreaterThan(.999);
  expect(result.paused.level).toBeCloseTo(result.manual.level, 6);
  expect(Math.abs(result.released.level)).toBeLessThan(.001);
  expect(result.below.altitude).toBeGreaterThanOrEqual(780);
  expect(result.below.altitude).toBeLessThan(1000);
  expect(result.above.altitude).toBeGreaterThan(1000);
  expect(result.above).toMatchObject({ external: true, visible: false, jets: 0 });
  expect(result.switchViews).toEqual([true, false]);
  expect(result.changed).toBeLessThan(.001);
  const [high, low, parked] = result.samples;
  for (const pose of [result.rising, result.manual, result.pitching, result.vertical, result.below, high.pose, low.pose, parked.pose]) {
    expect(pose).toMatchObject({ visible: true, external: false, jets: pose.phase === "landed" ? 0 : 1 });
    expect(pose.length).toBeCloseTo(24, 5);
    expect(pose.angle).toBeLessThan(1e-5);
    expect(pose.offset).toBeLessThan(.01);
  }
  expect(high.pose.altitude).toBeCloseTo(2.5, 3);
  expect(low.pose.altitude).toBeCloseTo(.005, 3);
  for (const sample of [high, low, parked]) {
    expect(sample.draws).toBeGreaterThan(0);
    expect(sample.area, JSON.stringify(sample)).toBeGreaterThan(20);
  }
  for (const sample of [high, low])
    expect(sample.pose).toMatchObject({ phase: "descending", casting: true, dynamic: true });
  expect(parked.pose).toMatchObject({ phase: "landed", casting: true, dynamic: false });
  expect(result.movement).toBeGreaterThan(.015);
  expect(result.overlap).toBeGreaterThan(.75);
});
