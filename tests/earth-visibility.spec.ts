import { expect, test } from "@playwright/test";

test("地球观测减少背面提交，保持云边、山峰和完整大气并恢复测距几何", async ({ page }) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const samples = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    const host = document.createElement("div");
    host.style.cssText = "width:512px;height:348px";
    document.body.replaceChildren(host);
    writeGraphics(graphicsPreset("high"));
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    try {
      scene.setLoadingView(true);
      if (!await scene.selectBody("earth", () => {})) throw Error("Earth model unavailable");
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
      scene.resizeObserver.disconnect();
      const model = scene.currentModel, { camera, renderer } = scene;
      const surfaces = [model.surface, model.layers.clouds, model.layers.atmosphere];
      const sources = surfaces.map(m => m.geometry);
      const canvas = renderer.domElement, gl = renderer.getContext();
      const read = () => {
        scene.renderObservation();
        if (surfaces.some((m, i) => m.geometry !== sources[i])) throw Error("Observation changed source spheres");
        const data = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        if (gl.getError() !== gl.NO_ERROR) throw Error("WebGL readback failed");
        return { data, triangles: Number(canvas.dataset.triangles), calls: Number(canvas.dataset.drawCalls) };
      };
      const output = [];
      for (const [x, y, z] of [[0, .3, 3.9], [-.7, .45, 1.03], [0, 1.31, .001]]) {
        camera.position.set(x, y, z);
        camera.lookAt(0, 0, 0);
        scene.renderObservation();
        const visibility = scene.earthVisibility.get(model);
        scene.earthVisibility.set(model, { select() {}, restore() {} });
        const full = read();
        scene.earthVisibility.set(model, visibility);
        const trimmed = read();
        const changed = trimmed.data.reduce((n, byte, i) => n + Number(byte !== full.data[i]), 0);
        output.push({ full: full.triangles, trimmed: trimmed.triangles, changed,
          visible: full.data.some((byte, i) => i % 4 === 0 && byte > 40),
          draws: [full.calls, trimmed.calls] });
      }
      return output;
    } finally {
      scene.dispose();
    }
  });
  expect(errors).toEqual([]);
  for (const sample of samples) {
    expect(sample.visible).toBe(true);
    expect(sample.changed).toBe(0);
    expect(sample.trimmed).toBeLessThan(sample.full * 0.75);
    expect(sample.draws[0]).toBeGreaterThan(1);
    expect(sample.draws[1]).toBe(sample.draws[0]);
  }
});
