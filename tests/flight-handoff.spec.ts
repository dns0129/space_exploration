import { expect, test } from "@playwright/test";

// Exercise the real scene commands without starting a renderer or downloading sky textures.
test.beforeEach(async ({ page }) => { await page.goto("/api/world"); });

test("长按中止着陆跨过触地帧时，松手不会立即起飞", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { FlightInterface } = await import("/src/flight-ui.ts");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["mann"]);
    document.body.innerHTML = '<main class="main"></main>';
    const ship = new ShipDynamics();
    const scene = Object.assign(Object.create(SolarScene.prototype), { dynamics: ship });
    const hud = new FlightInterface(() => {}, () => {});
    Object.assign(hud, { scene, landingPhase: "descending" });
    const button = document.querySelector<HTMLButtonElement>("#flight-land")!;
    const press = (pointerId = 1) => button.dispatchEvent(new PointerEvent("pointerdown", { pointerId, isPrimary: pointerId === 1, pointerType: "touch" }));
    const release = (pointerId = 1) => button.dispatchEvent(new PointerEvent("click", { pointerId, detail: 1 }));
    press();
    ship.placeOnSurface("mann", tidalLandingPoint("mann")!);
    // The physics step can precede the HUD update on this exact frame.
    const stale = scene.landFlight("descending");
    Object.assign(hud, { landingPhase: ship.landingPhase });
    release();
    const afterRelease = ship.landingPhase;
    Object.assign(hud, { landingPhase: "descending" });
    press(2);
    Object.assign(hud, { landingPhase: "landed" });
    release(2);
    const afterSecondFinger = ship.landingPhase;
    Object.assign(hud, { landingPhase: "descending" });
    button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space" }));
    Object.assign(hud, { landingPhase: "landed" });
    button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", repeat: true }));
    button.click(); // Native keyboard clicks have no pointer detail.
    const afterKeyboard = ship.landingPhase;
    press();
    release();
    return { stale, afterRelease, afterSecondFinger, afterKeyboard, afterFreshTap: ship.landingPhase };
  });
  expect(result).toEqual({
    stale: expect.stringContaining("起降状态已更新"),
    afterRelease: "landed", afterSecondFinger: "landed", afterKeyboard: "landed", afterFreshTap: "ascending",
  });
});

test("跃迁准备期间离开驾驶台会取消旧指令，重新接管后可再次跃迁", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { WalkingDynamics } = await import("/src/walking-dynamics.ts");
    const ship = new ShipDynamics();
    ship.jump("earth-station");
    ship.target = "miller";
    let ready!: () => void;
    const scene = Object.assign(Object.create(SolarScene.prototype), {
      dynamics: ship, walker: new WalkingDynamics(), flying: true, flightPaused: false, pilotRevision: 0,
      stationInterior: {
        active: true, piloting: true, grounded: true, distanceToHelmM: 0,
        releaseHelm() { this.piloting = false; },
        takeHelm() { this.piloting = true; },
      },
      prepareFlightSystem: () => new Promise<void>(resolve => { ready = resolve; }),
      updateFlightCamera() {},
    });
    const first = scene.jumpFlight();
    await scene.walkFlight(); // X while the destination terrain is still loading.
    ready();
    const cabin = { error: await first, walking: scene.inStation, phase: ship.warpPhase };

    // Even returning to the same helm before loading finishes requires a new J.
    await scene.walkFlight();
    const second = scene.jumpFlight();
    await scene.walkFlight();
    await scene.walkFlight();
    ready();
    const reseated = { error: await second, piloting: scene.pilotingStarship, phase: ship.warpPhase };
    const third = scene.jumpFlight();
    ready();
    return { cabin, reseated, error: await third, phase: ship.warpPhase };
  });
  expect(result.cabin).toEqual({ error: expect.stringContaining("接管星舰"), walking: true, phase: "ready" });
  expect(result.reseated).toEqual({ error: expect.stringContaining("重新启动"), piloting: true, phase: "ready" });
  expect(result.error).toBeNull();
  expect(result.phase).toBe("charging");
});

test("恢复曼恩星停泊存档后，米勒星发起的离舱操作不会继续执行", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { WalkingDynamics } = await import("/src/walking-dynamics.ts");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["miller", "mann"]);
    const ship = new ShipDynamics(), walker = new WalkingDynamics();
    ship.placeOnSurface("mann", tidalLandingPoint("mann")!);
    const checkpoint = ship.snapshot();
    ship.placeOnSurface("miller", tidalLandingPoint("miller")!);
    const scene = Object.assign(Object.create(SolarScene.prototype), {
      dynamics: ship, walker, flying: true, flightPaused: false, pilotRevision: 0,
      camera: { updateProjectionMatrix() {} }, spaceWorkWaiters: new Set(),
      resetFlightEffects() {}, updateFlightCamera() {},
    });
    try {
      // Restore synchronously in the gap before the first Rapier initialization resolves.
      const oldExit = scene.walkFlight();
      const restored = scene.restoreFlight(checkpoint);
      const error = await oldExit;
      const parked = restored && !scene.walking && ship.landedBody === "mann"
        && ship.position.toArray().every((value: number, index: number) => value === checkpoint.position[index]);
      const pendingExit = scene.walkFlight();
      scene.setFlightPaused(true);
      const held = !!(await pendingExit) && !scene.walking;
      scene.setFlightPaused(false);
      const exit = await scene.walkFlight();
      const body = walker.bodyId;
      const board = await scene.walkFlight();
      return { parked, held, error, exit, body, board, aboard: !scene.walking };
    } finally { walker.reset(); }
  });
  expect(result).toEqual({ parked: true, held: true, error: expect.stringContaining("重新离舱"),
    exit: null, body: "mann", board: null, aboard: true });
});
