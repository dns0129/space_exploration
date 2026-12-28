import { expect, test } from "@playwright/test";

test("飞行重绘标记不影响星图帧率上限，拍照仍在下一帧完成", async ({ page }) => {
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const host = document.createElement("div");
    host.style.cssText = "width:240px;height:160px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    // Drive the actual frame scheduler with a 120 Hz clock. Count calls
    // before the atlas applies its own idle limit or waits for the GPU.
    let count = 0, elapsed = 0, captures = 0;
    scene.starMap = {
      active: true,
      update(delta: number, capture: boolean) {
        count++;
        elapsed += delta;
        if (capture) captures++;
      },
    };
    const tick = (i: number) => {
      scene.animate(100 + i * 1000 / 120);
      cancelAnimationFrame(scene.frame);
    };
    try {
      const samples = [0, 60, 30].map(maxFps => {
        scene.graphics.maxFps = maxFps;
        scene.frameLimiter.reset();
        scene.lastTime = count = elapsed = 0;
        for (let i = 0; i <= 120; i++) {
          // Leaving flight and asynchronous surface maps can both set this.
          scene.flightFrameDirty = true;
          tick(i);
        }
        return [count, Math.round(elapsed * 1000)];
      });
      const photo = scene.capturePhoto();
      tick(121);
      tick(122);
      scene.starMap = undefined;
      return { samples, captures, count, photo: (await photo).type };
    } finally {
      scene.starMap = undefined;
      scene.dispose();
    }
  });
  expect(result).toEqual({ samples: [[121, 1000], [61, 1000], [31, 1000]], captures: 1, count: 32, photo: "image/png" });
});
