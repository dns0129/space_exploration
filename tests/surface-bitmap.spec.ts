import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/test-surface-image", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto("/test-surface-image");
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#f03510";
    ctx.fillRect(0, 0, 32, 8);
    ctx.fillStyle = "#1176ff";
    ctx.fillRect(0, 8, 32, 8);
    (window as any).jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 1));
  });
});

test("行星位图按原方向上传，改各向异性后像素一致，淘汰或取消会关闭位图", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { decodeSurfaceBitmap } = await import("/src/surface-bitmap.ts");
    const blob: Blob = (window as any).jpeg;
    const url = URL.createObjectURL(blob);
    const image = await new THREE.TextureLoader().loadAsync(url);
    URL.revokeObjectURL(url);
    const texture = await decodeSurfaceBitmap(blob, 32);
    if (!texture || texture.flipY) throw Error("Bitmap unavailable");
    const renderer = new THREE.WebGLRenderer();
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const fb = gl.createFramebuffer();
    const read = (map: typeof texture) => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
      renderer.initTexture(map);
      const data = new Uint8Array(32 * 16 * 4);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
        renderer.properties.get(map).__webglTexture, 0);
      gl.readPixels(0, 0, 32, 16, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      return data;
    };
    const reference = read(image);
    const exact = () => read(texture).every((value, i) => value === reference[i]);
    const initial = exact();
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const reuploaded = exact();
    const blueFirst = reference[2] > reference[0] && reference.at(-4)! > reference.at(-2)!;
    const pixels = texture.image;
    const live = pixels.width;
    gl.deleteFramebuffer(fb);
    image.dispose();
    texture.dispose();
    texture.dispose();
    const error = gl.getError();
    renderer.dispose();

    // Cancel between native decoding and delivery, before there is an
    // owning texture for the normal scene cleanup to dispose.
    const controller = new AbortController();
    const decode = window.createImageBitmap.bind(window);
    let late: ImageBitmap | undefined;
    window.createImageBitmap = (async (file: Blob, options: ImageBitmapOptions) => {
      late = await decode(file, options);
      controller.abort();
      return late;
    }) as typeof createImageBitmap;
    const aborted = await decodeSurfaceBitmap(blob, 32, controller.signal)
      .then(() => false, reason => reason.name === "AbortError");
    return { initial, reuploaded, blueFirst, error, aborted, live, freed: pixels.width, late: late?.width };
  });
  expect(result).toEqual({ initial: true, reuploaded: true, blueFirst: true, error: 0,
    aborted: true, live: 32, freed: 0, late: 0 });
});

test("浏览器忽略位图翻转选项时，网页和单文件复用原始压缩图片", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { decodeSurfaceBitmap } = await import("/src/surface-bitmap.ts");
    const { loadTextureImage } = await import("/src/texture-source.ts");
    const { loadInlineImage } = await import("/scripts/standalone-images.mjs");
    const blob: Blob = (window as any).jpeg;
    let attempts = 0, requests = 0;
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = ((file: Blob) => { attempts++; return decode(file); }) as typeof createImageBitmap;
    window.fetch = async () => { requests++; return new Response(blob); };
    const loader = new THREE.TextureLoader();
    const asBitmap = (image: Blob) => decodeSurfaceBitmap(image, 32);
    const online = await loadTextureImage(loader, "test.jpg", undefined, asBitmap);
    const local = { textContent: URL.createObjectURL(blob), voyagerImage: blob };
    const offline = await loadInlineImage(loader, local, "test.jpg", asBitmap);
    URL.revokeObjectURL(local.textContent);
    const normal = [online, offline].every(texture => texture.image instanceof HTMLImageElement
      && texture.image.width === 32 && texture.flipY);
    online.dispose();
    offline.dispose();
    return { attempts, requests, normal };
  });
  expect(result).toEqual({ attempts: 1, requests: 1, normal: true });
});
