import { test, expect } from "@playwright/test";
import { verifyTidalLanding } from "../scripts/verify-black-hole.mjs";

test("暗渊行星直达着陆、离舱与存档恢复，不预载地球贴图", async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [], textures: string[] = [];
  const mobile = info.project.name === "mobile";
  const id = mobile ? "mann" : "miller";
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/textures/")) textures.push(path);
  });
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 900, height: 600 });
  await page.goto(`/#map=black-hole&orbit=${id}`);
  await expect(page.locator("#star-map")).toHaveAttribute("data-parent", id);
  await verifyTidalLanding(page, id, { fromMap: true, reload: true });
  await page.locator("#flight-pause").click();
  await expect(page.locator("canvas")).toHaveAttribute("data-surface-frame-idle", "true");
  const boxes = await page.evaluate(() => {
    const rect = (query: string) => document.querySelector(query)!.getBoundingClientRect();
    const label = rect("#flight-marker span"), arrow = rect("#flight-marker");
    return { labelTop: label.top, markerBottom: Math.max(label.bottom, arrow.bottom),
      dockTop: rect(".ui-workspace-flight .ui-dock-bottom").top, headerBottom: rect(".header").bottom };
  });
  expect(boxes.labelTop).toBeGreaterThan(boxes.headerBottom);
  expect(boxes.markerBottom).toBeLessThan(boxes.dockTop);
  // A stable, paused scene should also stop writing unchanged HUD text.
  const idle = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas")!;
    const previous = canvas.dataset.worldRenderCount;
    let writes = 0;
    const observer = new MutationObserver(records => { writes += records.length; });
    for (const node of document.querySelectorAll("#flight-marker, #flight-land, .flight-instruments")) {
      observer.observe(node, { attributes: true, characterData: true, childList: true, subtree: true });
    }
    await new Promise(resolve => setTimeout(resolve, 650));
    observer.disconnect();
    return { writes, sameFrame: previous === canvas.dataset.worldRenderCount };
  });
  expect(idle).toEqual({ writes: 0, sameFrame: true });
  await page.screenshot({ path: info.outputPath(`${id}-lift.png`) });
  expect(textures.filter(file => /\/earth-/.test(file))).toEqual([]);
  expect(textures.some(file => file.includes(`/${id}-`))).toBe(true);
  expect(errors).toEqual([]);
});
