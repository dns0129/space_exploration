import { expect, test } from "@playwright/test";

// Exercise the real HUD, storage and terrain validation with a private API.
// Each POST stays pending until the test explicitly supplies its response.
test.beforeEach(async ({ page }) => {
  await page.route("**/__checkpoint-race", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><main class="main"></main>',
  }));
  await page.goto("/__checkpoint-race");
  await page.evaluate(async () => {
    const { FlightInterface } = await import("/src/flight-ui.ts");
    const { FlightStore } = await import("/src/flight-store.ts");
    const { world, validateFlightState } = await import("/shared/flight-state.mjs");
    const { LANDING_CLEARANCE_KM, TERRAIN_VERSION, terrainHeightKm } = await import("/shared/surface.mjs");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["miller", "mann", "edmunds"]);
    const checkpoint = (id: string, elapsed: number) => {
      const body = world.bodies.find((b: any) => b.id === id);
      const [x, y, z] = body.position;
      const height = terrainHeightKm(id, [0, 0, -1]) + LANDING_CLEARANCE_KM;
      const state = validateFlightState({
        version: 2, worldLayoutVersion: world.layoutVersion, terrainVersion: TERRAIN_VERSION,
        position: [x, y, z - body.radius - height / world.unitsKm], velocity: [0, 0, 0],
        orientation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], target: id, landedBody: id,
        camera: "chase", assist: true, systemId: body.systemId, elapsed,
      });
      if (!state) throw Error("invalid checkpoint");
      return state;
    };
    const key = "voyager-flight-v1", flag = "voyager-flight-pending-sync";
    const requests: [number, boolean][] = [], queue: ((ok: boolean) => void)[] = [];
    let server = checkpoint("miller", 11), current = server;
    const nativeFetch = window.fetch;
    window.fetch = async (path, init) => {
      if (path === "/api/world") return Response.json(world);
      if (path !== "/api/flight/save") return nativeFetch(path, init);
      if (init?.method !== "POST") return Response.json({ state: server });
      const next = JSON.parse(String(init.body));
      requests.push([next.elapsed, !!init.keepalive]);
      if (!await new Promise<boolean>(resolve => queue.push(resolve))) return new Response(null, { status: 503 });
      server = next;
      return Response.json({ ok: true });
    };
    const messages: string[] = [];
    const hud = new FlightInterface((text: string) => messages.push(text), () => {});
    let prepare = async () => {};
    const scene = {
      async enterFlight() { return true; }, leaveFlight() {}, setFlightHandler() {},
      setFlightTargetHandler() {}, setFlightPaused() {}, setQuality() {},
      flightState: () => current, prepareFlightRestore: () => prepare(),
      restoreFlight(next: typeof current) { current = next; return true; },
    };
    const save = document.querySelector<HTMLButtonElement>("#flight-save")!;
    const resume = document.querySelector<HTMLButtonElement>("#flight-resume")!;
    const drain = () => new Promise<void>(resolve => setTimeout(resolve, 0));
    (window as any).game = {
      hud, requests, messages, save, resume, drain, FlightStore,
      get current() { return current; }, get server() { return server; },
      controls: () => [save.disabled, resume.disabled],
      local: () => [key, flag].map(k => JSON.parse(localStorage.getItem(k) ?? "null")?.elapsed ?? null),
      advance(elapsed: number) { current = { ...current, elapsed }; },
      async launch(id: string, elapsed: number) {
        current = checkpoint(id, elapsed);
        await hud.launch(scene, id, () => {}, { kind: "ship", normal: [0, 0, -1] });
      },
      async respond(ok: boolean) {
        const next = queue.shift();
        if (!next) throw Error("missing POST");
        next(ok);
        await drain();
      },
      delayRestore() {
        let fail!: () => void;
        prepare = () => new Promise<void>((_, reject) => { fail = () => reject(Error("physics")); });
        return () => { prepare = async () => {}; fail(); };
      },
    };
  });
});

test("另一个窗口更新本机进度后停止旧页面的自动保存，重进航行可重新读取", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    await g.launch("mann", 40);
    g.save.click();
    await g.drain();
    await g.respond(true);
    localStorage.setItem("voyager-flight-v1", JSON.stringify({ ...g.current, elapsed: 67 }));
    g.advance(68);
    await g.hud.save(true);
    const blocked = [g.controls(), g.hud.autoSaveAllowed, g.local()];
    const note = document.querySelector<HTMLElement>("#flight-save-note")!;
    const message = note.hidden ? "" : note.textContent;
    g.hud.stop(true);
    await g.drain();
    await g.launch("miller", 0);
    await g.drain();
    return { blocked, message, requests: g.requests, resumed: g.controls(), local: g.local() };
  });
  expect(result).toEqual({
    blocked: [[true, true], false, [67, null]], message: expect.stringContaining("其他页面已更新存档"),
    requests: [[40, false]], resumed: [false, false], local: [67, null],
  });
});

