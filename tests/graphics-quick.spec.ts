import { expect, test } from "@playwright/test";
import { graphicsPreset } from "../src/graphics-settings";

test("观测和驾驶同步显示自定义，重新选超清可恢复同档预设", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize(info.project.name === "mobile"
    ? { width: 375, height: 780 } : { width: 840, height: 550 });
  const ultra = graphicsPreset("ultra");
  const custom = { ...ultra, preset: "custom", textures: "low", renderScale: .5 };
  await page.addInitScript(settings => {
    if (!localStorage.getItem("voyager-graphics-v2"))
      localStorage.setItem("voyager-graphics-v2", JSON.stringify(settings));
  }, custom);
  const canvas = page.locator("#canvas-host canvas");
  const observe = page.locator("#quality"), flight = page.locator("#flight-quality");
  const check = async (settings: typeof custom | typeof ultra) => {
    await expect(observe).toHaveValue(settings.preset);
    await expect(flight).toHaveValue(settings.preset);
    await expect(canvas).toHaveAttribute("data-graphics-preset", settings.preset);
    await expect(canvas).toHaveAttribute("data-texture-quality", settings.textures);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-graphics-v2")!))).toEqual(settings);
  };
  await page.goto("/#planet=mann");
  await expect(page.locator('#canvas-host[data-ready="true"]')).toBeVisible();
  await check(custom);
  await expect(observe.locator('option[value="custom"]')).toBeDisabled();
  const half = Number(await canvas.getAttribute("data-render-scale"));
  expect(half).toBeGreaterThan(0);
  await observe.selectOption("ultra", { force: true });
  await check(ultra);
  expect(Number(await canvas.getAttribute("data-render-scale"))).toBeCloseTo(half * 2, 2);

  await page.locator("#app [data-open-graphics]").first().click();
  const textures = page.locator("#graphics-textures");
  await textures.selectOption("low");
  await page.locator("#graphics-renderScale").fill("50");
  await page.getByRole("button", { name: "完成", exact: true }).click();
  await check(custom);
  await page.reload();
  await expect(page.locator('#canvas-host[data-ready="true"]')).toBeVisible();
  await check(custom);
  await page.getByRole("button", { name: "自由航行", exact: true }).click();
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-mode", "flight");
  await expect(page.locator("#loading-overlay")).toBeHidden();
  await check(custom);
  await expect(flight.locator('option[value="custom"]')).toBeDisabled();
  await flight.selectOption("ultra", { force: true });
  await check(ultra);
});
