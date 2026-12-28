import { test, expect } from "@playwright/test";

test("卫星有独立观测模型、信息和锁定导航，可跃迁到月球", async ({ page }, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/#planet=moon");
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-ready", "true");
  const selector = page.getByRole("combobox", { name: "卫星导航", exact: true });
  expect(await selector.locator("option").count()).toBe(27);
  for (const [id, name] of [["moon", "月球"], ["io", "木卫一"], ["titan", "土卫六"], ["miranda", "天卫五"], ["triton", "海卫一"]]) {
    await selector.selectOption(id);
    await expect(page.locator("#canvas-host")).toHaveAttribute("data-body", id);
    await expect(page.locator("h1")).toContainText(name);
    await expect(page.locator(".facts")).toContainText("中心");
    await page.screenshot({ path: info.outputPath(`${id}-observation.png`) });
  }
  await page.getByRole("button", { name: "自由航行", exact: true }).click();
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-mode", "flight");
  await expect(page.locator("#loading-overlay")).toBeHidden();
  await page.getByRole("combobox", { name: "航行画质" }).selectOption("standard");
  await selector.selectOption("moon");
  await expect(page.locator("#flight-target")).toHaveText("月球");
  await page.locator("#flight-align").click();
  await expect(page.locator("#flight-marker span")).toHaveText("月球");
  await page.locator("#flight-jump").click();
  await expect(selector).toBeDisabled();
  await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await expect(page.locator("#flight-nearest")).toHaveText("月球");
  await page.locator("#flight-pause").click();
  await page.locator("#flight-save").click();
  await expect(page.locator("#flight-storage")).toHaveText(/已保存 · (服务端|本机)/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")!));
  expect(saved.target).toBe("moon");
  await selector.selectOption("io");
  await page.locator("#flight-resume").click();
  await expect(page.locator("#flight-target")).toHaveText("月球");
  await page.screenshot({ path: info.outputPath("moon-arrival.png") });
  expect(errors).toEqual([]);
});

test("近地太空档推进和减速脉冲可见，暂停时键盘不会启动跃迁", async ({ page }, info) => {
  test.setTimeout(180000);
  const world = await (await page.request.get("/api/world")).json();
  const earth = world.bodies.find((body: any) => body.id === "earth");
  await page.request.get("/api/flight/save");
  expect((await page.request.post("/api/flight/save", { data: {
    version: 2, worldLayoutVersion: world.layoutVersion, position: [earth.position[0], earth.position[1], earth.position[2] + earth.radius + 50 / world.unitsKm],
    velocity: [0, 0, 0], orientation: [0, 1, 0, 0], target: "mars", camera: "cockpit", assist: false, elapsed: 0, cruiseSpeedKm: 500,
  } })).ok()).toBe(true);
  await page.goto("/#planet=earth");
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-ready", "true");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const terrain = /\/terrain\/[^/]+\.json$/;
  await page.route(terrain, async route => { await gate; await route.continue(); });
  const started = page.waitForRequest(terrain);
  await page.locator("#mode-flight").click();
  try {
    await started;
    await expect(page.locator("#loading-overlay")).toBeVisible();
    const count = await page.locator("canvas").evaluate(async canvas => {
      const before = Number(canvas.dataset.worldRenderCount);
      for (let i = 0; i < 4; ++i) await new Promise(requestAnimationFrame);
      return [before, Number(canvas.dataset.worldRenderCount)];
    });
    expect(count[0]).toBeGreaterThan(0);
    expect(count[1]).toBe(count[0]);
  } finally {
    release();
  }
  await expect(page.locator("#loading-overlay")).toBeHidden({ timeout: 60_000 });
  // Keep the resolved gate in place until all parallel terrain requests have
  // been delivered, including requests already in transit at release time.
  await page.unrouteAll({ behavior: "wait" });
  await page.getByRole("combobox", { name: "航行画质" }).selectOption("standard");
  await page.locator("#flight-resume").click();
  // At 50 km the current engine uses the ordinary space preset, even in air.
  await expect(page.locator("#flight-engine")).toHaveText("巡航档");
  const jump = page.locator("#flight-jump");
  const hint = page.locator("#warp-hint");
  const mobile = info.project.name === "mobile";
  await expect(jump).toBeEnabled();
  await page.locator("#flight-pause").click();
  await expect(jump).toBeEnabled();
  await expect(jump).toHaveAccessibleName("继续并跃迁");
  await expect(jump).toHaveAttribute("title", "继续航行并启动跃迁");
  await expect(hint).toHaveText(mobile ? "点「继续并跃迁」即可启航" : /继续航行再按 J/);
  await page.keyboard.press("j");
  await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "ready");
  await expect(page.locator("#flight-pause")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#flight-pause").click();
  await expect(jump).toBeEnabled();
  await expect(jump).toHaveAccessibleName(mobile ? "跃迁" : "跃迁 J");
  await expect(jump).toHaveAttribute("title", mobile ? "启动跃迁" : "启动跃迁（J）");
  await expect(hint).toContainText(mobile ? "点「跃迁」" : "按 J 蓄能启航");
  await page.keyboard.down("w");
  await expect.poll(async () => Number((await page.locator("#flight-speed").innerText()).replaceAll(",", ""))).toBeGreaterThan(100);
  await page.keyboard.up("w");
  // Observe the in-game pulse before sending Space. A slow trip through
  // the driver can otherwise miss all of its bright frames. Freezing via
  // the actual pause button also keeps the light in the captured frame.
  const pulse = page.locator("#flight-deceleration");
  await pulse.evaluate(element => {
    const observer = new MutationObserver(() => {
      if (Number(getComputedStyle(element).opacity) <= 0.2 || !element.getClientRects().length) return;
      observer.disconnect();
      document.querySelector<HTMLButtonElement>("#flight-pause")!.click();
    });
    observer.observe(element, { attributes: true, attributeFilter: ["style"] });
  });
  await page.keyboard.down("Space");
  try {
    await expect(page.locator("#flight-pause")).toHaveAttribute("aria-pressed", "true");
    await expect(pulse).toBeVisible();
    expect(await pulse.evaluate(element => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.2);
    await page.screenshot({ path: info.outputPath("deceleration-pulse.png") });
  } finally { await page.keyboard.up("Space"); }
  await page.locator("#flight-pause").click();
  await page.keyboard.down("Space");
  try { await expect(page.locator("#flight-speed")).toHaveText("0"); }
  finally { await page.keyboard.up("Space"); }
});
