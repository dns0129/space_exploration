import { expect, test } from "@playwright/test";

test("从徒步返回星图释放地表和阴影，再次着陆能重建阴影、碰撞网格和接缝", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { writeGraphics, graphicsPreset } = await import("/src/graphics-settings.ts");
    const host = document.createElement("div"), labels = document.createElement("div");
    host.style.cssText = "width:256px;height:160px;position:fixed;left:0;top:0";
    document.body.append(host, labels);
    writeGraphics(graphicsPreset("standard"));
    const scene: any = new SolarScene(host, () => {}, (e: string) => { throw Error(e); });
    scene.setLoadingView(true); // Advance only the explicit draws at the same landing pose.
    const surface = scene.surfaceScene, shadow = surface.light.shadow;
    const visit = async () => {
      const landed = await scene.enterFlight("miller", world, () => {},
        { kind: "ship", normal: tidalLandingPoint("miller") });
      const target = shadow.map;
      const pixels = new Uint8Array(target.width * target.height * 4);
      scene.renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
      // PCF clears the map to white. A blank target alone must not pass.
      const parked = !shadow.autoUpdate && pixels.includes(255) && pixels.some(value => value !== 255);
      const exitError = await scene.walkFlight();
      scene.renderFlightWorld(scene.dynamics.environment);
      const patch = surface.collisionGround, join = surface.terrainJoin, globe = surface.horizon.geometry;
      const list = scene.renderer.renderLists.get(scene.surfaceWorldScene, 0);
      const entries = [...list.opaque, ...list.transmissive, ...list.transparent];
      // init() empties the visible arrays. finish() also clears the pooled entries.
      const listCleared = () => !list.opaque.length && !list.transmissive.length && !list.transparent.length &&
        entries.every(item => !item.object && !item.geometry && !item.material);
      const disposed = { shadow: 0, collision: 0, join: 0, material: 0 };
      target.addEventListener("dispose", () => ++disposed.shadow);
      patch.geometry.addEventListener("dispose", () => ++disposed.collision);
      join.geometry.addEventListener("dispose", () => ++disposed.join);
      patch.material.addEventListener("dispose", () => ++disposed.material);
      return { patch, join, globe, target, disposed, listCleared, checks: {
        landed, parked, exitError, walking: scene.walking,
        drawn: entries.some(item => item.object === patch) && entries.some(item => item.object === join),
        dynamic: shadow.autoUpdate && shadow.map === target,
        collision: surface.collisionPatch === scene.walker.terrainPatch &&
          patch.geometry.attributes.position.array === scene.walker.terrainPatch.renderPositions,
        stitched: patch.parent === surface.group && join.parent === surface.group &&
          patch.material === join.material && patch.geometry.index.count > 0 &&
          join.geometry.index.count > 0 && globe.drawRange.start > 0,
      } };
    };
    try {
      const first = await visit();
      scene.showStarMap({ group: "black-hole", parent: "miller" }, labels, () => {});
      await Promise.all(scene.mapView.activeNodes.map((node: any) => node.loading));
      scene.mapView.update(0.25, true);
      const idle = {
        mode: scene.renderer.domElement.dataset.renderMode, walking: scene.walking,
        listCleared: first.listCleared(),
        shadow: shadow.map === null && shadow.mapPass === null,
        detached: !first.patch.parent && !first.join.parent && !surface.collisionGround &&
          !surface.terrainJoin && !surface.collisionPatch && !scene.walker.terrainPatch,
        globe: first.globe.drawRange.start === 0 && first.globe.drawRange.count === Infinity,
        disposed: { ...first.disposed },
      };
      surface.releaseIdleSurface(); // Repeated cleanup must not dispose anything twice.
      const second = await visit();
      const rebuilt = second.target !== first.target && second.patch.geometry !== first.patch.geometry &&
        second.join.geometry !== first.join.geometry && second.globe === first.globe;
      scene.leaveFlight();
      return { idle, rebuilt, secondCleared: second.listCleared(), visits: [first.checks, second.checks],
        disposed: [first.disposed, second.disposed], glError: scene.renderer.getContext().getError() };
    } finally {
      scene.dispose();
      host.remove();
      labels.remove();
    }
  });
  const once = { shadow: 1, collision: 1, join: 1, material: 1 };
  expect(result.idle).toEqual({ mode: "star-map", walking: false, shadow: true,
    detached: true, listCleared: true, globe: true, disposed: once });
  for (const visit of result.visits) {
    expect(visit).toEqual({ landed: true, parked: true, exitError: null, walking: true,
      drawn: true, dynamic: true, collision: true, stitched: true });
  }
  expect(result.rebuilt).toBe(true);
  expect(result.secondCleared).toBe(true);
  expect(result.disposed).toEqual([once, once]);
  expect(result.glError).toBe(0);
  expect(errors).toEqual([]);
});
