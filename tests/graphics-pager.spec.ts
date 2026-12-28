import { expect, test } from "@playwright/test";

test("画质面板按整行翻页，横竖屏和贴图重试时仍能触及全部选项", async ({ page }, info) => {
  const touch = info.project.name === "mobile";
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/__graphics", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="/src/style.css">
    <body><main class="observatory"><button data-open-graphics>画质设置</button>
    <div id="canvas-host"><canvas width="1920" height="1080" data-software-renderer="true"
      data-texture-memory-mi-b="168.5" data-texture-budget-mi-b="256"></canvas></div>
    </main></body></html>`,
  }));
  await page.goto("/__graphics");
  await page.evaluate(async () => {
    const { GraphicsControls } = await import("/src/graphics-controls.ts");
    new GraphicsControls();
    document.querySelector<HTMLButtonElement>("[data-open-graphics]")!.click();
  });
  const next = page.locator("#graphics-more");
  const activate = () => touch ? next.tap() : next.press("Enter");
  const sizes = touch ? [[320, 568], [568, 320], [320, 320], [430, 320], [390, 844]] : [[900, 540], [1366, 768], [420, 350]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const failed = height <= 350;
    await page.evaluate(failed => { document.querySelector("canvas")!.dataset.textureError = String(failed); }, failed);
    await expect(page.locator("#graphics-retry")).toBeVisible({ visible: failed });
    await expect(next).toBeVisible();
    await expect(next).toHaveText("更多选项");
    const first = await page.locator("#graphics-options").evaluate(grid => {
      const controls = Array.from(grid.querySelectorAll("select, input"));
      const footer = document.querySelector<HTMLElement>(".graphics-actions")!;
      const bounds = footer.getBoundingClientRect();
      const heading = document.createRange();
      heading.selectNodeContents(document.querySelector("#graphics-title")!);
      return { count: controls.length, lines: heading.getClientRects().length,
        fits: footer.scrollWidth <= footer.clientWidth + 1 && bounds.bottom <= innerHeight };
    });
    expect(first.fits).toBe(true);
    expect(first.lines).toBe(1);
    const visible = new Set<number>();
    for (let turn = 0; turn <= first.count + 2; ++turn) {
      const shown = await page.locator("#graphics-options").evaluate(grid => {
        const rect = grid.getBoundingClientRect();
        return Array.from(grid.querySelectorAll("select, input")).flatMap((control, i) => {
          const r = control.getBoundingClientRect();
          return r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1 ? [i] : [];
        });
      });
      for (const index of shown) visible.add(index);
      if (!turn) await page.screenshot({ path: info.outputPath(`graphics-${width}x${height}.png`) });
      if ((await next.innerText()).includes("回到顶部")) break;
      await activate();
    }
    await expect(next).toHaveText("回到顶部");
    expect([...visible].sort((a, b) => a - b), `${width} × ${height}`).toEqual(Array.from({ length: first.count }, (_, i) => i));
    await activate();
    await expect(page.locator("#graphics-options")).toHaveJSProperty("scrollTop", 0);
  }
  await page.setViewportSize({ width: 1440, height: 1080 });
  await expect(next).toBeHidden();
  await page.locator(".graphics-actions form button").click();
  await expect(page.locator("#graphics-dialog")).toBeHidden();
  expect(errors).toEqual([]);
});
