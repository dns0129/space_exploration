import { test, expect } from "@playwright/test";

test("单通道分条转换保持首尾行、分段接缝和缩小采样一致，读回不超过 4 MiB", async ({ page }) => {
  await page.goto("/site.html");
  const results = await page.evaluate(async () => {
    const { readTextureChannel } = await import("/src/scene-textures.ts");
    const input = document.createElement("canvas");
    input.width = 2048;
    input.height = 1162;
    const paint = input.getContext("2d", { willReadFrequently: true })!;
    const pixels = paint.createImageData(input.width, input.height);
    for (let y = 0, i = 0; y < input.height; y++) for (let x = 0; x < input.width; x++, i += 4) {
      pixels.data[i] = (x * 17 ^ y * 23) & 255;
      pixels.data[i + 1] = 255 - pixels.data[i];
      pixels.data[i + 3] = 255;
    }
    paint.putImageData(pixels, 0, 0);
    const output = [];
    for (const [width, height] of [[2048, 1162], [1536, 872]]) {
      const reference = document.createElement("canvas");
      reference.width = width; reference.height = height;
      const context = reference.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(input, 0, 0, width, height);
      const full = context.getImageData(0, 0, width, height).data;
      const original = CanvasRenderingContext2D.prototype.getImageData;
      const reads: number[] = [];
      try {
        CanvasRenderingContext2D.prototype.getImageData = function (...args) {
          const block = original.apply(this, args);
          reads.push(block.data.byteLength);
          return block;
        };
        const values = await readTextureChannel(input, width, height);
        let changed = 0, maximum = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const delta = Math.abs(full[4 * (y * width + x)] - values[(height - y - 1) * width + x]);
          if (delta !== 0) changed++;
          maximum = Math.max(maximum, delta);
        }
        output.push({ width, changed, maximum, reads, size: values.length, pixels: width * height });
      } finally {
        CanvasRenderingContext2D.prototype.getImageData = original;
      }
    }
    return output;
  });
  for (const result of results) {
    expect(result.size).toBe(result.pixels);
    expect(result.reads.length).toBeGreaterThan(1);
    expect(Math.max(...result.reads)).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(result.changed, JSON.stringify(result)).toBe(0);
  }
});
