import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** A control can match :visible and still be behind a panel or a scroll edge. */
async function expectReachable(page: Page, ...selectors: string[]) {
  await expect.poll(() => page.evaluate(ids => ids.filter(id => {
    const element = document.querySelector(id);
    if (!element) return true;
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !hit || !element.contains(hit);
  }), selectors), { message: "这些按钮的触控中心被遮挡" }).toEqual([]);
}

test("暗渊星图支持降落，精简驾驶台保留离舱、返舱和触控", async ({ page }, info) => {
  test.setTimeout(240_000);
  const mobile = info.project.name === "mobile";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 800, height: 530 });
  await page.addInitScript(() => localStorage.setItem("voyager-graphics-v2", JSON.stringify({
    baseQuality: "standard", preset: "standard", renderScale: 0.5,
  })));
  await page.goto("/#map=black-hole");
  await expect(page.locator("#star-map")).toHaveAttribute("data-group", "black-hole");
  await expect(page.locator("#map-land")).toHaveCount(0);
  await expect(page.locator("#canvas-host canvas")).toHaveAttribute("data-map-moving", "false");
  await expectReachable(page, ...["miller", "mann", "edmunds"].map(body => `[data-map-body="${body}"]`));
  await page.locator('[data-map-body="edmunds"]').click();
  await expect(page.locator("#map-dossier .map-stats")).toContainText("地表重力");
  await expectReachable(page, "#map-land");
  await page.locator("#map-land").click();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-landed", "true", { timeout: 90_000 });
  await expect(page.locator("#loading-overlay")).toBeHidden();
  await expectReachable(page, "#flight-exit", "#flight-land", "#focus-hud");
  await expect(page.locator("#flight-marker")).toBeHidden();
  await expect(page.locator(".flight-crosshair")).toBeHidden();

  const toggle = page.locator('[data-panel="walking"] > .ui-panel-toggle');
  const hud = page.locator("#focus-hud");
  const pause = page.locator("#flight-pause");
  const align = page.locator("#flight-align");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await hud.click();
  await expect(hud).not.toBeFocused();
  await expect(hud).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".flight-propulsion")).toBeHidden();
  await expectReachable(page, "#flight-exit", "#flight-land", "#flight-camera", "#flight-pause");
  if (mobile) {
    await expectReachable(page, '[data-flight-input="KeyW"]');
    await page.setViewportSize({ width: 740, height: 393 });
    await expectReachable(page, '[data-flight-input="KeyW"]', '[data-panel="touch"] > .ui-panel-toggle');
  } else {
    await expect(page.locator(".flight-touch")).toBeHidden();
  }
  await page.locator("#flight-exit").click();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-mode", "walking");
  if (mobile) {
    await expect(page.locator("#flight-nearest")).toHaveText("埃德蒙斯星");
    await expect(page.locator("#flight-altitude")).toContainText("红岩盆地");
    for (const size of [{ width: 740, height: 393 }, { width: 568, height: 320 }, { width: 320, height: 724 }]) {
      await page.setViewportSize(size);
      await expectReachable(page, "#flight-land", "#flight-camera", "#flight-pause",
        '[data-flight-input="KeyW"]', '[data-flight-input="Space"]', '[data-flight-input="ShiftLeft"]');
      const readings = page.locator(".flight-instruments .ui-panel-inner :is(span,strong,small):visible");
      await expect(page.locator("#flight-altitude")).toBeVisible();
      await expect.poll(() => readings.evaluateAll(items => items
        .filter(item => item.scrollWidth > item.clientWidth + 1)
        .map(item => item.textContent)), { message: "窄屏仪表文字被截断" }).toEqual([]);
    }
  }
  await expect(pause).toHaveText("暂停探索");
  await expect(align).toHaveAttribute("title", /请先返回飞船/);
  await expectReachable(page, "#flight-land");
  await expect(page.locator("#flight-land")).toContainText("返回飞船");
  await expect(page.locator("#flight-marker span")).toHaveText(/^飞船 \d+\.\d m$/);
  await expect(page.locator("#flight-marker")).toBeVisible();
  await expect(page.locator("#flight-marker")).toHaveClass(/return-available/);
  await page.keyboard.press("h");
  const guide = page.getByRole("dialog", { name: "操作指南" });
  await expect(guide.locator("details[open]")).toHaveAttribute("data-guide", "walk");
  await expect(pause).toHaveText("继续探索");
  await guide.getByRole("button", { name: "关闭操作指南" }).click();
  await pause.click();
  await expect(page.locator("#flight-land")).toBeEnabled();
  await page.locator("#flight-land").click();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-mode", "flight");
  await expect(pause).toHaveText("暂停航行");
  await expect(align).toHaveAttribute("title", /请先起飞/);
  await hud.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(hud).toHaveAttribute("aria-pressed", "false");
  if (!mobile) {
    // Keep this ship checkpoint local to the test, independent of the shared server save.
    await page.route("**/api/flight/save", route => route.fulfill({ json: { ok: true } }));
    await page.locator("#flight-save").click();
    await expect(page.locator("#flight-storage")).toHaveText(/^已保存/);
    await page.keyboard.press("e");
    await expect(pause).toHaveText("暂停探索");
    await pause.click();
    await expect(pause).toHaveText("继续探索");
    await page.locator("#flight-resume").click();
    await expect(pause).toHaveText("继续航行");
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await expect(align).toHaveAttribute("title", /请先起飞/);
    // Keyboard operation retains focus so a second Space still controls the HUD.
    await hud.press("Space");
    await expect(hud).toBeFocused();
    await expect(hud).toHaveAttribute("aria-pressed", "true");
  }
});