test("保存期间不能恢复旧档，恢复准备失败后可重试", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    await g.launch("mann", 40);
    g.save.click();
    const saving = g.controls();
    g.resume.click();
    await g.drain();
    const active = g.current.target;
    await g.respond(true);
    g.advance(43);
    const fail = g.delayRestore();
    g.resume.click();
    const restoring = g.controls();
    g.save.click();
    await g.hud.save(true);
    fail();
    await g.drain();
    const retry = g.controls(), before = g.current.elapsed;
    g.resume.click();
    await g.drain();
    return { saving, restoring, retry, active, before, after: g.current.elapsed, posts: g.requests };
  });
  expect(result).toEqual({ saving: [true, true], restoring: [true, true], retry: [false, false],
    active: "mann", before: 43, after: 40, posts: [[40, false]] });
});

test("切回星图立即保留进度，旧回包不会解锁新航行的保存操作", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    await g.launch("mann", 40);
    g.save.click();
    await g.drain();
    g.advance(41);
    g.hud.stop();
    const exiting = g.local();
    await g.launch("edmunds", 50);
    const restored = g.hud.saved?.elapsed;
    g.save.click();
    await g.respond(false);
    const controls = g.controls(), connected = g.hud.store.online;
    await g.respond(true);
    const newer = g.local();
    await g.respond(true);
    return { exiting, restored, controls, connected, newer, posts: g.requests, final: g.local(),
      ready: g.controls(), server: g.server.target };
  });
  expect(result).toEqual({ exiting: [41, 41], restored: 41, controls: [true, true], connected: true,
    newer: [50, 50], posts: [[40, false], [41, false], [50, false]], final: [50, null],
    ready: [false, false], server: "edmunds" });
});

test("自动保存未返回时关页，较新快照同步写入并受验证保护", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    await g.launch("mann", 18);
    g.resume.click();
    await g.drain();
    g.advance(35);
    void g.hud.save(true);
    await g.drain();
    g.advance(38);
    g.hud.stop(true);
    const exiting = g.local();
    const reopened = new g.FlightStore();
    await reopened.connect();
    const checkpoint = await reopened.read();
    await g.respond(true);
    const afterOld = g.local();
    await g.respond(false);
    const rejected = await reopened.save({ ...checkpoint, elapsed: -1 }, true).then(() => false, () => true);
    return { exiting, read: checkpoint.elapsed, afterOld, rejected, posts: g.requests, final: g.local() };
  });
  expect(result).toEqual({ exiting: [38, 38], read: 38, afterOld: [38, 38], rejected: true,
    posts: [[35, false], [38, true]], final: [38, 38] });
});

test("本机空间不足时，较晚退出保存成功或失败均可恢复最后一次成功的进度", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    const write = Storage.prototype.setItem;
    const outcomes = [];
    for (const [exitElapsed, exitOk] of [[56, false], [56, true], [54, false]] as const) {
      const store = new g.FlightStore();
      await store.save({ ...g.current, elapsed: 54 });
      await store.connect();
      Storage.prototype.setItem = function (k, v) {
        if (k === "voyager-flight-pending-sync") throw new DOMException("quota", "QuotaExceededError");
        write.call(this, k, v);
      };
      try {
        const saving = store.save({ ...g.current, elapsed: 55 });
        await g.drain();
        // Reusing the existing 54s checkpoint fits even when 56s does not.
        const exiting = store.save({ ...g.current, elapsed: exitElapsed }, true).catch(() => "failed");
        await g.respond(true);
        await g.respond(exitOk);
        const reopened = new g.FlightStore();
        await reopened.connect();
        outcomes.push([await saving, await exiting, g.local(), (await reopened.read()).elapsed]);
      } finally {
        Storage.prototype.setItem = write;
      }
    }
    return outcomes;
  });
  expect(result).toEqual([
    ["server", "failed", [55, null], 55],
    ["server", "server", [56, null], 56],
    ["server", "local", [54, 54], 54],
  ]);
});
