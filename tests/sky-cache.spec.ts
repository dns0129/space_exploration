import { expect, test } from "@playwright/test";

test("固定视角的星空复用保留原始像素，镜头、遮挡、引力透镜和画质变化均可立即更新", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { GalaxySky } = await import("/src/galaxy-sky.ts");
    const { SkyFrameCache } = await import("/src/sky-frame-cache.ts");
    const renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true, antialias: false });
    const scene = new THREE.Scene(), sky = new GalaxySky(), cache = new SkyFrameCache();
    const camera = new THREE.PerspectiveCamera(61, 1.5, 0.01, 5000);
    const target = new THREE.WebGLRenderTarget(144, 96);
    const pixels = new Uint8Array(256 * 128 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = (i / 4) % 256;
      pixels[i+1] = Math.floor(i / 1024) * 2;
      pixels[i+2] = (i / 4 + Math.floor(i / 1024)) % 63 * 4;
      pixels[i+3] = 255;
    }
    const texture = new THREE.DataTexture(pixels, 256, 128);
    const occluder = new THREE.Mesh(new THREE.SphereGeometry(0.35), new THREE.MeshBasicMaterial({ color: 0x00cc66 }));
    occluder.position.set(0, 0, -2);
    const lens = new THREE.Object3D();
    lens.position.set(3, 0, -8);
    sky.setTexture(texture);
    sky.setView([0, 0, 0], 1, 1, true, "black-hole");
    sky.setBlackHoleLens(lens);
    scene.add(sky.mesh, occluder, lens);
    let captures = 0;
    const before = sky.mesh.material.onBeforeRender;
    sky.mesh.material.onBeforeRender = (...args: unknown[]) => { captures++; before.apply(sky.mesh.material, args); };
    const draw = (direct = false) => {
      renderer.setRenderTarget(target);
      if (direct) renderer.render(scene, camera);
      else cache.render(renderer, scene, camera, sky);
      const frame = new Uint8Array(target.width * target.height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, frame);
      return frame;
    };
    const errors: number[] = [];
    const compare = () => {
      const raw = draw(true), cached = draw();
      let max = 0;
      for (let i = 0; i < raw.length; i++) max = Math.max(max, Math.abs(raw[i]-cached[i]));
      errors.push(max);
    };
    for (let i = 0; i < 5; i++) draw();
    const firstCaptures = captures;
    const a = draw();
    occluder.position.x = 0.7;
    const b = draw();
    const afterCaptures = captures;
    compare();
    for (const change of [
      () => { lens.position.x = -3; },
      () => { camera.rotateY(0.2); },
      () => { sky.setDetailed(false); },
      () => { sky.setView([0.4, 0.5, 0.2], 0.7, 1, true, "echo-rift"); },
      () => { target.setSize(132, 88); },
    ]) {
      change();
      compare();
      for (let i = 0; i < 4; i++) draw();
      compare();
    }
    const gl = renderer.getContext().getError();
    renderer.setRenderTarget(null);
    cache.dispose(); sky.dispose(); texture.dispose();
    occluder.geometry.dispose(); occluder.material.dispose(); target.dispose();
    renderer.dispose();
    return { errors, firstCaptures, afterCaptures, foregroundChanged: a.some((n,i) => n !== b[i]), gl };
  });
  expect(errors).toEqual([]);
  expect(result.gl).toBe(0);
  expect(result.foregroundChanged).toBe(true);
  expect(result.firstCaptures).toBeGreaterThan(0);
  expect(result.afterCaptures).toBe(result.firstCaptures);
  expect(Math.max(...result.errors)).toBeLessThanOrEqual(1);
});
