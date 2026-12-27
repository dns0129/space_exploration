import { expect, test, type Page } from "@playwright/test";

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
