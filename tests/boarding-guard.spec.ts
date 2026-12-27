import { expect, test } from "@playwright/test";

test("离舱、返舱后旧按钮不能连点，新的 E 指令仍生效", async ({ page }, info) => {
  // Drive the real HUD with explicit telemetry samples. Even a slow browser
  // cannot deliver the next sample between taps unless the test requests it.
  await page.goto("/api/world");
  await page.evaluate(async () => {
    const { FlightInterface } = await import("/src/flight-ui.ts");
    document.body.innerHTML = '<main class="main"></main>';
    const commands: string[] = [];
    const scene = {
      walking: false, walkingCamera: "third",
      flightState: () => ({ target: "mann", camera: "chase", assist: true }),
      async walkFlight() {
        this.walking = !this.walking;
        commands.push(this.walking ? "exit" : "board");
        return null;
      },
      landFlight() { commands.push("takeoff"); return null; },
      setFlightPaused() {},
    };
    const hud = new FlightInterface(() => {}, () => {});
    Object.assign(hud, { active: true, scene, landingPhase: "landed" });
    document.querySelector<HTMLElement>("#flight-ui")!.hidden = false;
    const sample = () => (hud as any).update({
      target: "mann", nearest: "mann", systemId: "black-hole", landingPhase: "landed",
      elapsed: 0, distanceKm: 0, heading: 0, speedKm: 0, cruiseSpeedKm: 100, lowFlightSpeedMps: 10,
      warpPhase: "ready", warpProgress: 0,
      environment: { profile: { solid: true, gravity: 9 }, body: { id: "mann" }, lowFlight: true, groundAltitudeKm: 0 },
      walking: scene.walking ? { bodyId: "mann", speedMps: 0, distanceToShipM: 8, grounded: true, gravity: 9 } : null,
    });
    (window as any).boarding = { sample, commands };
    sample();
  });

  const sample = () => page.evaluate(() => (window as any).boarding.sample());
  const commands = () => page.evaluate(() => (window as any).boarding.commands);
  const exit = page.locator("#flight-exit"), land = page.locator("#flight-land");
  const tap = (button: typeof exit) => info.project.name === "mobile" ? button.tap() : button.click();
  await expect(exit).toHaveAttribute("aria-keyshortcuts", "E");
  await tap(exit);
  await expect(exit).toBeHidden();
  await expect(exit).toBeDisabled();
  await expect(land).toBeDisabled();
  await exit.evaluate(button => (button as HTMLButtonElement).click());
  expect(await commands()).toEqual(["exit"]);

  await sample();
  await expect(land).toHaveAccessibleName(/返回飞船/);
  await expect(land).toHaveAttribute("aria-keyshortcuts", "E");
  await tap(land);
  await expect(land).toBeDisabled();
  await expect(land).toHaveAccessibleName("正在更新操作");
  await expect(land).not.toHaveAttribute("aria-keyshortcuts", /./);
  await land.evaluate(button => (button as HTMLButtonElement).click());
  expect(await commands()).toEqual(["exit", "board"]);

  // A new keyboard command addresses the current state even before telemetry.
  await page.keyboard.press("KeyE");
  await page.keyboard.press("KeyE");
  expect(await commands()).toEqual(["exit", "board", "exit", "board"]);
  // A contact begun while the label was unavailable cannot activate takeoff.
  await land.evaluate(button => button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, button: 0, pointerType: "touch" })));
  await sample();
  await land.evaluate(button => button.dispatchEvent(new PointerEvent("click", { pointerId: 7, detail: 1 })));
  expect(await commands()).toEqual(["exit", "board", "exit", "board"]);
  await expect(land).toHaveAccessibleName(/起飞/);
  await expect(land).toHaveAttribute("aria-keyshortcuts", "L");
  await tap(land);
  expect(await commands()).toEqual(["exit", "board", "exit", "board", "takeoff"]);
});
