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
  const zoomed = await size();
  await activate("#mode-observe");
  await expect(page).toHaveURL(/#map=black-hole&orbit=mann$/);
  await expect(land).toHaveAttribute("aria-label", "在曼恩星降落探索");
  expect(await size()).toBe(zoomed);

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
  await expect(land).toHaveAttribute("aria-label", "在米勒星降落探索");
  expect(errors).toEqual([]);
});
