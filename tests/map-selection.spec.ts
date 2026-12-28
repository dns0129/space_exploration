import { expect, test } from "@playwright/test";

test("重复打开星图保留选中的行星与缩放，摄影、观测和着陆使用当前目标", async ({ page }, info) => {
  test.setTimeout(180_000);
  const mobile = info.project.name === "mobile";
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 900, height: 600 });
  await page.addInitScript(() => localStorage.setItem("voyager-graphics-v2", JSON.stringify({
    preset: "standard", baseQuality: "standard", renderScale: 0.5,
  })));
  const activate = async (selector: string) => {
    const button = page.locator(selector);
    if (mobile) await button.tap();
    else await button.press("Enter");
  };
  const map = page.locator("#star-map");
  const land = page.locator("#map-land");
  const host = page.locator("#canvas-host");
  await page.goto("/#map=black-hole");
  await activate('[data-map-pick="mann"]');
  await expect(map).toHaveAttribute("data-parent", "mann");
  const size = () => page.locator('[data-map-body="mann"]').evaluate(
    node => parseFloat((node as HTMLElement).style.getPropertyValue("--node-radius")));
  await expect(page.locator('[data-map-body="mann"]')).not.toHaveAttribute("data-loading");
  // The same node is reused from the system map until the next render.
  await expect.poll(size).toBeGreaterThan(20);
  const initial = await size();
  await activate("#map-zoom-in");
  await expect.poll(size).toBeGreaterThan(initial);
  if (!mobile) {
    await expect(page.locator("#map-zoom-in")).toBeFocused();
    await page.keyboard.press("r");
    await expect.poll(size).toBeCloseTo(initial, 1);
    await page.keyboard.press("=");
    await expect.poll(size).toBeGreaterThan(initial);
    await page.keyboard.press("h");
    await expect(page.locator("#help-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#help-dialog")).toBeHidden();
  }
  const zoomed = await size();
  await activate("#mode-observe");
  await expect(page).toHaveURL(/#map=black-hole&orbit=mann$/);
  await expect(land).toHaveAttribute("aria-label", "在曼恩星降落探索");
  expect(await size()).toBe(zoomed);
  if (mobile) {
    for (const [width, height] of [[320, 568], [740, 360], [375, 780]]) {
      await page.setViewportSize({ width, height });
      const panel = page.locator("#map-summary");
      await expect(page.locator(".map-stats")).toBeInViewport({ ratio: 1 });
      expect(await panel.evaluate(node => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
      await activate("#map-profile");
      await expect(page.locator("#map-profile")).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator(".map-facts")).toBeInViewport({ ratio: 1 });
      await expect(land).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(page.locator("#map-profile")).toHaveAttribute("aria-expanded", "false");
      await expect(map).toHaveAttribute("data-parent", "mann");
    }
    await page.setViewportSize({ width: 320, height: 568 });
  }

  await page.keyboard.press("p");
  await expect(page.locator("#photo-mode")).toHaveAttribute("aria-pressed", "true");
  const download = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  expect((await download).suggestedFilename()).toMatch(/^VOYAGER-mann-\d+\.png$/);
  await page.keyboard.press("Escape");
  await expect(map).toBeVisible();

  // A different selection must still reach the close-up and the landing
  // scene. In these two modes the top button really should reopen the map.
  await activate("#map-back");
  await activate('[data-map-pick="miller"]');
  await activate("#mode-observe");
  await expect(land).toHaveAttribute("aria-label", "在米勒星降落探索");
  await activate("#map-observe");
  await expect(host).toHaveAttribute("data-body", "miller", { timeout: 60_000 });
  await activate("#mode-observe");
  await expect(map).toBeVisible();
  await expect(land).toHaveAttribute("aria-label", "在米勒星降落探索");
  await activate("#map-land");
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-landed", "true", { timeout: 90_000 });
  await expect(host).toHaveAttribute("data-body", "miller");
  await activate("#mode-observe");
  await expect(map).toBeVisible();
  await expect(page).toHaveURL(/#map=black-hole&orbit=miller$/);
  await page.reload();
  await expect(map).toHaveAttribute("data-parent", "miller");
  await expect(land).toHaveAttribute("aria-label", "在米勒星降落探索");
  expect(errors).toEqual([]);
});

test("星图在刷新后保留所选卫星，忽略跨轨道和跨航区目标", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?build=focus#map=solar&orbit=jupiter");
  await page.locator('#map-dossier [data-map-pick="io"]').click();
  await expect(page).toHaveURL(/\?build=focus#map=solar&orbit=jupiter&focus=io$/);
  await page.reload();
  await expect(page.locator("#map-observe")).toContainText("木卫一");
  await expect(page.locator('#map-dossier [data-map-pick="io"]')).toHaveAttribute("aria-pressed", "true");
  for (const focus of ["moon", "miller", "unknown"]) {
    await page.evaluate(value => { location.hash = "map=solar&orbit=jupiter&focus=" + value; }, focus);
    await expect(page).toHaveURL(/\?build=focus#map=solar&orbit=jupiter$/);
    await expect(page.locator("#map-observe")).toContainText("木星");
    await expect(page.locator("#map-land")).toHaveCount(0);
  }
  await page.evaluate(() => { location.hash = "map=black-hole&focus=edmunds"; });
  await expect(page.locator("#map-land")).toHaveAttribute("aria-label", "在埃德蒙斯星降落探索");
  await expect(page.locator("#star-map")).toHaveAttribute("data-level", "system");
});
