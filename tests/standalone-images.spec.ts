import { expect, test } from "@playwright/test";

test("离线图片只转换一次，旧浏览器及拒绝本地图片地址时仍能读取原图", async ({ page }) => {
  await page.route("**/test-inline", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto("/test-inline");
  const results = await page.evaluate(async () => {
    const { prepareInlineImage, loadInlineImage } = await import("/scripts/standalone-images.mjs");
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#cf762a";
    ctx.fillRect(0, 0, 1, 1);
    const source = canvas.toDataURL("image/png");
    const make = () => {
      const block = document.createElement("script");
      block.type = "application/x-voyager-image";
      block.textContent = source;
      document.body.appendChild(block);
      return block;
    };
    const calls: string[] = [];
    let blockLocal = false;
    const loader = {
      async loadAsync(url: string) {
        calls.push(url.split(":")[0]);
        if (blockLocal && url.startsWith("blob:")) throw Error("Image source blocked");
        const image = new Image();
        image.src = url;
        await image.decode();
        ctx.clearRect(0, 0, 2, 1);
        ctx.drawImage(image, 0, 0);
        return Array.from(ctx.getImageData(0, 0, 2, 1).data);
      },
    };
    const active = make(), legacy = make(), limited = make();
    // Force both paths, including on browsers that predate fromBase64.
    const original = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
    const create = URL.createObjectURL;
    let conversions = 0;
    const decode = (data: string) => {
      conversions++;
      return Uint8Array.from(atob(data), c => c.charCodeAt(0));
    };
    try {
      Object.defineProperty(Uint8Array, "fromBase64", { value: undefined, configurable: true });
      prepareInlineImage(legacy);
      Object.defineProperty(Uint8Array, "fromBase64", { value: decode, configurable: true });
      URL.createObjectURL = () => { throw Error("URLs unavailable"); };
      prepareInlineImage(limited);
      URL.createObjectURL = create;
      prepareInlineImage(active);
      prepareInlineImage(active);
    } finally {
      URL.createObjectURL = create;
      if (original) Object.defineProperty(Uint8Array, "fromBase64", original);
      else Reflect.deleteProperty(Uint8Array, "fromBase64");
    }
    const load = (element: HTMLScriptElement) => loadInlineImage(loader, element, "test.png");
    const images = [await load(legacy), await load(limited), await load(active), await load(active)];
    blockLocal = true;
    let reads = 0;
    const read = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (image) {
      reads++;
      read.call(this, image);
    };
    try {
      images.push(...await Promise.all([load(active), load(active)]), await load(active));
    } finally {
      FileReader.prototype.readAsDataURL = read;
    }
    return { calls, images, reads, conversions, restored: active.textContent === source,
      legacy: legacy.textContent === source, limited: limited.textContent === source };
  });
  expect(results).toMatchObject({ reads: 1, conversions: 2, restored: true, legacy: true, limited: true });
  expect(results.calls).toEqual(["data", "data", "blob", "blob", "blob", "blob", "data", "data", "data"]);
  for (const pixels of results.images) expect(pixels).toEqual([207, 118, 42, 255, 0, 0, 0, 0]);
});

test("离线图片回退时切换画质，取消者不再解码且保留其他调用方的读取", async ({ page }) => {
  await page.goto("/site.html");
  const result = await page.evaluate(async () => {
    const { loadInlineImage } = await import("/scripts/standalone-images.mjs");
    const image = new Blob(["image sample"], { type: "image/jpeg" });
    const block = { voyagerImage: image, textContent: URL.createObjectURL(image) };
    const early = new AbortController(), late = new AbortController();
    let reads = 0, decodes = 0;
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (file: Blob) {
      ++reads;
      late.abort();
      return original.call(this, file);
    };
    try {
      const loader = { async loadAsync(uri: string) {
        if (uri.startsWith("blob:")) throw Error("blocked");
        ++decodes;
        return uri.startsWith("data:image/jpeg");
      } };
      const load = (signal?: AbortSignal) => loadInlineImage(loader, block, "image.jpg", undefined, signal)
        .catch((e: Error) => e.name);
      const first = load(early.signal);
      early.abort();
      const skipped = await first;
      const before = reads;
      const [cancelled, completed] = await Promise.all([load(late.signal), load()]);
      return { before, reads, decodes, skipped, cancelled, completed };
    } finally {
      FileReader.prototype.readAsDataURL = original;
      if (block.textContent.startsWith("blob:")) URL.revokeObjectURL(block.textContent);
    }
  });
  expect(result).toEqual({ before: 0, reads: 1, decodes: 1,
    skipped: "AbortError", cancelled: "AbortError", completed: true });
});
