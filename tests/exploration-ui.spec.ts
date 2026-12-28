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

// A whole row can fit its own grid while the dock clips the bottom of a glyph.
async function expectSurfaceReadings(page: Page, walking: boolean) {
  const ids = ["walking-planet", "walking-gravity", "walking-gravity-relative",
    ...(walking ? ["walking-speed", "walking-grounded", "walking-distance"] : ["flight-exit"])];
  await expect.poll(() => page.locator("#walking-panel").evaluate((panel, readings) => {
    const dock = panel.closest(".ui-dock")!.getBoundingClientRect();
    return readings.filter(id => {
      const item = document.getElementById(id)!;
      const range = document.createRange();
      range.selectNodeContents(item);
      const rect = id === "flight-exit" ? item.getBoundingClientRect() : range.getBoundingClientRect();
      return !rect.height || rect.top < dock.top || rect.bottom > dock.bottom ||
        rect.left < dock.left || rect.right > dock.right;
    });
  }, ids), { message: "竖屏探索仪表首屏读数必须完整显示" }).toEqual([]);
}

// Toasts deliberately ignore pointer events. Hit testing alone cannot tell
// whether a player can read the controls underneath a transient notification.
async function expectNoticeClear(page: Page) {
  await expect.poll(() => page.locator("#toast").evaluate(element => {
    const box = element.getBoundingClientRect();
    const issues = [];
    if (!box.width || box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
      issues.push("提示超出画面");
    for (const dock of document.querySelectorAll(".ui-workspace-flight .ui-dock, .header")) {
      const area = dock.getBoundingClientRect();
      if (box.left < area.right && box.right > area.left && box.top < area.bottom && box.bottom > area.top)
        issues.push(dock.className);
    }
    return issues;
  }), { message: "游戏提示挡住了操控面板" }).toEqual([]);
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
  await expect(page.locator("#toast")).toContainText(mobile ? "点「离开飞船」" : "E 离舱");
  await expect(page.locator("#flight-distance-summary")).toHaveText("已着陆");
  await expect(page.locator("#flight-land")).toHaveText(mobile ? "起飞" : "起飞（L）");
  await expect(page.locator("#flight-exit")).toHaveAccessibleName(mobile ? "离开飞船" : "离开飞船 E");
  await expect(page.locator("#flight-altitude")).toHaveText("离地 0 m");
  await expectNoticeClear(page);
  await expectReachable(page, "#flight-exit", "#flight-land", "#focus-hud");
  if (mobile) {
    await expectSurfaceReadings(page, false);
    await page.setViewportSize({ width: 320, height: 480 });
    const controls = page.locator(".flight-touch");
    const navigation = page.locator('[data-panel="navigation"] > .ui-panel-toggle');
    await expect(controls).toBeHidden();
    await expectReachable(page, "#flight-exit", "#flight-land");
    // The lift pad remains a way to launch if navigation is folded.
    await navigation.tap();
    await expectReachable(page, '[data-flight-input="KeyR"]');
    await navigation.tap();
    await expect(controls).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
  }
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
  if (mobile) await page.locator("#flight-exit").tap();
  else await page.locator("#flight-exit").click();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-mode", "walking");
  await expect(page.locator("#toast")).toContainText(mobile ? "按住「前进」" : "WASD 行走");
  await expectNoticeClear(page);
  if (mobile) {
    await expect(page.locator("#flight-nearest")).toHaveText("埃德蒙斯星");
    await expect(page.locator("#flight-altitude")).toContainText("红岩盆地");
    const viewports = [[740, 393], [568, 320], [530, 320], [844, 390], [915, 412], [320, 480], [320, 568], [320, 724]];
    const padsToggle = page.locator('[data-panel="touch"] > .ui-panel-toggle');
    for (const [width, height] of viewports) {
      const size = { width, height };
      await page.setViewportSize(size);
      await expectNoticeClear(page);
      await expectReachable(page, "#flight-land", "#flight-camera", "#flight-pause",
        '[data-flight-input="KeyW"]', '[data-flight-input="Space"]', '[data-flight-input="ShiftLeft"]');
      if (width === 320) {
        await expect.poll(() => page.evaluate(() => {
          const rect = (key: string) =>
            document.querySelector(`[data-flight-input="${key}"]`)!.getBoundingClientRect();
          const left = rect("KeyD"), right = rect("ArrowLeft");
          const fold = document.querySelector('.flight-touch > .ui-panel-toggle')!.getBoundingClientRect();
          return left.right <= innerWidth / 2 - 38 && right.left >= innerWidth / 2 + 38
            && fold.right <= innerWidth / 2 - 46
            && [left, right, rect("KeyA"), rect("ArrowRight")].every(box =>
              box.width >= 36 && box.height >= 36 && box.left >= 0 && box.right <= innerWidth);
        }), { message: "竖屏方向键要让开宇航服，折叠按钮也要留出手臂空间" }).toBe(true);
      }
      if (width > height) {
        await expectReachable(page, '[data-panel="touch"] > .ui-panel-toggle',
          '[data-panel="instruments"] > .ui-panel-toggle', '[data-flight-input="ArrowRight"]');
        await expect.poll(() => page.evaluate(() => {
          const left = document.querySelector(".flight-thrust-pad")!.getBoundingClientRect();
          const right = document.querySelector(".flight-steer-pad")!.getBoundingClientRect();
          const bar = document.querySelector(".flight-instruments")!.getBoundingClientRect();
          // At the default chase angle the boots reach 82% of the frame.
          return left.right < bar.left && right.left > bar.right && bar.top >= innerHeight * .82;
        }), { message: "横屏时方向键和仪表应留出角色脚下的地表" }).toBe(true);
      }
      if (width === 568) {
        await padsToggle.tap();
        await expect(page.locator('[data-flight-input="KeyW"]')).toBeHidden();
        await expect(page.locator('[data-flight-input="ArrowUp"]')).toBeHidden();
        await padsToggle.tap();
        await expectReachable(page, '[data-flight-input="KeyW"]', '[data-flight-input="ArrowUp"]');
      }
      await expect.poll(() => page.locator("#flight-marker span").evaluate(label => {
        const rect = label.getBoundingClientRect();
        const dock = document.querySelector(".ui-workspace-flight .ui-dock-bottom")!.getBoundingClientRect();
        return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom < dock.top;
      }), { message: "飞船距离必须在触控区上方完整显示" }).toBe(true);
      const readings = page.locator(".flight-instruments .ui-panel-inner :is(span,strong,small):visible");
      await expect(page.locator("#flight-altitude")).toBeVisible();
      await expect.poll(() => readings.evaluateAll(items => items.filter(item => {
        // A fraction of a CSS pixel is enough to replace a whole CJK glyph
        // with an ellipsis, even when rounded scrollWidth and clientWidth agree.
        const range = document.createRange();
        range.selectNodeContents(item);
        return item.scrollWidth > item.clientWidth ||
          range.getBoundingClientRect().width > item.getBoundingClientRect().width;
      }).map(item => item.textContent)), { message: "窄屏仪表文字被截断" }).toEqual([]);
    }
    // Return to the full HUD on a tall phone, then restore the folded panel
    // and compact mode used for the boarding checks below.
    await page.setViewportSize({ width: 412, height: 915 });
    await hud.click();
    await toggle.click();
    await expect(page.locator("#walking-planet")).toContainText("埃德蒙斯星");
    await expectSurfaceReadings(page, true);
    await toggle.click();
    await hud.click();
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
  await expect(page.locator("#flight-land")).toBeDisabled();
  await expect(page.locator("#flight-land")).toHaveText("请先继续探索");
  await expect(page.locator("#flight-marker")).not.toHaveClass(/return-available/);
  await pause.click();
  await expect(page.locator("#flight-land")).toBeEnabled();
  await expect(page.locator("#flight-marker")).toHaveClass(/return-available/);
  if (mobile) await page.locator("#flight-land").tap();
  else await page.locator("#flight-land").click();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-mode", "flight");
  await expect(page.locator("#toast")).toContainText(mobile ? "点「起飞」" : "按 L 起飞");
  await expect(page.locator("#flight-altitude")).toHaveText("离地 0 m");
  await expectNoticeClear(page);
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

test("手机地表关闭指南后可直接继续，返舱和回星图保留驾驶控制的折叠状态", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "使用手机触屏和窄屏布局");
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const portrait = { width: 320, height: 568 };
  const landscape = { width: 568, height: 320 };
  await page.setViewportSize(portrait);
  await page.addInitScript(() => localStorage.setItem("voyager-graphics-v2", JSON.stringify({
    baseQuality: "standard", preset: "standard", renderScale: 0.5,
  })));
  await page.goto("/#map=black-hole&orbit=miller");
  await page.locator("#map-land").tap();
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-landed", "true", { timeout: 90_000 });
  const pause = page.locator("#flight-pause");
  const exit = page.locator("#flight-exit");
  const land = page.locator("#flight-land");
  const toolbar = page.locator('[data-panel="toolbar"]');
  const toggle = toolbar.locator(".ui-panel-toggle");
  const useGuide = async (label: string) => {
    await page.locator("#help").tap();
    await page.getByRole("button", { name: "关闭操作指南" }).tap();
    await expect(page.locator("#help-dialog")).toBeHidden();
    await expect(pause).toHaveText(label);
    // Check before tapping. Playwright would otherwise scroll the dock for us.
    await expectReachable(page, "#flight-pause");
  };

  await useGuide("继续航行");
  await expect(exit).toBeDisabled();
  await expect(exit).toHaveAccessibleName("继续航行后离舱");
  await expect(page.locator("#walking-hint")).toContainText("继续航行");
  await expect(land).toHaveText("继续并起飞");
  await page.setViewportSize(landscape);
  await expectReachable(page, "#flight-pause");
  await pause.tap();
  await expectReachable(page, "#flight-exit");
  await expect(exit).toHaveAccessibleName("离开飞船");
  await exit.tap();
  await expect(land).toHaveText("返回飞船");

  await toggle.tap();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Leaving compact mode reapplies the original folded toolbar. The
  // existing resume control must stay outside its inert body at that point.
  const compact = page.locator("#focus-hud");
  await compact.tap();
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await useGuide("继续探索");
  await compact.tap();
  await expect(compact).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toolbar.locator(".ui-panel-body")).toHaveJSProperty("inert", true);
  await expect(page.locator(".ui-dock-right > #flight-pause")).toHaveCount(1);
  await expectReachable(page, "#flight-pause");
  await expect(land).toBeDisabled();
  await expect(page.locator("#walking-hint")).toContainText("继续探索");
  await page.setViewportSize(portrait);
  await expectReachable(page, "#flight-pause");
  await pause.tap();
  await expect(toolbar.locator("#flight-pause")).toHaveText("暂停探索");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(land).toHaveText("返回飞船");
  await land.tap();
  await expect(land).toHaveText("起飞");

  await useGuide("继续航行");
  await expect(page.locator(".ui-dock-right > #flight-pause")).toHaveCount(1);
  await page.locator("#mode-observe").tap();
  await expect(page.locator("#star-map")).toBeVisible();
  await expect(page.locator("#map-land")).toHaveAttribute("aria-label", "在米勒星降落探索");
  await expect(toolbar.locator("#flight-pause")).toHaveCount(1);
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
