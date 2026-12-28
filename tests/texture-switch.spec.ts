import { expect, test, type Page } from "@playwright/test";

/** Use narrow strips so the real image loader, R8 conversion and GPU upload
 * paths run without allocating a full sky and several planets per test. */
async function openScene(page: Page, quality: "standard" | "high" | "ultra" = "standard") {
  await page.route("**/textures/**", async route => {
    const url = route.request().url();
    const width = url.includes("/textures/low/") ? 2048 : url.includes("-8k.") ? 8192 : 4096;
    await route.fulfill({ contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="2"><rect width="100%" height="2" fill="#68c"/></svg>` });
  });
  await page.goto("/site.html");
  await page.evaluate(async quality => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { writeGraphics, graphicsPreset } = await import("/src/graphics-settings.ts");
    writeGraphics(graphicsPreset(quality));
    const host = document.createElement("div");
    host.style.cssText = "width:320px;height:200px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    const cache = scene.textures;
    const disposed: string[] = [];
    const load = cache.loadImage.bind(cache);
    cache.loadImage = async (file: string, signal?: AbortSignal) => {
      const texture = await load(file, signal);
      texture.addEventListener("dispose", () => disposed.push(file));
      return texture;
    };
    (window as any).textureTest = {
      scene, cache, disposed,
      graphics: (preset: string) => writeGraphics(graphicsPreset(preset)),
      resident: () => Array.from(cache.resident.keys(), (map: any) => map.name).sort(),
    };
  }, quality);
}

async function holdResponse(page: Page, file: string) {
  let unblock!: () => void;
  const blocked = new Promise<void>(resolve => { unblock = resolve; });
  await page.route(`**/textures/${file}`, async route => {
    await blocked;
    await route.fallback();
  });
  return unblock;
}

async function openEarthObservation(page: Page) {
  await openScene(page, "ultra");
  await page.evaluate(async () => {
    const state = (window as any).textureTest, scene = state.scene;
    scene.resizeObserver.disconnect();
    scene.renderObservation = () => {}; // Exercise selection and texture ownership without compiling every globe.
    state.observe = async (body: string) => {
      scene.setLoadingView(true);
      await scene.selectBody(body, () => {});
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
      scene.setLoadingView(false);
    };
    await state.observe("earth");
  });
}

/** Exercise the real flight visibility, local and orbital samplers without
 * compiling a complete ship, HUD or terrain pass for every transition. */
async function openEarthFlight(page: Page) {
  await openScene(page, "ultra");
  await page.evaluate(async () => {
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    const state = (window as any).textureTest;
    const scene = state.scene;
    await prepareTerrainFields(["earth", "moon", "proxima-b"]);
    await scene.loadEarthTextures(() => {});
    scene.resizeObserver.disconnect();
    scene.camera.position.set(0, 0, 0);
    const ship = scene.dynamics = new ShipDynamics();
    scene.flying = true;
    scene.streamFlightMap = () => {}; // Only the Earth queue is under test.
    state.visit = (body: string, local = false) => {
      ship.jump(body);
      scene.renderPolicy.mode = local ? "surface" : "space";
      if (local) scene.snapshotSurfaceMaps(body);
      scene.updateSpaceWorld(ship.environment, local);
      if (!local) scene.updateEarthDetail(0, performance.now());
    };
    state.highCount = () => state.resident().filter((name: string) =>
      name.startsWith("earth-") && name.includes("-8k.")).length;
  });
}

test.afterEach(async ({ page }) => {
  await page.evaluate(() => (window as any).textureTest?.scene.dispose());
});

test("换档后地球首次加载无需等待旧响应，旧批次及迟到图片全部释放", async ({ page }) => {
  await openScene(page);
  const unblock = await holdResponse(page, "low/earth-clouds-4k.jpg");
  try {
    await page.evaluate(() => {
      const state = (window as any).textureTest;
      state.initial = state.scene.loadEarthTextures(() => {});
      state.shared = state.scene.loadEarthTextures(() => {});
    });
    await expect.poll(() => page.evaluate(() => (window as any).textureTest.resident().length)).toBe(3);
    await page.evaluate(() => (window as any).textureTest.graphics("high"));
    await expect.poll(() => page.evaluate(() => (window as any).textureTest.scene.earthMaps?.[0].image.width)).toBe(4096);
    await expect(page.locator("canvas")).toHaveAttribute("data-texture-loading", "false");
    const result = await page.evaluate(async () => {
      const { initial, shared, scene, resident } = (window as any).textureTest;
      const maps = await initial;
      return { shared: maps === await shared && maps === scene.earthMaps,
        widths: maps.map((texture: any) => texture.image.width), resident: resident() };
    });
    expect(result.shared).toBe(true);
    expect(result.widths).toEqual([4096, 4096, 4096, 4096]);
    expect(result.resident.filter((name: string) => name.includes("earth-"))).toHaveLength(4);
    unblock();
    await expect.poll(() => page.evaluate(() =>
      (window as any).textureTest.disposed.includes("low/earth-clouds-4k.jpg"))).toBe(true);
    expect(await page.evaluate(() => (window as any).textureTest.resident())).toEqual(result.resident);
  } finally { unblock(); }
});

test("地球首批加载缺图时整组降至 2K，随后换档失败保留上次完整材质", async ({ page }) => {
  await openScene(page, "high");
  await page.route("**/textures/earth-clouds-4k.jpg", route => route.abort());
  const widths = await page.evaluate(async () => {
    const state = (window as any).textureTest;
    const maps = await state.scene.loadEarthTextures(() => {});
    state.graphics("standard");
    return maps.map((texture: any) => texture.image.width);
  });
  expect(widths).toEqual([2048, 2048, 2048, 2048]);
  const canvas = page.locator("canvas");
  await expect(canvas).toHaveAttribute("data-texture-loading", "false");
  await page.evaluate(() => {
    const state = (window as any).textureTest;
    state.old = state.scene.earthMaps;
    state.graphics("high");
  });
  await expect(canvas).toHaveAttribute("data-texture-error", "true");
  const result = await page.evaluate(() => {
    const { scene, old, cache } = (window as any).textureTest;
    return { same: scene.earthMaps === old, retained: old.every((map: any) => cache.resident.has(map)),
      count: cache.resident.size };
  });
  expect(result).toEqual({ same: true, retained: true, count: 5 }); // Four Earth maps and one sky.
});

test("慢速行星贴图交接期间受保护，正常淘汰后优先重载，网络错误仍有退避", async ({ page }) => {
  await openScene(page);
  await page.route("**/textures/low/mann-4k.jpg", route => route.abort());
  const result = await page.evaluate(async () => {
    const { scene, cache } = (window as any).textureTest;
    const file = "miller-8k.jpg";
    const pending = scene.loadSurfaceMap("miller", scene.selectionVersion);
    const entry = cache.surfaceMaps.get(file);
    entry.used = performance.now() - 61_000;
    // Simulate an exhausted budget during the upload without allocating
    // hundreds of MiB. The old planet is still current until the handoff.
    const bytes = cache.bytes.bind(cache);
    cache.bytes = () => 512 * 1024 * 1024;
    const texture = await pending;
    const protectedOnArrival = !!texture && cache.surface(file) === texture;
    const fresh = performance.now() - entry.used < 60_000;
    cache.bytes = bytes;
    scene.pendingSurfaceSelection = undefined;
    cache.trimSurfaceMaps(0, new Set(), "observation", () => {});
    const idle = !cache.surface(file) && !scene.touchSurfaceMap("miller").loading;
    scene.currentModel = { body: { id: "miller" } };
    await scene.touchSurfaceMap("miller").loading;
    const restored = !!cache.surface(file);
    scene.currentModel = { body: { id: "mann" } };
    await scene.touchSurfaceMap("mann").loading;
    const failed = scene.touchSurfaceMap("mann");
    return { protectedOnArrival, fresh, idle, restored, backoff: !failed.loading && !failed.texture };
  });
  expect(result).toEqual({ protectedOnArrival: true, fresh: true, idle: true, restored: true, backoff: true });
});

test("米勒星旧低清图尚未返回时可完成高清选择", async ({ page }) => {
  await openScene(page);
  const unblock = await holdResponse(page, "low/miller-4k.jpg");
  try {
    const started = page.waitForRequest("**/textures/low/miller-4k.jpg");
    await page.evaluate(() => {
      const state = (window as any).textureTest;
      state.pending = state.scene.loadSurfaceMap("miller", state.scene.selectionVersion);
    });
    await started;
    await page.evaluate(() => (window as any).textureTest.graphics("high"));
    await expect.poll(() => page.evaluate(() =>
      (window as any).textureTest.cache.surface("miller-8k.jpg")?.image.width)).toBe(4096);
    expect(await page.evaluate(async () => (await (window as any).textureTest.pending)?.name)).toBe("miller-4k.jpg");
    unblock();
    await expect.poll(() => page.evaluate(() =>
      (window as any).textureTest.disposed.includes("low/miller-4k.jpg"))).toBe(true);
    expect(await page.evaluate(() => (window as any).textureTest.resident().filter(
      (name: string) => name.includes("miller")))).toEqual(["miller-4k.jpg"]);
  } finally { unblock(); }
});

test("迟到的航行高清图不覆盖暗渊星图，返航复用当前贴图并淘汰闲置贴图", async ({ page }) => {
  await openScene(page, "high");
  const releaseMiller = await holdResponse(page, "miller-4k.jpg");
  const releaseMann = await holdResponse(page, "mann-4k.jpg");
  try {
    await page.evaluate(async () => {
      const state = (window as any).textureTest;
      const { scene, cache } = state;
      const { ShipDynamics } = await import("/src/ship-dynamics.ts");
      const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
      await prepareTerrainFields(["miller"]);
      scene.resizeObserver.disconnect();
      scene.setLoadingView(true);
      await scene.loadSpaceTextures();
      const ship = scene.dynamics = new ShipDynamics();
      ship.jump("miller");
      scene.flying = true;
      const model = scene.createFlightModel(ship.environment.body);
      scene.streamFlightMap(model, 128, "miller");
      scene.setDestination("mann");
      state.pending = Promise.all(["miller", "mann"].map(id => cache.surfaceMaps.get(id + "-8k.jpg").loading));
      scene.showStarMap({ group: "black-hole" }, document.createElement("div"), () => {});
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
      await Promise.all(scene.starMap.activeNodes.map((node: any) => node.loading));
      const init = scene.renderer.initTexture.bind(scene.renderer);
      state.uploads = [];
      scene.renderer.initTexture = (texture: any) => {
        if (scene.starMap.active) state.uploads.push(texture.name);
        return init(texture);
      };
    });
    releaseMiller();
    releaseMann();
    const result = await page.evaluate(async () => {
      const { scene, cache, pending, uploads, disposed } = (window as any).textureTest;
      await pending;
      const chartIntact = () => ["miller", "mann"].every(id => {
        const atlas = cache.surface(cache.atlasMap(id).key);
        const map = scene.models.get(id).mapUniforms;
        return atlas?.name === "low/" + id + "-4k.jpg" && map.detailMap.value === atlas && map.mapReady.value === 1;
      });
      const afterArrival = chartIntact();
      const full = cache.surface("miller-8k.jpg");
      cache.surfaceMaps.get("mann-8k.jpg").used = performance.now() - 61_000;
      scene.releaseSurfaceMaps();
      const afterExpiry = chartIntact();
      const retired = !cache.surface("mann-8k.jpg") && disposed.includes("mann-4k.jpg");
      scene.hideStarMap();
      scene.flying = true;
      scene.setDestination("miller");
      const model = scene.flightModelById.get("miller");
      scene.streamFlightMap(model, 128, "miller");
      scene.updateSurfaceMaps(1);
      const upgraded = full?.name === "miller-4k.jpg" && model.mapUniforms.detailMap.value === full
        && model.mapUniforms.mapReady.value === 1;
      return { uploads, afterArrival, afterExpiry, retired, upgraded };
    });
    expect(result).toEqual({ uploads: [], afterArrival: true, afterExpiry: true, retired: true, upgraded: true });
  } finally { releaseMiller(); releaseMann(); }
});

test("超清切换只加载当前画面的行星，星图不会重载旧航行目标", async ({ page }) => {
  await openScene(page, "ultra");
  const result = await page.evaluate(async () => {
    const { scene, cache } = (window as any).textureTest;
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["miller"]);
    scene.resizeObserver.disconnect();
    await scene.loadSpaceTextures();
    scene.currentModel = { body: { id: "edmunds" } };
    const ship = scene.dynamics = new ShipDynamics();
    ship.jump("miller");
    ship.target = "mann";
    scene.flying = true;

    const requested: string[] = [];
    const load = cache.loadImage.bind(cache);
    cache.loadImage = (file: string, signal?: AbortSignal) => {
      if (/miller|mann|edmunds/.test(file)) requested.push(file);
      return load(file, signal);
    };
    const reload = async () => {
      await scene.reloadTextureQuality();
      await Promise.all([...cache.surfaceMaps.values()].map(entry => entry.loading));
      return requested.splice(0);
    };
    // Switch from orbit to the atlas while the new panorama is in flight.
    const switching = reload();
    scene.setLoadingView(true);
    scene.showStarMap({ group: "black-hole", parent: "miller" }, document.createElement("div"), () => {});
    cancelAnimationFrame(scene.frame);
    scene.frame = 0;
    scene.setLoadingView(false);
    const atlas = await switching;
    scene.hideStarMap();
    scene.setLoadingView(true);
    const transition = await reload();
    scene.setLoadingView(false);
    scene.flying = true;
    const orbit = await reload();
    scene.renderPolicy.mode = "surface";
    const ground = await reload();
    scene.leaveFlight();
    const observation = await reload();
    return { atlas, transition, orbit, ground, observation, width: cache.maximumWidth };
  });
  const expected = (id: string) => (result.width <= 2048 ? "low/" : "") + id
    + (result.width >= 8192 ? "-8k.jpg" : "-4k.jpg");
  expect(result.atlas).toEqual(["low/miller-4k.jpg"]);
  expect(result.transition).toEqual([]);
  expect(result.orbit).toEqual([expected("mann")]);
  expect(result.ground).toEqual([expected("miller")]);
  expect(result.observation).toEqual([expected("edmunds")]);
});

test("8K 地球第四张图阻塞时，降档释放前三张，再升档仅提交新批次", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openScene(page, "ultra");
  const unblock = await holdResponse(page, "earth-clouds-8k.jpg");
  const count = () => page.evaluate(() => (window as any).textureTest.resident().filter(
    (file: string) => file.startsWith("earth-") && file.includes("-8k.")).length);
  try {
    const blocked = page.waitForRequest("**/textures/earth-clouds-8k.jpg");
    await page.evaluate(async () => {
      const { scene } = (window as any).textureTest;
      const maps = await scene.loadEarthTextures(() => {});
      scene.currentModel = scene.createEarthModel(maps);
      scene.models.set("earth", scene.currentModel);
      scene.updateEarthDetail(0, performance.now());
    });
    await blocked;
    expect(await count()).toBe(3);
    await page.evaluate(() => (window as any).textureTest.graphics("standard"));
    const canvas = page.locator("canvas");
    await expect(canvas).toHaveAttribute("data-earth-maps", "2k");
    expect(await count()).toBe(0);
    await page.evaluate(() => (window as any).textureTest.graphics("ultra"));
    await expect(canvas).toHaveAttribute("data-earth-maps", "4k");
    await page.evaluate(() => (window as any).textureTest.scene.updateEarthDetail(0, performance.now()));
    await expect.poll(count).toBe(3);
    unblock();
    await expect(canvas).toHaveAttribute("data-earth-maps", "8k");
    expect(await count()).toBe(4);
    expect(await page.evaluate(() => {
      const { scene, cache } = (window as any).textureTest;
      return scene.earthHighMaps.every((texture: any) => cache.resident.has(texture));
    })).toBe(true);
  } finally { unblock(); }
});

test("地球 8K 尚未完成时切换火星观测，立即中止队列且迟到图不会驻留", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openEarthObservation(page);
  const unblock = await holdResponse(page, "earth-clouds-8k.jpg");
  try {
    const blocked = page.waitForRequest("**/textures/earth-clouds-8k.jpg");
    await page.evaluate(() => (window as any).textureTest.scene.updateEarthDetail(0, performance.now()));
    await blocked;
    const result = await page.evaluate(async () => {
      const { scene, observe, resident } = (window as any).textureTest;
      const signal = scene.earthUpgrade.signal;
      const switching = observe("mars");
      const aborted = signal.aborted;
      await switching;
      return { aborted, active: scene.currentModel.body.id,
        high: resident().filter((name: string) => /^earth-.*-8k\./.test(name)) };
    });
    expect(result).toEqual({ aborted: true, active: "mars", high: [] });
    unblock();
    await expect.poll(() => page.evaluate(() =>
      (window as any).textureTest.disposed.includes("earth-clouds-8k.jpg"))).toBe(true);
    await expect(page.locator("canvas")).toHaveAttribute("data-earth-maps", "4k");
  } finally { unblock(); }
});

test("地球 8K 在短暂切换时复用，闲置一分钟后退至底图，返回可再次升级", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openEarthObservation(page);
  const result = await page.evaluate(async () => {
    const { scene, observe, cache } = (window as any).textureTest;
    await scene.loadEarthUpgrade();
    const high = scene.earthHighMaps, base = scene.earthMaps, earth = scene.currentModel;
    const disposed = high.map(() => 0);
    high.forEach((texture: any, i: number) => texture.addEventListener("dispose", () => disposed[i]++));
    const tick = (time: number) => {
      scene.frameLimiter.reset();
      scene.animate(time);
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
    };
    await observe("mars");
    const start = performance.now();
    tick(start + 55_000);
    const retained = high === scene.earthHighMaps;
    await observe("earth");
    tick(start + 61_000);
    const reused = high === scene.earthHighMaps && scene.earthObservationExpires === undefined;
    await observe("mars");
    const deadline = scene.earthObservationExpires;
    await observe("moon");
    const unchanged = deadline === scene.earthObservationExpires;
    tick(performance.now() + 65_000);
    const uniforms = earth.surface.material.uniforms;
    const fallback = !scene.earthHighMaps && high.every((texture: any) => !cache.resident.has(texture))
      && ["dayMap", "nightMap", "terrainMap", "cloudMap"].every((name, i) => uniforms[name].value === base[i])
      && earth.layers.clouds.material.uniforms.cloudMap.value === base[3]
      && [0, 1, 2, 3].every(i => uniforms["detailTile" + i].value === base[0]);
    tick(performance.now() + 69_000);
    await observe("earth");
    scene.updateEarthDetail(0, performance.now());
    return { retained, reused, unchanged, fallback, disposed };
  });
  expect(result).toEqual({ retained: true, reused: true, unchanged: true, fallback: true, disposed: [1, 1, 1, 1] });
  await expect(page.locator("canvas")).toHaveAttribute("data-earth-maps", "8k");
});

test("月球远景不预载 8K，地球着陆保留高清，跨星系和异星地表释放并可恢复", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openEarthFlight(page);
  const canvas = page.locator("canvas");
  const distant = await page.evaluate(() => {
    const { visit, scene } = (window as any).textureTest;
    visit("moon");
    const earth = scene.flightModelById.get("earth");
    return { visible: earth?.group.visible, started: !!scene.earthUpgrade };
  });
  expect(distant).toEqual({ visible: true, started: false });
  await page.evaluate(() => (window as any).textureTest.visit("earth"));
  await expect(canvas).toHaveAttribute("data-earth-maps", "8k");
  const result = await page.evaluate(() => {
    const { visit, highCount, scene } = (window as any).textureTest;
    visit("earth", true);
    const ground = scene.surfaceScene.terrainUniforms;
    const retained = highCount() === 4 && ground.groundHorizonMap.value === scene.earthHighMaps?.[0];
    visit("proxima-b");
    const orbital = scene.flightModelById.get("earth").surface.material.uniforms;
    return { retained, count: highCount(), base: orbital.dayMap.value === scene.earthMaps[0],
      detached: !ground.groundHorizonMap.value && !ground.groundHorizonCloudMap.value };
  });
  expect(result).toEqual({ retained: true, count: 0, base: true, detached: true });
  await expect(canvas).toHaveAttribute("data-earth-maps", "4k");
  await page.evaluate(() => (window as any).textureTest.visit("earth"));
  await expect(canvas).toHaveAttribute("data-earth-maps", "8k");
  await page.evaluate(() => (window as any).textureTest.visit("moon", true));
  expect(await page.evaluate(() => (window as any).textureTest.highCount())).toBe(0);
});

test("异星着陆时释放未完成的 8K 队列，取消不会卡在地表等待队列", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openEarthFlight(page);
  const unblock = await holdResponse(page, "earth-clouds-8k.jpg");
  try {
    const blocked = page.waitForRequest("**/textures/earth-clouds-8k.jpg");
    await page.evaluate(() => (window as any).textureTest.visit("earth"));
    await blocked;
    expect(await page.evaluate(() => (window as any).textureTest.highCount())).toBe(3);
    const cancelled = await page.evaluate(async () => {
      const { visit, scene } = (window as any).textureTest;
      const previous = scene.earthUpgrade;
      visit("moon", true);
      const controller = new AbortController();
      const waiting = scene.waitForSpaceWork("earth-night-8k.jpg", controller.signal);
      const parked = scene.spaceWorkWaiters.size;
      controller.abort();
      const aborted = await waiting.then(() => false, (error: Error) => error.name === "AbortError");
      return { cancelled: previous.signal.aborted, parked, aborted, remaining: scene.spaceWorkWaiters.size };
    });
    expect(cancelled).toEqual({ cancelled: true, parked: 1, aborted: true, remaining: 0 });
    await expect.poll(() => page.evaluate(() => (window as any).textureTest.highCount())).toBe(0);
    await expect(page.locator("canvas")).toHaveAttribute("data-earth-upgrade", "idle");
  } finally { unblock(); }
});

test("从近地观察切到异星星图，取消 8K 队列并释放近景瓦片和已完成的升级", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openScene(page, "ultra");
  const unblock = await holdResponse(page, "earth-clouds-8k.jpg");
  try {
    const blocked = page.waitForRequest("**/textures/earth-clouds-8k.jpg");
    await page.evaluate(async () => {
      const state = (window as any).textureTest;
      const scene = state.scene;
      await scene.loadSpaceTextures();
      scene.resizeObserver.disconnect();
      const maps = await scene.loadEarthTextures(() => {});
      scene.currentModel = scene.createEarthModel(maps);
      scene.models.set("earth", scene.currentModel);
      scene.camera.position.set(0, 0, 2);
      const labels = document.createElement("div");
      state.openAtlas = () => {
        scene.showStarMap({ group: "black-hole", parent: "mann" }, labels, () => {});
        cancelAnimationFrame(scene.frame);
        scene.frame = 0;
      };
      scene.updateEarthDetail(0, performance.now());
    });
    await blocked;
    const resources = () => page.evaluate(() => {
      const { scene, resident } = (window as any).textureTest;
      const live: string[] = resident();
      return {
        high: live.filter(file => file.includes("earth-") && file.includes("-8k.")).length,
        tiles: live.filter(file => file.includes("earth-detail-")).length,
        width: scene.currentModel.surface.material.uniforms.dayMap.value.image.width,
      };
    });
    await expect.poll(resources).toEqual({ high: 3, tiles: 1, width: 4096 });
    await page.evaluate(() => (window as any).textureTest.openAtlas());
    await expect.poll(resources).toEqual({ high: 0, tiles: 0, width: 4096 });
    unblock();
    await expect.poll(() => page.evaluate(() =>
      (window as any).textureTest.disposed.includes("earth-clouds-8k.jpg"))).toBe(true);
    expect(await resources()).toEqual({ high: 0, tiles: 0, width: 4096 });
    await page.evaluate(() => {
      const { scene } = (window as any).textureTest;
      scene.hideStarMap();
      scene.updateEarthDetail(0, performance.now());
    });
    await expect.poll(resources).toEqual({ high: 4, tiles: 1, width: 8192 });
    await page.evaluate(() => (window as any).textureTest.openAtlas());
    expect(await resources()).toEqual({ high: 0, tiles: 0, width: 4096 });
  } finally { unblock(); }
});

test("静止星图和暂停地表回收闲置贴图，不打断当前显示或唤醒航行", async ({ page }) => {
  await openScene(page);
  const result = await page.evaluate(async () => {
    const { scene, cache, disposed } = (window as any).textureTest;
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["mann"]);
    scene.resizeObserver.disconnect();
    await scene.loadSpaceTextures();
    await scene.touchSurfaceMap("miller").loading;
    await scene.touchSurfaceMap("mann").loading;
    const miller = "miller-8k.jpg", mann = "mann-8k.jpg";
    const idleTick = () => {
      for (const entry of cache.surfaceMaps.values()) entry.used = performance.now() - 61_000;
      scene.frameLimiter.reset();
      scene.animate(scene.mapCheck + 4000);
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
    };
    scene.showStarMap({ group: "black-hole", parent: "mann" }, document.createElement("div"), () => {});
    scene.starMap.paused = true;
    cancelAnimationFrame(scene.frame);
    idleTick();
    const atlas = !!cache.surface(mann) && !cache.surface(miller);
    // Finish the neighbouring map request while the chart still protects
    // Mann. The next owner of the selected map is the landing scene.
    await scene.touchSurfaceMap("edmunds").loading;
    const neighbor = !!cache.surface("edmunds-8k.jpg");
    scene.hideStarMap();
    const ship = scene.dynamics = new ShipDynamics();
    ship.jump("mann");
    scene.flying = scene.flightPaused = true;
    scene.stillSeconds = scene.flightMetrics = 1;
    scene.renderPolicy.mode = "surface";
    scene.snapshotSurfaceMaps("mann");
    scene.recordFlightRender();
    scene.animateFlight = () => { throw new Error("缓存清理唤醒了暂停的航行"); };
    idleTick();
    const horizon = scene.surfaceScene.terrainUniforms.groundHorizonMap.value;
    return { atlas, horizon: !!horizon && horizon === cache.surface(mann), retired: neighbor && !cache.surface("edmunds-8k.jpg"),
      released: disposed.filter((file: string) => /miller|edmunds/.test(file)).sort() };
  });
  expect(result).toEqual({ atlas: true, horizon: true, retired: true, released: ["low/edmunds-4k.jpg", "low/miller-4k.jpg"] });
});

test("暂停航行期间 8K 失败退避到期仅唤醒一次，重新完成后恢复静止", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "紧凑设备无 8K 队列");
  await openEarthFlight(page);
  await page.route("**/textures/earth-day-8k.jpg", route => route.abort(), { times: 1 });
  await page.evaluate(() => (window as any).textureTest.visit("earth"));
  const canvas = page.locator("canvas");
  await expect(canvas).toHaveAttribute("data-earth-upgrade", "failed");
  const frames = await page.evaluate(() => {
    const state = (window as any).textureTest;
    const scene = state.scene;
    scene.flightPaused = true;
    scene.stillSeconds = 1;
    scene.flightMetrics = 1;
    scene.recordFlightRender();
    let steps = 0;
    scene.animateFlight = () => { steps++; return scene.dynamics.environment; };
    scene.renderFlightWorld = () => {};
    state.frame = (time: number) => {
      scene.frameLimiter.reset();
      scene.animate(time);
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
      return steps;
    };
    const due = scene.earthUpgradeAt;
    return [state.frame(due - 1), state.frame(due), state.frame(due + 10)];
  });
  expect(frames).toEqual([0, 1, 1]);
  await expect(canvas).toHaveAttribute("data-earth-upgrade", "ready");
  expect(await page.evaluate(() => {
    const { frame, scene } = (window as any).textureTest;
    scene.recordFlightRender();
    return frame(performance.now() + 31_000);
  })).toBe(1);
});

test("超清近观第三颗行星前释放最早一张 8K 贴图，立即返回上一颗无需重载", async ({ page }) => {
  await openScene(page, "ultra");
  const result = await page.evaluate(async () => {
    const { scene, cache, disposed } = (window as any).textureTest;
    scene.resizeObserver.disconnect();
    scene.renderObservation = () => {};
    const key = (id: string) => id + "-8k.jpg";
    const loads: string[] = [];
    let previousFreedBeforeRequest = false;
    const load = cache.loadImage.bind(cache);
    cache.loadImage = (file: string, signal?: AbortSignal) => {
      const match = file.match(/(miller|mann|edmunds)-(?:4|8)k[.]jpg$/);
      if (match) {
        loads.push(match[1]);
        if (match[1] === "edmunds") previousFreedBeforeRequest = !cache.surface(key("miller"));
      }
      return load(file, signal);
    };
    const view = async (id: string) => {
      scene.setLoadingView(true);
      if (!await scene.selectBody(id, () => {})) throw Error(id);
      cancelAnimationFrame(scene.frame);
      scene.frame = 0;
      scene.setLoadingView(false);
      const map = cache.surface(key(id));
      const uniforms = scene.currentModel.mapUniforms;
      if (!map || map !== uniforms.detailMap.value) throw Error("missing " + id);
      if (uniforms.mapReady.value !== 1) throw Error(id + " ready " + uniforms.mapReady.value);
      return map;
    };
    try {
      const a = await view("mann");
      const b = await view("miller");
      const reused = a === await view("mann");
      const c = await view("edmunds");
      const detached = scene.models.get("miller").mapUniforms.detailMap.value !== b;
      const released = disposed.includes("miller-8k.jpg");
      const current = cache.surface(key("edmunds")) === c;
      const back = a === await view("mann");
      const restored = b !== await view("miller");
      return { width: a.image.width, reused, current, back, previousFreedBeforeRequest,
        detached, released, restored, loads };
    } finally {
      scene.dispose();
    }
  });
  const wide = result.width > 4096;
  expect(result).toMatchObject({ reused: true, current: true, back: true,
    previousFreedBeforeRequest: wide, detached: wide, released: wide, restored: wide,
    loads: wide ? ["mann", "miller", "edmunds", "miller"] : ["mann", "miller", "edmunds"] });
});

test("迟到的旧图不会挤掉上一颗近观行星，直接降落按航行预算加载", async ({ page }) => {
  await openScene(page, "ultra");
  const result = await page.evaluate(async () => {
    const { scene, cache } = (window as any).textureTest;
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    scene.resizeObserver.disconnect();
    scene.setLoadingView(true);
    scene.renderObservation = scene.renderFlightWorld = () => {};
    await scene.loadSpaceTextures();
    const load = cache.loadImage.bind(cache);
    const uploads: string[] = [];
    const init = scene.renderer.initTexture.bind(scene.renderer);
    scene.renderer.initTexture = (texture: any) => {
      uploads.push(texture.name);
      return init(texture);
    };
    let release!: () => void;
    const delay = new Promise<void>(resolve => { release = resolve; });
    cache.loadImage = async (file: string, signal?: AbortSignal) => {
      if (file.includes("mann-")) await delay;
      return load(file, signal);
    };
    try {
      const pending = scene.touchSurfaceMap("mann").loading;
      await scene.selectBody("miller", () => {});
      const miller = cache.surface("miller-8k.jpg");
      await scene.selectBody("edmunds", () => {});
      const edmunds = cache.surface("edmunds-8k.jpg");
      uploads.length = 0;
      release();
      await pending;
      const wide = miller.image.width > 4096;
      const late = !!cache.surface("mann-8k.jpg");
      const uploaded = uploads.some(name => name?.includes("mann-"));
      await scene.enterFlight("mann", world, () => {}, { kind: "ship", normal: tidalLandingPoint("mann") });
      return { wide, late, uploaded, landed: scene.dynamics.landingPhase,
        active: !!cache.surface("mann-8k.jpg"),
        kept: cache.surface("miller-8k.jpg") === miller && cache.surface("edmunds-8k.jpg") === edmunds };
    } finally {
      release();
      scene.dispose();
    }
  });
  expect(result).toMatchObject({ landed: "landed", kept: true, active: true,
    late: !result.wide, uploaded: !result.wide });
});

test("星图收到迟到的航行大图后，切回已缓存的近观行星仍保留上一颗", async ({ page }) => {
  await openScene(page, "ultra");
  const result = await page.evaluate(async () => {
    const { scene, cache } = (window as any).textureTest;
    scene.resizeObserver.disconnect();
    scene.setLoadingView(true);
    scene.renderObservation = () => {};
    await scene.loadSpaceTextures();
    const load = cache.loadImage.bind(cache);
    let release!: () => void;
    const delay = new Promise<void>(resolve => { release = resolve; });
    cache.loadImage = async (file: string, signal?: AbortSignal) => {
      if (/mann-(4|8)k\.jpg$/.test(file)) await delay;
      return load(file, signal);
    };
    try {
      const pending = scene.touchSurfaceMap("mann").loading;
      await scene.selectBody("miller", () => {});
      const miller = cache.surface("miller-8k.jpg");
      await scene.selectBody("edmunds", () => {});
      const edmunds = cache.surface("edmunds-8k.jpg");
      scene.showStarMap({ group: "black-hole" }, document.createElement("div"), () => {});
      release();
      await pending;
      const lateInAtlas = !!cache.surface("mann-8k.jpg");
      await scene.selectBody("miller", () => {});
      const lateKept = !!cache.surface("mann-8k.jpg");
      const same = scene.currentModel.mapUniforms.detailMap.value === miller;
      await scene.selectBody("edmunds", () => {});
      return { wide: miller.image.width > 4096, lateInAtlas, lateKept, same,
        back: scene.currentModel.mapUniforms.detailMap.value === edmunds,
        ready: scene.currentModel.mapUniforms.mapReady.value };
    } finally {
      release();
      scene.dispose();
    }
  });
  expect(result).toMatchObject({ lateInAtlas: true, lateKept: !result.wide, same: true, back: true, ready: 1 });
});

test("低空读档等到首图后渐变，暂停时画完最后一步再静止，起飞延续进度", async ({ page }) => {
  await openScene(page);
  const release = await holdResponse(page, "low/edmunds-4k.jpg");
  const releaseIce = await holdResponse(page, "low/mann-4k.jpg");
  try {
    const warm = await page.evaluate(async () => {
      const { world } = await import("/shared/flight-state.mjs");
      const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
      const { ShipDynamics } = await import("/src/ship-dynamics.ts");
      const t = (window as any).textureTest, scene = t.scene;
      scene.resizeObserver.disconnect();
      // Keep neighbouring planets below the distant-globe culling threshold.
      scene.container.style.height = "48px";
      scene.resize();
      await scene.enterFlight("miller", world, () => {}, { kind: "ship", normal: tidalLandingPoint("miller") });
      cancelAnimationFrame(scene.frame);
      scene.setFlightPaused(true);
      scene.setPhotoMode(true);
      t.field = scene.surfaceScene.terrainUniforms;
      t.tick = () => {
        scene.animate(scene.lastTime + 140);
        cancelAnimationFrame(scene.frame);
      };
      t.land = (id: "mann" | "edmunds") => {
        const ship = new ShipDynamics(world);
        if (ship.placeOnSurface(id, tidalLandingPoint(id)) || !scene.restoreFlight(ship.snapshot()))
          throw Error("未能恢复 " + id);
        scene.lastTime = Math.floor(performance.now());
        scene.stillSeconds = 1;
        scene.frameLimiter.reset();
        t.tick();
        return [t.field.groundMapReady.value, scene.flightModelById.has(id)];
      };
      const warm = [t.field.groundMapReady.value, t.field.groundMapBlend.value];
      return { warm, cold: t.land("edmunds") };
    });
    expect(warm).toEqual({ warm: [1, 1], cold: [0, false] });

    release();
    const samples = await page.evaluate(async () => {
      const { scene, field, tick, land } = (window as any).textureTest;
      const entry = scene.touchSurfaceMap("edmunds");
      await entry.loading;
      const result = [];
      for (let i = 0; i < 6; i++) {
        const before = scene.worldRenderCount;
        tick();
        result.push([field.groundHorizonMap.value === entry.texture, field.groundMapReady.value,
          Math.round(field.groundMapBlend.value * 100), scene.worldRenderCount - before]);
      }
      return { result, next: land("mann") };
    });
    expect(samples.result).toEqual([20, 40, 60, 80, 100, 100].map((n, i) => [true, 1, n, i < 5 ? 1 : 0]));
    expect(samples.next).toEqual([0, false]);

    releaseIce();
    const lift = await page.evaluate(async () => {
      const { scene, field, tick } = (window as any).textureTest;
      const { world } = await import("/shared/flight-state.mjs");
      const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
      const entry = scene.touchSurfaceMap("mann");
      await entry.loading;
      tick();
      const before = field.groundMapBlend.value;
      const body = world.bodies.find(b => b.id === "mann")!;
      const up = tidalLandingPoint("mann")!;
      const r = body.radius + body.atmosphereKm * 0.83 / world.unitsKm;
      if (!scene.restoreFlight({ version: 2, worldLayoutVersion: world.layoutVersion, systemId: "black-hole",
        position: body.position.map((c, i) => c + up[i] * r), velocity: [0, 0, 0],
        orientation: [0, 0, 0, 1], target: "mann", camera: "cockpit", assist: true, elapsed: 0 }))
        throw Error("未能恢复交接高度");
      const model = scene.flightModelById.get("mann");
      const handoff = model.mapUniforms.mapReady.value;
      tick();
      return [before, handoff, model.mapUniforms.mapReady.value, field.groundMapBlend.value]
        .map(v => Math.round(v * 100));
    });
    expect(lift).toEqual([20, 20, 40, 40]);
  } finally {
    release();
    releaseIce();
  }
});

test("曾经只显示在远处的星球直接着陆时首帧使用预载贴图", async ({ page }) => {
  await openScene(page);
  const result = await page.evaluate(async () => {
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { scene } = (window as any).textureTest;
    scene.resizeObserver.disconnect();
    scene.setLoadingView(true);
    const land = (id: "miller" | "mann") =>
      scene.enterFlight(id, world, () => {}, { kind: "ship", normal: tidalLandingPoint(id) });
    await land("miller");
    const distant = scene.flightModelById.get("mann");
    if (!distant || distant.mapUniforms.detailMap.value) throw Error("需要尚未加载地表贴图的远星");
    scene.leaveFlight();
    await land("mann");
    const field = scene.surfaceScene.terrainUniforms;
    return { blend: field.groundMapBlend.value, ready: field.groundMapReady.value,
      globe: distant.mapUniforms.mapReady.value, same: field.groundHorizonMap.value === distant.mapUniforms.detailMap.value,
      pending: scene.mapFades.has(distant) };
  });
  expect(result).toEqual({ blend: 1, ready: 1, globe: 1, same: true, pending: false });
});
