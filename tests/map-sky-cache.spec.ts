import { expect, test } from "@playwright/test";

test("星图与航行共用星空缓存，行星仍在公转，俯视与换航区后画面匹配直绘", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    const host = document.createElement("div"), labels = document.createElement("div");
    host.style.cssText = navigator.maxTouchPoints ? "width:412px;height:916px" : "width:640px;height:360px";
    document.body.replaceChildren(host, labels);
    writeGraphics({ ...graphicsPreset("standard"), renderScale: 0.5 });
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    scene.setLoadingView(true); // Only advance the atlas at known simulation times.
    const open = async (group: string) => {
      scene.showStarMap({ group }, labels, () => {});
      await Promise.all(scene.mapView.activeNodes.map((node: any) => node.loading));
      if (labels.querySelector('[data-loading="error"]')) throw Error("星图材质未加载");
    };
    try {
      await scene.prepareNavigation();
      await open("black-hole");
      const map = scene.mapView, { renderer, hdr } = scene;
      map.paused = false;
      const gl = renderer.getContext();
      const read = () => {
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      // Repaint the exact current pose without another tick of the orbit or disk.
      const compare = (frame: Uint8Array) => {
        hdr.begin();
        try { renderer.render(map.scene, map.camera); }
        finally { hdr.finish(); }
        const direct = read();
        let peak = 0;
        for (let i = 0; i < frame.length; i++) peak = Math.max(peak, Math.abs(frame[i] - direct[i]));
        return peak;
      };
      // The original sky and the offscreen panorama share one material.
      let draws = 0;
      const material = map.sky.mesh.material;
      const before = material.onBeforeRender;
      material.onBeforeRender = (...args: unknown[]) => { draws++; before.apply(material, args); };
      for (let i = 0; i < 6; i++) map.update(0.25);
      const first = read(), warmDraws = draws;
      const miller = map.activeNodes.find((node: any) => node.body === "miller");
      const position = miller.root.position.clone();
      for (let i = 0; i < 3; i++) map.update(0.25);
      const later = read(), steadyDraws = draws - warmDraws;
      const moved = !position.equals(miller.root.position) && first.some((value, i) => value !== later[i]);
      const differences = [compare(later)];
      // Drop the lens with the black-hole panorama still warm. Rewarm
      // the ordinary sky before changing the camera independently.
      map.paused = true;
      await open("barnard");
      map.update(0.25);
      const other = read();
      differences.push(compare(other));
      for (let i = 0; i < 5; i++) map.update(0, true);
      map.setProjection(true);
      map.update(0.25);
      const overhead = read();
      differences.push(compare(overhead));
      // Changing the render scale clears the drawing buffer even when the
      // viewport is unchanged. A paused atlas should repaint exactly once.
      for (let i = 0; i < 3; ++i) map.update(.1);
      const pose = map.camera.matrixWorld.clone(), previousWidth = gl.drawingBufferWidth;
      let paints = 0;
      const render = map.skyFrame.render.bind(map.skyFrame);
      map.skyFrame.render = (...args: unknown[]) => { paints++; return render(...args); };
      map.update(.1);
      const beforeScale = paints;
      writeGraphics({ ...graphicsPreset("standard"), renderScale: .75 });
      map.update(.1);
      const scaled = read(), afterScale = paints;
      map.update(.1);
      const rescaled = {
        paints: [beforeScale, afterScale, paints], increased: gl.drawingBufferWidth > previousWidth,
        lit: scaled.some((v, i) => i % 4 !== 3 && v > 50), sameView: pose.equals(map.camera.matrixWorld),
      };
      return {
        shared: map.skyFrame === scene.skyFrame, warmDraws, steadyDraws, moved, differences, rescaled,
        switched: later.some((value, i) => value !== other[i]),
        turned: other.some((value, i) => value !== overhead[i]), gl: gl.getError(),
      };
    } finally { scene.dispose(); }
  });
  expect(errors).toEqual([]);
  expect(result).toMatchObject({ shared: true, steadyDraws: 0, moved: true, turned: true, switched: true, gl: 0 });
  expect(result.warmDraws).toBeGreaterThan(0);
  expect(result.rescaled).toEqual({ paints: [0, 1, 1], increased: true, lit: true, sameView: true });
  expect(Math.max(...result.differences)).toBeLessThanOrEqual(1);
});
