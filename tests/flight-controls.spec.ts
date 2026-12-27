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
