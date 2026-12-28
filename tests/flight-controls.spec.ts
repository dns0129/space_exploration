import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Exercise real DOM keyboard defaults and the production input controller
  // without loading a GPU scene; these events must work on both devices.
  await page.route("**/__flight-controls", route => route.fulfill({
    contentType: "text/html",
    body: `<section id="flight-ui"><button id="action"><span>操作</span></button>
      <button id="jump" data-flight-input="Space">跳跃</button></section><input id="speed" type="range"><canvas tabindex="0"></canvas>
      <script type="module">
        import { FlightControls } from "/src/flight-controls.ts";
        window.controls = new FlightControls(document.querySelector("canvas"));
        window.clicks = 0;
        const button = document.querySelector("button");
        button.onclick = () => { window.clicks++; button.innerHTML = "<span>操作</span>"; };
        button.addEventListener("keyup", event => event.stopPropagation());
      </script>`,
  }));
  await page.goto("/__flight-controls");
  await page.waitForFunction(() => !!(window as any).controls);
});

test("键盘激活按钮不会刹车，焦点转移后的按键仍能释放", async ({ page }) => {
  const input = () => page.evaluate(() => (window as any).controls.read());
  const button = page.locator("#action");
  await button.focus();
  await page.keyboard.down("Space");
  expect((await input()).brake).toBe(false);
  await page.keyboard.up("Space");
  expect(await page.evaluate(() => (window as any).clicks)).toBe(1);
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => (window as any).clicks)).toBe(2);
  // Clicking a toolbar button must still allow letter-key flight controls.
  await page.keyboard.down("KeyW");
  expect((await input()).throttle).toBe(1);
  await page.keyboard.up("KeyW");
  expect((await input()).throttle).toBe(0);
  // Start braking in the scene, move focus to a disclosure, then release.
  await page.locator("canvas").focus();
  await page.keyboard.down("Space");
  expect((await input()).brake).toBe(true);
  await button.focus();
  await page.keyboard.up("Space");
  expect((await input()).brake).toBe(false);
  // Pointer clicks return to gameplay: the next Space is a brake/jump input.
  await button.locator("span").click();
  expect(await button.evaluate(element => element === document.activeElement)).toBe(false);
  const clicks = await page.evaluate(() => (window as any).clicks);
  await page.keyboard.down("Space");
  expect((await input()).brake).toBe(true);
  await page.keyboard.up("Space");
  expect(await page.evaluate(() => (window as any).clicks)).toBe(clicks);
  await page.locator("#speed").focus();
  await page.keyboard.press("ArrowRight");
  expect((await input()).yaw).toBe(0);
  await page.evaluate(() => (window as any).controls.dispose());
  await page.locator("canvas").focus();
  await page.keyboard.press("KeyW");
  expect((await input()).throttle).toBe(0);
});

test("按住 W 持续移动，离舱、返舱和暂停后需松开再按", async ({ page }) => {
  const throttle = () => page.evaluate(() => (window as any).controls.read().throttle);
  const pressAgain = async () => {
    await page.keyboard.up("KeyW");
    await page.keyboard.down("KeyW");
    expect(await throttle()).toBe(1);
  };
  await page.locator("canvas").focus();
  await page.keyboard.down("KeyW");
  expect(await throttle()).toBe(1);
  await page.keyboard.down("KeyW"); // Native repeat while still in flight.
  expect(await throttle()).toBe(1);
  expect(await throttle()).toBe(1);
  for (const walking of [true, false]) {
    await page.evaluate(on => (window as any).controls.setWalking(on), walking);
    await page.keyboard.down("KeyW");
    expect(await throttle()).toBe(0);
    await pressAgain();
  }
  await page.evaluate(() => (window as any).controls.clear());
  await page.keyboard.down("KeyW");
  expect(await throttle()).toBe(0);
  await pressAgain();
  await page.keyboard.up("KeyW");
  expect(await throttle()).toBe(0);
});

