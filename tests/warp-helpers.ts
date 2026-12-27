import { expect, type Page } from "@playwright/test";

export async function warp(page: Page, trigger: "jump" | "keyboard" = "jump") {
  const engine = page.locator("#warp-engine");
  await expect(engine).toHaveAttribute("data-phase", "ready", { timeout: 45000 });
  // A slow WebGL frame may keep Playwright waiting for click() until after
  // charging. Capture all HUD transitions in the page before pressing Jump.
  const journal = await engine.evaluateHandle(element => {
    const phases: string[] = [];
    const observer = new MutationObserver(records => {
      for (let i = 0; i < records.length; i++) {
        const phase = records[i + 1]?.oldValue ?? element.getAttribute("data-phase");
        if (phase && phase !== records[i].oldValue) phases.push(phase);
      }
    });
    observer.observe(element, { attributeFilter: ["data-phase"], attributeOldValue: true });
    return { phases, observer };
  });
  try {
    if (trigger === "keyboard") await page.keyboard.press("j");
    else await page.locator("#flight-jump").click();
    const phases = () => journal.evaluate(log => log.phases);
    for (const phase of ["charging", "transit", "arrival", "ready"]) {
      await expect.poll(phases, { timeout: phase === "arrival" ? 45000 : 30000 }).toContain(phase);
    }
    expect(await phases()).toEqual(["charging", "transit", "arrival", "cooldown", "ready"]);
    await expect(engine).toHaveAttribute("data-phase", "ready");
  } finally {
    await journal.evaluate(log => log.observer.disconnect());
    await journal.dispose();
  }
}
