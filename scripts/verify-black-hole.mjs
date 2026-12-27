import assert from "node:assert/strict";
import { expect } from "@playwright/test";

/** Exercise the same planet route in the network build and the self-contained file. */
export async function verifyTidalLanding(page, id = "miller", { fromMap = false, reload = false } = {}) {
  if (!fromMap) {
    await page.locator("#mode-observe").click();
    await page.locator('[data-map-system="black-hole"]').click();
    await page.locator(`#map-dossier [data-map-pick="${id}"]`).click();
  }
  const ui = page.locator("#flight-ui"), canvas = page.locator("#canvas-host canvas");
  await page.locator("#map-land").click();
  await expect(ui).toHaveAttribute("data-landed", "true", { timeout: 90000 });
  await expect(canvas).toHaveAttribute("data-system", "black-hole");
  await expect(canvas).toHaveAttribute("data-render-mode", "surface");
  await expect(canvas).toHaveAttribute("data-surface-celestial-bodies", /gargantua/);
  await page.locator("#flight-exit").click();
  await expect(ui).toHaveAttribute("data-exploration", "walking", { timeout: 90000 });
  await expect(canvas).toHaveAttribute("data-physics-engine", "rapier");
  await page.locator("#flight-pause").click();
  await expect(page.locator("#flight-pause")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#flight-save").click();
  await expect(page.locator("#flight-storage")).toHaveText(/^已保存 · (本机|服务端)$/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")));
  assert.equal(saved.systemId, "black-hole");
  assert.equal(saved.landedBody, id);
  assert.equal(saved.walking.bodyId, id);
  assert.equal(saved.walking.grounded, true);
  await page.locator("#flight-camera").click();
  await expect(page.locator("#flight-camera")).toContainText("第三人称");
  await page.locator("#flight-resume").click();
  await expect(page.locator("#flight-camera")).toContainText("第一人称");
  if (reload) {
    // Read from persistent storage in a fresh JS runtime. The standalone
    // file changes only its fragment, so first return to its flight panel.
    const file = new URL(page.url()).protocol === "file:";
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
    await expect(page.locator("#canvas-host")).toHaveAttribute("data-ready", "true", { timeout: 90000 });
    if (file) await page.locator("#mode-flight").click();
    await expect(ui).toHaveAttribute("data-exploration", "ship", { timeout: 90000 });
    await expect(page.locator("#flight-resume")).toBeEnabled();
    await page.locator("#flight-pause").click();
    await page.locator("#flight-resume").click();
    await expect(ui).toHaveAttribute("data-exploration", "walking", { timeout: 90000 });
    await expect(canvas).toHaveAttribute("data-system", "black-hole");
    await expect(page.locator("#flight-camera")).toContainText("第一人称");
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")).walking.bodyId), id);
  }
  await page.locator("#flight-pause").click();
  await page.locator("#flight-land").click();
  await expect(ui).toHaveAttribute("data-mode", "flight");
  await expect(ui).toHaveAttribute("data-landed", "true");
  await page.locator("#flight-land").click();
  await expect(page.locator("#flight-surface")).toHaveAttribute("data-phase", "ascending");
  await expect(canvas).toHaveCount(1);
}

/** Same real navigation flow in the built website and the disconnected export. */
export async function verifyBlackHoleFlight(page) {
  const selector = page.locator("#star-system");
  await selector.selectOption("black-hole");
  await expect(page.locator("#flight-target-label")).toHaveText("导航目标 · 距阴影边缘");
  await expect(page.locator("button[data-body]:visible")).toHaveCount(4);
  await expect(page.locator('button[data-body="gargantua"]')).toBeVisible();
  await expect(page.locator("#flight-distance-unit")).toHaveText("光年");
  await expect(page.locator("#flight-land")).toBeDisabled();
  await expect(page.locator("#flight-land")).toHaveAttribute("title", /黑洞/);
  await page.locator("#flight-jump").click();
  await expect(page.locator("#warp-engine")).not.toHaveAttribute("data-phase", "ready");
  await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await expect(page.locator("canvas")).toHaveAttribute("data-system", "black-hole");
  await expect(page.locator("canvas")).toHaveAttribute("data-black-hole-resources", "true");
  await expect(page.locator("#flight-system")).toContainText("黑洞星系");
  await expect(page.locator("#flight-altitude")).toContainText("距阴影边缘");
  await expect(page.locator("#flight-surface-altitude")).toHaveText("无固体地表");
  // Save freezes in pause; restoring must re-select the black hole in the four-body system and sky.
  await page.locator("#flight-pause").click();
  await page.locator("#flight-save").click();
  await expect(page.locator("#flight-storage")).toHaveText(/^已保存 · (本机|服务端)$/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")));
  assert.equal(saved.systemId, "black-hole");
  assert.equal(saved.target, "gargantua");
  assert(saved.position.every(Number.isFinite));
  assert(Math.hypot(...saved.position) >= 6 * 30000 / 6371);
  await selector.selectOption("solar");
  await expect(page.locator("#flight-target-label")).toHaveText("导航目标");
  await page.locator("#flight-jump").click();
  await expect(page.locator("#warp-engine")).not.toHaveAttribute("data-phase", "ready");
  await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await expect(page.locator("canvas")).toHaveAttribute("data-system", "solar");
  await expect(page.locator("canvas")).toHaveAttribute("data-black-hole-resources", "false");
  await page.locator("#flight-resume").click();
  await expect(page.locator("canvas")).toHaveAttribute("data-system", "black-hole");
  await expect(selector).toHaveValue("black-hole");
  await expect(page.locator("#flight-target-label")).toHaveText("导航目标 · 距阴影边缘");
  await expect(page.locator("#flight-land")).toBeDisabled();
}