test("两帧之间短按只跳一次，取消、失焦和返舱后不重放", async ({ page }, info) => {
  // No render loop consumes input in this fixture. Every down/up pair below
  // finishes before the two explicit samples, even on high refresh displays.
  const walking = (active: boolean) => page.evaluate(on => (window as any).controls.setWalking(on), active);
  const sample = () => page.evaluate(() => {
    const controls = (window as any).controls;
    return [controls.read().brake, controls.read().brake];
  });
  const jump = page.locator("#jump");
  const tap = () => info.project.name === "mobile" ? jump.tap() : jump.click();
  await page.locator("canvas").focus();
  await page.keyboard.press("Space");
  expect(await sample()).toEqual([false, false]); // no delayed braking in flight
  await page.keyboard.down("Space");
  expect(await sample()).toEqual([true, true]); // hold to brake
  await page.keyboard.up("Space");
  await tap();
  expect(await sample()).toEqual([false, false]);
  await walking(true);
  await page.locator("canvas").focus();
  await page.keyboard.press("Space");
  expect(await sample()).toEqual([true, false]);
  await page.keyboard.down("Space");
  expect(await sample()).toEqual([true, true]);
  await page.keyboard.down("Space"); // native repeat, no additional edge
  await page.keyboard.up("Space");
  expect(await sample()).toEqual([false, false]);

  await page.keyboard.down("Space");
  await page.evaluate(() => (window as any).controls.clear()); // pause
  await page.keyboard.down("Space");
  expect(await sample()).toEqual([false, false]);
  await page.keyboard.up("Space");
  await page.keyboard.press("Space");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await sample()).toEqual([false, false]);

  await tap();
  expect(await sample()).toEqual([true, false]);
  await jump.evaluate(button => button.addEventListener("pointerdown", event => {
    button.dispatchEvent(new PointerEvent("pointercancel", { pointerId: (event as PointerEvent).pointerId }));
  }, { once: true }));
  await tap();
  expect(await sample()).toEqual([false, false]);
  await tap();
  await walking(false);
  expect(await sample()).toEqual([false, false]);
  await walking(true);
  await page.locator("#action").focus();
  await page.keyboard.press("Space");
  expect(await sample()).toEqual([false, false]); // native button activation
});

test("自动起降中短按刹车只中止当前阶段，取消或切换模式后不重放", async ({ page }, info) => {
  // This page has no animation loop, so both edges arrive before the same
  // physics sample regardless of how quickly the browser dispatches them.
  await page.evaluate(async () => {
    const { FlightControls } = await import("/src/flight-controls.ts");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["earth"]);
    const fixture = window as any;
    fixture.controls.dispose();
    const ship = fixture.ship = new ShipDynamics();
    fixture.controls = new FlightControls(document.querySelector("canvas")!, () => ship.landingPhase);
    document.querySelector("#jump")!.textContent = "刹车";
  });
  const brake = page.locator("#jump");
  const touch = () => info.project.name === "mobile" ? brake.tap() : brake.click();
  const tap = () => info.project.name === "mobile" ? touch() : page.keyboard.press("Space");
  const sample = () => page.evaluate(() => {
    const { controls } = window as any;
    return [controls.read().brake, controls.read().brake];
  });
  await page.locator("canvas").focus();
  for (const phase of ["descending", "ascending"]) {
    await page.evaluate(phase => {
      const { ship, controls } = window as any;
      if (phase === "descending") ship.startLanding();
      else {
        ship.placeOnSurface("earth", [1, 0, 0]);
        ship.takeOff();
        ship.stepPilotFrame(0.2, controls.read());
      }
    }, phase);
    await tap();
    expect(await page.evaluate(() => {
      const { controls, ship } = window as any;
      const before = ship.landingPhase;
      ship.camera = ship.camera === "cockpit" ? "chase" : "cockpit";
      const input = controls.read();
      ship.stepPilotFrame(0.05, input);
      return [before, input.brake, ship.landingPhase, controls.read().brake];
    })).toEqual([phase, true, "manual", false]);
  }

  await tap(); // Manual flight still requires a held brake.
  expect(await sample()).toEqual([false, false]);
  await page.evaluate(() => (window as any).ship.startLanding());
  await tap();
  await page.evaluate(() => (window as any).ship.cancelLanding());
  expect(await sample()).toEqual([false, false]);
  await page.evaluate(() => (window as any).ship.startLanding());
  await tap();
  await page.evaluate(() => {
    const { ship } = window as any;
    ship.placeOnSurface("earth", [1, 0, 0]);
    ship.takeOff();
  });
  expect(await sample()).toEqual([false, false]); // Opposite guidance phase.
  for (const event of ["pointercancel", "lostpointercapture"]) {
    await brake.evaluate((button, event) => button.addEventListener("pointerdown", down => {
      button.dispatchEvent(new PointerEvent(event, { pointerId: (down as PointerEvent).pointerId }));
    }, { once: true }), event);
    await touch();
    expect(await sample()).toEqual([false, false]);
  }
  await tap();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await sample()).toEqual([false, false]);
  await tap();
  await page.evaluate(() => (window as any).controls.clear()); // Pause.
  expect(await sample()).toEqual([false, false]);
  await tap();
  await page.evaluate(() => (window as any).controls.setWalking(true));
  expect(await sample()).toEqual([false, false]);
});
