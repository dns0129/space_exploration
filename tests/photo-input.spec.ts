import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";

test("保存后立即退出摄影仍下载刚才的全屏构图，随后正常恢复界面", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 640, height: 480 });
  await page.addInitScript(() => localStorage.setItem("voyager-graphics-v2",
    JSON.stringify({ preset: "standard", baseQuality: "standard" })));
  await page.goto("/#planet=moon");
  await expect(page.locator('#canvas-host[data-ready="true"]')).toBeVisible();
  const canvas = page.locator("#canvas-host canvas");
  const size = () => canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
  const normal = await size();
  await page.keyboard.press("p");
  await expect(page.locator("#photo-mode")).toHaveAttribute("aria-pressed", "true");
  const framed = await size();
  expect(framed).not.toEqual(normal);
  const download = page.waitForEvent("download");
  // The user can press both keys between two slow frames. The download must
  // read back the photo before restoring the smaller observation viewport.
  await page.evaluate(() => {
    for (const code of ["Enter", "Escape"])
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown",
        { code, key: code, bubbles: true, cancelable: true }));
  });
  const file = await download;
  const photo = PNG.sync.read(await readFile((await file.path())!));
  expect([photo.width, photo.height]).toEqual(framed);
  await expect(page.locator("#photo-mode")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".header")).toBeVisible();
  await expect.poll(size).toEqual(normal);
});

async function doubleTap(page: Page, point: { x: number; y: number }) {
  // Queue both real touch sequences together so slow GPU frames don't split the gesture.
  const session = await page.context().newCDPSession(page);
  try {
    const start = Date.now() / 1000 - 0.2;
    await Promise.all([start, start + 0.12].flatMap(timestamp => [
      session.send("Input.dispatchTouchEvent", {
        type: "touchStart", touchPoints: [{ ...point, id: 0 }], timestamp,
      }),
      session.send("Input.dispatchTouchEvent", {
        type: "touchEnd", touchPoints: [], timestamp: timestamp + 0.04,
      }),
    ]));
  } finally {
    await session.detach();
  }
}

test("双击米勒星退出摄影保留暗渊总览，空格按输入方式返回星图或摄影按钮", async ({ page }, info) => {
  test.setTimeout(120_000);
  const mobile = info.project.name === "mobile";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#map=black-hole");
  const map = page.locator("#star-map");
  const motion = page.locator("#map-motion");
  const camera = page.locator("#photo-mode");
  const miller = page.locator('#star-map-labels [data-map-body="miller"]');
  await expect(miller).toBeVisible();
  await expect(miller).not.toHaveAttribute("data-loading");
  await expect(motion).toHaveAttribute("aria-pressed", "true");
  if (mobile) await camera.tap();
  else await camera.click();
  await expect(map).toBeHidden();
  await expect(camera).toHaveAttribute("aria-pressed", "true");

  // The fullscreen camera reframes the planets. Use the live projection of
  // the hidden label so the gesture hits the sphere, never an empty backdrop.
  const point = await miller.evaluate(async label => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const bounds = document.querySelector("#canvas-host canvas")!.getBoundingClientRect();
    const projection = new DOMMatrixReadOnly((label as HTMLElement).style.transform);
    return { x: bounds.left + projection.m41, y: bounds.top + projection.m42 };
  });
  if (mobile) await doubleTap(page, point);
  else await page.mouse.dblclick(point.x, point.y);
  await expect(camera).toHaveAttribute("aria-pressed", "false");
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute("data-level", "system");
  await expect(page).toHaveURL(/#map=black-hole$/);

  if (!mobile) {
    await page.keyboard.press("Space");
    await expect(motion).toHaveAttribute("aria-pressed", "false");
    await expect(camera).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Space");
    await expect(motion).toHaveAttribute("aria-pressed", "true");

    await camera.press("Enter");
    await expect(camera).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(camera).toBeFocused();
    await page.keyboard.press("Space");
    await expect(camera).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("p");
  }

  if (mobile) await miller.tap();
  else await miller.click();
  await expect(map).toHaveAttribute("data-parent", "miller");
  await expect(page.locator("#map-land")).toBeVisible();
});
