import { expect, test } from "@playwright/test";

test("换星后提示旧档保护和读档失败，保存或恢复后解除提示", async ({ page }, info) => {
  // Use the real flight HUD, dock scrolling and storage decisions, without
  // starting a renderer or writing to the server's shared save slot.
  await page.route("**/__checkpoint-hint", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/src/style.css">
      <body><div class="observatory flight-mode">
      <header class="header"><div class="header-tools"></div></header>
      <main class="main"><div class="planet-rail"></div><div class="destination-selectors"></div>
      <div class="planet-info"></div><div class="viewport-tools"></div><div class="altitude"></div>
      <div class="surface-placement"></div><div id="control-panel"></div></main>
      <div id="toast"></div></div></body></html>`,
  }));
  await page.goto("/__checkpoint-hint");
  await page.evaluate(async () => {
    const { FlightInterface } = await import("/src/flight-ui.ts");
    const { PanelLayout } = await import("/src/panel-layout.ts");
    const hud = new FlightInterface(() => {}, active => layout.setMode(active));
    const layout = new PanelLayout(() => {});
    const checkpoint = (target: string) => ({ target, landedBody: target, camera: "chase", assist: true, elapsed: 0 });
    let saved: ReturnType<typeof checkpoint> | null = null;
    let state = checkpoint("miller"), failRead = false, reading = false;
    Object.assign(hud, { store: {
      localServer: true,
      async connect() { return {}; },
      async read() {
        reading = true;
        await new Promise(resolve => setTimeout(resolve, 0));
        reading = false;
        if (failRead) throw new Error("offline");
        return saved;
      },
      async save(next: typeof state) { saved = next; return "local"; },
    } });
    const scene = {
      get inStation() { return state.target === "earth-station"; },
      get walking() { return this.inStation; },
      get aboardStarship() { return this.inStation; },
      async enterFlight() {
        if (reading) throw Error("本机读档未完成就开始编译地表场景");
        return true;
      },
      setFlightHandler() {}, setFlightTargetHandler() {}, setFlightPaused() {}, setQuality() {}, leaveFlight() {},
      flightState: () => state,
      async prepareFlightRestore() {},
      restoreFlight(next: typeof state) { state = next; return true; },
    };
    (window as any).launch = async (target: string, failed: boolean) => {
      if (hud.active) hud.stop();
      state = checkpoint(target);
      failRead = failed;
      const station = scene.inStation;
      await hud.launch(scene, target, () => {}, station ? undefined : {});
      (hud as any).update({
        target, nearest: target, systemId: station ? "solar" : "black-hole", landingPhase: station ? "manual" : "landed",
        elapsed: 0, distanceKm: 0, heading: 0, speedKm: 0, cruiseSpeedKm: 100, lowFlightSpeedMps: 10,
        warpPhase: "ready", warpProgress: 0,
        environment: { profile: { solid: true, gravity: 9 }, body: { id: target }, lowFlight: true, groundAltitudeKm: 0 },
        station: station ? { zone: "驾驶室" } : null,
        walking: station ? { speedMps: 0, distanceToShipM: 2, gravity: 9, grounded: true } : null,
      });
      return saved?.target;
    };
  });

  const mobile = info.project.name === "mobile";
  const launch = (target: string, failed = false) => page.evaluate(
    args => (window as any).launch(args.target, args.failed), { target, failed });
  const note = page.locator("#flight-save-note"), instrument = page.locator(".flight-save-info small");
  const save = page.locator("#flight-save"), resume = page.locator("#flight-resume");
  const activate = (button: typeof save) => mobile ? button.tap() : button.click();
  const ready = async () => {
    await expect(note).toBeHidden();
    await expect(note).toHaveText("");
    await expect(instrument).toHaveText("每 20 秒自动保存");
  };
  const warning = async (message: string, station = false) => {
    if (!mobile && !station) {
      await expect(note).toBeHidden();
      await expect(instrument).toBeVisible();
      return;
    }
    await expect(note).toContainText(message);
    await expect(note).toContainText("自动保存已暂停");
    await note.scrollIntoViewIfNeeded();
    await expect(note).toBeInViewport({ ratio: 0.99 });
    expect(await note.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight)).toBe(true);
  };

  await launch("miller");
  await ready();
  await expect(resume).toBeDisabled();
  await expect(page.locator("#flight-exit")).toBeInViewport();
  expect(await launch("mann")).toBe("miller");
  await expect(resume).toBeEnabled();
  await expect(instrument).toContainText("恢复旧档");
  await warning("手动保存会覆盖旧档");
  if (mobile) {
    await page.setViewportSize({ width: 320, height: 568 });
    await warning("手动保存会覆盖旧档");
  }
  expect(await launch("edmunds")).toBe("miller"); // A protected exit must not overwrite Miller.
  await warning("手动保存会覆盖旧档");
  await activate(save);
  await ready();
  if (mobile) await page.setViewportSize({ width: 915, height: 412 });
  expect(await launch("mann")).toBe("edmunds");
  await warning("手动保存会覆盖旧档");
  await activate(resume);
  await ready();
  expect(await launch("miller", true)).toBe("edmunds");
  await expect(resume).toBeDisabled();
  await expect(instrument).toContainText("重新进入可重试");
  await warning("读档失败");
  await activate(save);
  await ready();
  await expect(resume).toBeEnabled();

  if (!mobile) {
    const panelPositions = () => page.locator(".flight-title, .flight-instruments, #walking-panel, #station-map")
      .evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height];
      }));
    for (const failed of [false, true]) {
      await launch("earth-station", failed);
      await expect(page.locator("#flight-ui")).toHaveAttribute("data-exploration", "station");
      await expect(instrument).toBeHidden();
      await warning(failed ? "读档失败" : "手动保存会覆盖旧档", true);
      const before = await panelPositions();
      await activate(save);
      await ready();
      expect(await panelPositions()).toEqual(before);
    }
  }
});
