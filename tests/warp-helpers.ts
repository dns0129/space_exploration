import { expect, type Page } from "@playwright/test";

export async function warp(page: Page, trigger: "jump" | "keyboard" = "jump", until: "pause-transit" | "ready" = "ready") {
  const engine = page.locator("#warp-engine");
  await expect(engine).toHaveAttribute("data-phase", "ready", { timeout: 45000 });
  // A slow WebGL frame may keep Playwright waiting for click() until after
  // charging. Capture all HUD transitions in the page before pressing Jump.
  const journal = await engine.evaluateHandle((element, pauseTransit) => {
    const phases: string[] = [];
    const observer = new MutationObserver(records => {
      for (let i = 0; i < records.length; i++) {
        const phase = records[i + 1]?.oldValue ?? element.getAttribute("data-phase");
        if (!phase || phase === records[i].oldValue) continue;
        phases.push(phase);
        // The next Playwright round trip can take longer than the transit
        // on a software renderer. Activate the real button on its first frame.
        if (pauseTransit && phase === "transit")
          document.querySelector<HTMLButtonElement>("#flight-pause")!.click();
      }
    });
    observer.observe(element, { attributeFilter: ["data-phase"], attributeOldValue: true });
    return { phases, observer };
  }, until === "pause-transit");
  try {
    if (trigger === "keyboard") await page.keyboard.press("j");
    else await page.locator("#flight-jump").click();
    const phases = () => journal.evaluate(log => log.phases);
    const expected = until === "pause-transit" ? ["charging", "transit"]
      : ["charging", "transit", "arrival", "cooldown", "ready"];
    for (const phase of expected) {
      await expect.poll(phases, { timeout: phase === "arrival" ? 45000 : 30000 }).toContain(phase);
    }
    expect(await phases()).toEqual(expected);
    await expect(engine).toHaveAttribute("data-phase", expected.at(-1)!);
  } finally {
    await journal.evaluate(log => log.observer.disconnect());
    await journal.dispose();
  }
}
