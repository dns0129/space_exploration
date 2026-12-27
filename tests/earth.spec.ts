import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
import { setObservationSettings } from "./observation-helpers";

test("地球实际渲染，观察控制和图层工作正常", async ({ page }, testInfo) => {
  // Software WebGL needs more time for the denser Earth mesh and additional material layers.
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/#planet=earth");
  await expect(page.locator("#canvas-host")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.locator("#loading-overlay")).toBeHidden();
  await expect(page.locator("#altitude")).not.toContainText("—");
  // Portrait framing fits the entire globe in the available width. Use the
  // actual stage below the header, independent of the reported HUD altitude.
  const framing = await page.locator("#canvas-host").evaluate(host => {
    const { width, height } = host.getBoundingClientRect();
    return Math.max(1, 1.09 * height / width);
  });
  const overviewKm = 6371 * (Math.hypot(0.3, 3.9) * framing - 1);
  const nightKm = 6371 * (Math.hypot(3.6, 0.45, -1.2) * framing - 1);
  await expect(page.getByRole("heading", { name: "地球 EARTH" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "太阳系天体" }).locator("button[data-body]:visible"),
  ).toHaveCount(11);
  await expect(
    page.getByRole("button", { name: "火星，切换观测" }),
  ).toBeEnabled();

  // Inspect rendered pixels, so a successful DOM with a blank/failed WebGL scene cannot pass.
  const screenshot = PNG.sync.read(await page.locator("canvas").screenshot());
  let oceanPixels = 0;
  let surfacePixels = 0;
  for (let i = 0; i < screenshot.data.length; i += 4) {
    const [r, g, b] = screenshot.data.subarray(i, i + 3);
    if (b > 45 && b > r * 1.4 && g > 25) oceanPixels++;
    if (r > 60 && g > 50 && b > 25 && Math.abs(r - g) < 70) surfacePixels++;
  }
  expect(oceanPixels, "海洋和蓝色大气必须渲染").toBeGreaterThan(3000);
  expect(surfacePixels, "陆地和云层必须渲染").toBeGreaterThan(1000);
  await page.screenshot({
    path: testInfo.outputPath("earth-overview.png"),
    fullPage: testInfo.project.name !== "mobile",
  });

  if (testInfo.project.name === "mobile")
    await setObservationSettings(page, true);
  await page.getByRole("button", { name: "暂停自转" }).click();
  await expect(page.getByRole("button", { name: "继续自转" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "继续自转" }).click();
  await page.getByRole("combobox", { name: "自转演示速度" }).selectOption("5");
  await expect(
    page.getByRole("combobox", { name: "自转演示速度" }),
  ).toHaveValue("5");
  for (const layer of ["云层", "大气", "星空"]) {
    const toggle = page.getByRole("switch", { name: layer });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
  }
  await page
    .getByRole("combobox", { name: "渲染画质" })
    .selectOption("standard");
  await expect(
    page.getByRole("status").filter({ hasText: "已切换标准画质" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "渲染画质" }).selectOption("high");
  await page.getByRole("button", { name: "近地", exact: true }).click();
  await expect
    .poll(async () =>
      Number(
        (await page.locator("#altitude").innerText()).replace(/[^0-9]/g, ""),
      ),
    )
    .toBeLessThan(6500);
  await page.getByRole("button", { name: "夜景", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "夜景", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () =>
      Math.abs(
        Number(
          (await page.locator("#altitude").innerText()).replace(/[^0-9]/g, ""),
        ) - nightKm,
      ),
    )
    .toBeLessThan(200);
  if (testInfo.project.name === "mobile")
    await setObservationSettings(page, false);
  const nightScreenshot = PNG.sync.read(
    await page.locator("canvas").screenshot(),
  );
  let cityPixels = 0;
  for (let y = 0; y < nightScreenshot.height; y++) {
    for (
      let x = Math.floor(nightScreenshot.width / 2);
      x < nightScreenshot.width;
      x++
    ) {
      const offset = (y * nightScreenshot.width + x) * 4;
      const [r, g, b] = nightScreenshot.data.subarray(offset, offset + 3);
      if (r > 50 && r > g * 1.12 && g > b * 1.2) cityPixels++;
    }
  }
  expect(cityPixels, "夜面必须呈现暖色城市灯光").toBeGreaterThan(20);
  await page.screenshot({
    path: testInfo.outputPath("earth-night.png"),
    fullPage: testInfo.project.name !== "mobile",
  });
  await page.getByRole("button", { name: "重置视角" }).click();
  await expect(page.locator('[data-view="overview"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () =>
      Math.abs(
        Number(
          (await page.locator("#altitude").innerText()).replace(/[^0-9]/g, ""),
        ) - overviewKm,
      ),
    )
    .toBeLessThan(100);
  const previousAltitude = Number(
    (await page.locator("#altitude").innerText()).replace(/[^0-9]/g, ""),
  );
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await expect
    .poll(async () =>
      Number(
        (await page.locator("#altitude").innerText()).replace(/[^0-9]/g, ""),
      ),
    )
    .toBeLessThan(previousAltitude);
  await page.getByRole("button", { name: "操作指南" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "关闭操作指南" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("贴图加载失败时可见错误，重试后恢复场景", async ({ page }) => {
  // A complete outage must also block the compact fallback.
  const dayImages = /\/textures\/(?:low\/)?earth-day\.jpg(?:\?|$)/;
  await page.route(dayImages, (route) => route.abort());
  await page.goto("/#planet=earth");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("高清贴图未能完整加载");
  await expect(
    page.getByRole("button", { name: "放大", exact: true }),
  ).toBeDisabled();
  await page.unroute(dayImages);
  await page.getByRole("button", { name: "重新加载" }).click();
  await expect(page.locator("#canvas-host")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator("canvas")).toHaveCount(1);
});

test("高清资源缺失时保留 2K 地球，画质面板可在原场景重试", async ({ page }) => {
  test.setTimeout(150_000);
  const day = "**/textures/earth-day.jpg";
  await page.route(day, route => route.abort());
  await page.goto("/#planet=earth");
  const canvas = page.locator("#canvas-host canvas");
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-ready", "true");
  await expect(canvas).toHaveAttribute("data-earth-maps", "2k");
  await expect(canvas).toHaveAttribute("data-earth-fallback", "true");
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.getByRole("button", { name: "放大", exact: true })).toBeEnabled();
  const before = await canvas.elementHandle();
  await page.locator(".header-tools [data-open-graphics]").click();
  await expect(page.locator("#graphics-capabilities")).toContainText("2K 备用贴图");
  await page.unroute(day);
  const retry = page.locator("#graphics-retry");
  await retry.click();
  await expect(canvas).toHaveAttribute("data-earth-maps", /^(4|8)k$/, { timeout: 60_000 });
  await expect(canvas).toHaveAttribute("data-earth-fallback", "false");
  await expect(retry).toBeHidden();
  expect(await canvas.evaluate((element, previous) => element === previous, before)).toBe(true);
  await before.dispose();
});
