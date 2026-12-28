import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { terrainHeightKm, LANDING_CLEARANCE_KM, TERRAIN_VERSION } from "../shared/surface.mjs";

test("重新连接保留尚未同步的较新本机检查点，同步确认后继续使用服务器", async ({ page }) => {
  const checkpoint = await seedCheckpoint(page);
  const local = { ...checkpoint, elapsed: 57 };
  const result = await page.evaluate(async ({ checkpoint, local }) => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    store.online = false;
    const destination = await store.save(local);
    await store.connect();
    const restored = await store.read();
    const pending = localStorage.getItem("voyager-flight-pending-sync");
    const synced = await store.save({ ...local, elapsed: 58 });
    // After an acknowledged sync, an authoritative subsequent server save wins.
    await fetch("/api/flight/save", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...checkpoint, elapsed: 59 }) });
    return { destination, restored, pending: pending && JSON.parse(pending), synced, final: await store.read() };
  }, { checkpoint, local });
  expect(result.destination).toBe("local");
  expect(result.restored).toEqual(local);
  expect(result.pending).toEqual(local);
  expect(result.synced).toBe("server");
  expect(result.final).toEqual({ ...checkpoint, elapsed: 59 });
});

test("刷新后确认已到达本机服务的退出存档，再次读取能看到后续进度", async ({ page }) => {
  const saved = await seedCheckpoint(page, "mann");
  const result = await page.evaluate(async saved => {
    const { FlightStore } = await import("/src/flight-store.ts");
    // The previous page closed before the server's acknowledgement arrived.
    const serialized = JSON.stringify(saved);
    localStorage.setItem("voyager-flight-v1", serialized);
    localStorage.setItem("voyager-flight-pending-sync", serialized);
    const store = new FlightStore();
    await store.connect();
    const restored = await store.read();
    const pending = localStorage.getItem("voyager-flight-pending-sync");
    await fetch("/api/flight/save", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...saved, elapsed: 74 }) });
    return { restored, pending, latest: await store.read() };
  }, saved);
  expect(result).toEqual({ restored: saved, pending: null, latest: { ...saved, elapsed: 74 } });
});

test("待同步存档缺失地形或内容无效时暂停读档，恢复后仍优先读取本机进度", async ({ page }) => {
  const newer = { ...await seedCheckpoint(page, "mann"), elapsed: 75 };
  const result = await page.evaluate(async newer => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.connect();
    const send = window.fetch;
    let failTerrain = true, reads = 0;
    window.fetch = async (url, init) => {
      if (url === "/api/flight/save") reads++;
      if (failTerrain && String(url).includes("/terrain/")) {
        failTerrain = false;
        return new Response(null, { status: 503 });
      }
      return send(url, init);
    };
    const key = "voyager-flight-v1", flag = "voyager-flight-pending-sync";
    const raw = JSON.stringify(newer);
    try {
      const failures = [];
      for (const candidate of ["{", JSON.stringify({ elapsed: -1 }), raw]) {
        localStorage.setItem(key, candidate);
        localStorage.setItem(flag, candidate);
        const rejected = await store.read().then(() => false, () => true);
        failures.push(rejected && localStorage.getItem(key) === candidate && localStorage.getItem(flag) === candidate);
      }
      const readsBeforeRetry = reads;
      const restored = await store.read();
      return { failures, readsBeforeRetry, restored, pending: localStorage.getItem(flag) === raw };
    } finally {
      window.fetch = send;
    }
  }, newer);
  expect(result).toEqual({ failures: [true, true, true], readsBeforeRetry: 0, restored: newer, pending: true });
});

test("存储空间不足时两个键各自写入失败都不损坏旧档，相同待同步内容无需重写", async ({ page }) => {
  const saved = await seedCheckpoint(page, "miller");
  const result = await page.evaluate(async saved => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const key = "voyager-flight-v1", flag = "voyager-flight-pending-sync";
    const raw = JSON.stringify(saved), write = Storage.prototype.setItem;
    const outcomes = [];
    let blocked = "", attempts = 0;
    Storage.prototype.setItem = function (k, v) {
      attempts++;
      if (k === blocked) throw new DOMException("quota", "QuotaExceededError");
      write.call(this, k, v);
    };
    try {
      for (const pending of [false, true]) {
        for (const denied of [flag, key]) {
          write.call(localStorage, key, raw);
          if (pending) write.call(localStorage, flag, raw);
          else localStorage.removeItem(flag);
          blocked = denied;
          const rejected = await new FlightStore().save({ ...saved, elapsed: 76 }).then(() => false, () => true);
          outcomes.push(rejected && localStorage.getItem(key) === raw && localStorage.getItem(flag) === (pending ? raw : null));
        }
      }
      attempts = 0;
      const identical = await new FlightStore().save(saved, true);
      return { outcomes, identical, attempts };
    } finally {
      Storage.prototype.setItem = write;
    }
  }, saved);
  expect(result).toEqual({ outcomes: [true, true, true, true], identical: "local", attempts: 0 });
});

test("本机写入失败但服务器确认保存后，重新连接不会再读到过时的待同步副本", async ({ page }) => {
  const saved = await seedCheckpoint(page, "edmunds");
  const result = await page.evaluate(async saved => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.save({ ...saved, elapsed: 77 });
    await store.connect();
    const flag = "voyager-flight-pending-sync", write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === flag) throw new DOMException("quota", "QuotaExceededError");
      write.call(this, k, v);
    };
    try {
      const destination = await store.save({ ...saved, elapsed: 78 });
      const reopened = new FlightStore();
      await reopened.connect();
      return { destination, pending: localStorage.getItem(flag), restored: await reopened.read(),
        local: JSON.parse(localStorage.getItem("voyager-flight-v1")!) };
    } finally {
      Storage.prototype.setItem = write;
    }
  }, saved);
  const latest = { ...saved, elapsed: 78 };
  expect(result).toEqual({ destination: "server", pending: null, restored: latest, local: latest });
});

async function seedCheckpoint(page: Page, id = "earth") {
  const world = await (await page.request.get("/api/world")).json();
  const body = world.bodies.find((candidate: any) => candidate.id === id);
  const height = terrainHeightKm(body.id, [0, 0, -1]) + LANDING_CLEARANCE_KM;
  const checkpoint = {
    version: 2, worldLayoutVersion: world.layoutVersion, terrainVersion: TERRAIN_VERSION,
    position: [body.position[0], body.position[1], body.position[2] - body.radius - height / world.unitsKm],
    velocity: [0, 0, 0], orientation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    target: body.id, camera: "chase", assist: true, elapsed: 42,
    systemId: body.systemId ?? "solar", landedBody: body.id,
  };
  await page.request.get("/api/flight/save");
  expect((await page.request.post("/api/flight/save", { data: checkpoint })).ok()).toBe(true);
  const saved = (await (await page.request.get("/api/flight/save")).json()).state;
  // Load only the browser module, so the intentional event-loop stalls below
  // exercise network deadlines without the renderer adding variable GPU load.
  await page.goto("/api/world");
  return saved;
}

test("跨页保存时旧的离页请求晚到也不能回滚曼恩星进度", async ({ page, context }) => {
  const state = await seedCheckpoint(page, "mann");
  const old = await page.evaluateHandle(async () => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.connect();
    await store.read();
    return store;
  });
  // Simulate a keepalive that leaves the document but has not reached
  // the service yet. Replay its real body and writer after page two saves.
  const late = await old.evaluate(async (store, state) => {
    const send = window.fetch;
    let captured: { writer: string | null, body: string, keepalive: boolean } | undefined;
    window.fetch = async (url, init) => {
      if (url !== "/api/flight/save" || init?.method !== "POST") return send(url, init);
      captured = { writer: new Headers(init.headers).get("X-Voyager-Writer"),
        body: String(init.body), keepalive: !!init.keepalive };
      return new Response(null, { status: 503 });
    };
    try {
      await store.save({ ...state, elapsed: 53 }, true);
      return captured!;
    } finally { window.fetch = send; }
  }, state);
  expect(late.keepalive).toBe(true);
  expect(late.writer).toBeTruthy();
  const next = await context.newPage();
  await next.goto("/api/world");
  const committed = await next.evaluate(async () => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.connect();
    const checkpoint = await store.read();
    // An earlier flight time may be an intentional restore. It must win.
    return [checkpoint.elapsed, await store.save({ ...checkpoint, elapsed: 39 })];
  });
  expect(committed).toEqual([53, "server"]);
  const replay = await page.request.post("/api/flight/save", {
    headers: { "content-type": "application/json", "X-Voyager-Writer": late.writer! }, data: late.body,
  });
  expect(replay.status()).toBe(409);
  expect(replay.headers()["x-voyager-conflict"]).toBe("writer");
  await expect(old.evaluate((store, state) => store.save({ ...state, elapsed: 90 }, true), state))
    .rejects.toThrow("其他页面已更新存档");
  expect(await next.evaluate(() => [
    JSON.parse(localStorage.getItem("voyager-flight-v1")!).elapsed,
    localStorage.getItem("voyager-flight-pending-sync"),
  ])).toEqual([39, null]);
  expect((await (await page.request.get("/api/flight/save")).json()).state.elapsed).toBe(39);
});

test("服务端拒绝旧页面时撤回暂存，服务重启后保留最新本机进度", async ({ page }) => {
  const state = await seedCheckpoint(page, "miller");
  const result = await page.evaluate(async state => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.connect();
    await store.read();
    await store.save(state);
    const key = "voyager-flight-v1", flag = "voyager-flight-pending-sync";
    const native = window.fetch;
    let cause = "writer";
    window.fetch = async () => new Response(null, { status: 409, headers: { "X-Voyager-Conflict": cause } });
    try {
      const error = await store.save({ ...state, elapsed: 90 }).catch(error => error.message);
      const rolledBack = [JSON.parse(localStorage.getItem(key)!).elapsed, localStorage.getItem(flag)];
      cause = "restarted";
      const next = await store.save({ ...state, elapsed: 92 });
      return { error, rolledBack, next, final: JSON.parse(localStorage.getItem(key)!).elapsed,
        pending: localStorage.getItem(flag) === localStorage.getItem(key) };
    } finally { window.fetch = native; }
  }, state);
  expect(result).toEqual({ error: expect.stringContaining("其他页面"), rolledBack: [42, null],
    next: "local", final: 92, pending: true });
});

test("断开外网仍可从本机运行的游戏服务器读写曼恩星存档", async ({ page }) => {
  const checkpoint = await seedCheckpoint(page, "mann");
  const result = await page.evaluate(async () => {
    // Losing Wi-Fi need not take the local server down. Only change the
    // browser's connectivity hint so the real loopback requests can complete.
    Object.defineProperty(navigator, "onLine", { get: () => false });
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    await store.connect();
    if (!store.localServer) throw new Error("未识别本机服务器");
    const saved = await store.read();
    if (!saved) throw new Error("未能读取本机服务器存档");
    const source = await store.save({ ...saved, elapsed: 64 });
    return { saved, source, connected: store.online };
  });
  expect(result).toEqual({ saved: checkpoint, source: "server", connected: true });
  const latest = await (await page.request.get("/api/flight/save")).json();
  expect(latest.state).toEqual({ ...checkpoint, elapsed: 64 });
});

test("断网时单文件只连接随包启动的本机服务，静态副本不请求 API", async ({ page }) => {
  const checkpoint = await seedCheckpoint(page, "miller");
  await page.route("**/__embedded/*", route => route.fulfill({
    contentType: "text/html",
    headers: route.request().url().endsWith("/server") ? { "Server-Timing": "voyager" } : {},
    body: '<!doctype html><script type="application/json" id="canonical-height-data">{}</script>',
  }));
  const requests: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) requests.push(path);
  });
  for (const mode of ["static", "server"]) {
    await page.goto("/__embedded/" + mode);
    const result = await page.evaluate(async () => {
      Object.defineProperty(navigator, "onLine", { get: () => false });
      const { FlightStore } = await import("/src/flight-store.ts");
      const store = new FlightStore();
      await store.connect();
      return store.online ? store.read() : null;
    });
    expect(result).toEqual(mode === "server" ? checkpoint : null);
    expect(requests).toEqual(mode === "server" ? ["/api/world", "/api/flight/save"] : []);
  }
});

for (const delay of [3000, 6000]) {
  test(`主线程忙碌 ${delay / 1000} 秒仍读取已经到达的有效存档`, async ({ page }) => {
    const expected = await seedCheckpoint(page);
    const result = await page.evaluate(async delay => {
      const { FlightStore } = await import("/src/flight-store.ts");
      const store = new FlightStore();
      await store.connect();
      const reading = store.read();
      const end = performance.now() + delay;
      while (performance.now() < end) { /* Simulate synchronous terrain creation. */ }
      return { state: await reading, online: store.online };
    }, delay);
    expect(result.state).toEqual(expected);
    expect(result.online).toBe(true);
  });
}

test("主线程忙碌不会把已连接的服务或成功写入误判为离线", async ({ page }) => {
  const checkpoint = await seedCheckpoint(page);
  const result = await page.evaluate(async checkpoint => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    const block = () => {
      const end = performance.now() + 6000;
      while (performance.now() < end) { /* Exceed both connection and save deadlines. */ }
    };
    const connecting = store.connect();
    block();
    await connecting;
    const connected = store.online;
    const saving = store.save({ ...checkpoint, elapsed: 43 });
    block();
    return { connected, destination: await saving, online: store.online };
  }, checkpoint);
  expect(result).toEqual({ connected: true, destination: "server", online: true });
  expect((await (await page.request.get("/api/flight/save")).json()).state.elapsed).toBe(43);
});

test("长任务后给已到达的 JSON 响应留出交付时间，停滞的正文仍有截止时间", async ({ page }) => {
  const epoch = Date.UTC(2026, 0, 1);
  await page.clock.install({ time: epoch });
  await page.goto("/api/world");
  await page.clock.pauseAt(epoch + 60_000);
  await page.evaluate(async () => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const data = new TextEncoder().encode(JSON.stringify(world));
    let body: ReadableStreamDefaultController<Uint8Array>;
    window.fetch = async (_url, init) => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        body = controller;
        init!.signal!.addEventListener("abort", () => controller.error(new Error("timeout")));
      },
    }));
    (window as any).checkConnect = (deliver: boolean) => {
      const store = new FlightStore();
      const start = performance.now();
      (window as any).outcome = null;
      void store.connect().then(() => {
        (window as any).outcome = { online: store.online, ms: performance.now() - start };
      });
      if (deliver) setTimeout(() => { body.enqueue(data); body.close(); }, 6030);
    };
  });
  const start = (deliver: boolean) => page.evaluate(deliver => (window as any).checkConnect(deliver), deliver);
  const outcome = () => page.evaluate(() => (window as any).outcome);
  await start(true);
  // Fast forward without dispatching any timers while the main thread is busy.
  await page.clock.fastForward(6000);
  await page.clock.runFor(40);
  expect(await outcome()).toEqual({ online: true, ms: 6030 });
  await start(false);
  await page.clock.fastForward(6000);
  await page.clock.runFor(260);
  expect(await outcome()).toEqual({ online: false, ms: 6250 });
  await start(false);
  await page.clock.runFor(2510);
  const ordinary = await outcome();
  expect(ordinary.online).toBe(false);
  expect(ordinary.ms).toBeGreaterThanOrEqual(2500);
  expect(ordinary.ms).toBeLessThanOrEqual(2510);
});

test("网络没有响应时仍按原期限返回有效本机存档并保留后续本机保存", async ({ page }) => {
  const checkpoint = await seedCheckpoint(page);
  await page.route("**/api/flight/save", () => { /* Deliberately leave the request unanswered. */ });
  const result = await page.evaluate(async checkpoint => {
    const { FlightStore } = await import("/src/flight-store.ts");
    localStorage.setItem("voyager-flight-v1", JSON.stringify({ ...checkpoint, elapsed: 17 }));
    const store = new FlightStore();
    await store.connect();
    const started = performance.now();
    const restored = await store.read();
    const readMs = performance.now() - started, offlineAfterRead = !store.online;
    // Exercise a later online write attempt against the same unavailable API.
    store.online = true;
    const savingStarted = performance.now();
    const destination = await store.save({ ...checkpoint, elapsed: 18 });
    const saveMs = performance.now() - savingStarted;
    return { restored, readMs, saveMs, offlineAfterRead, destination,
      final: await store.read(), online: store.online };
  }, checkpoint);
  expect(result.restored).toEqual({ ...checkpoint, elapsed: 17 });
  expect(result.final).toEqual({ ...checkpoint, elapsed: 18 });
  expect(result.offlineAfterRead).toBe(true);
  expect(result.destination).toBe("local");
  expect(result.online).toBe(false);
  expect(result.readMs).toBeGreaterThanOrEqual(2400);
  expect(result.readMs).toBeLessThan(5000);
  expect(result.saveMs).toBeGreaterThanOrEqual(3900);
  expect(result.saveMs).toBeLessThan(6500);
});

test("未恢复的检查点能跨过自动保存周期和退出，主动恢复后重新自动保存", async ({ page }) => {
  test.setTimeout(180000);
  const saved = await seedCheckpoint(page);
  await page.setViewportSize({ width: 840, height: 620 });
  // Two real scene loads plus a full autosave interval. Keep the time budget
  // for those events independent of the device's screen density.
  await page.addInitScript(() => localStorage.setItem("voyager-graphics-v2", JSON.stringify({
    baseQuality: "standard", preset: "standard", renderScale: 0.5,
  })));
  await page.evaluate(s => localStorage.setItem("voyager-flight-v1", JSON.stringify(s)), saved);
  await page.goto("/?mode=flight#planet=mars");
  await expect(page.locator("#flight-resume")).toBeEnabled();
  let writes = 0;
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/api/flight/save")) writes++;
  });
  await expect.poll(() => page.locator("#flight-time").textContent(), { timeout: 85000 }).toMatch(/00:(2[1-9]|[3-5]\d)/);
  await page.locator("#mode-observe").click();
  await expect(page.locator("#star-map")).toBeVisible();
  expect(writes).toBe(0);
  const read = async () => (await (await page.request.get("/api/flight/save")).json()).state;
  expect(await read()).toEqual(saved);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")!))).toEqual(saved);
  await page.getByRole("button", { name: "自由航行", exact: true }).click();
  await page.locator("#flight-resume").click();
  await expect(page.locator("#flight-target")).toHaveText("地球");
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-landed", "true");
  // The target label can update before the first post-restore physics tick.
  await expect.poll(async () => {
    const time = await page.locator("#flight-time").textContent();
    const [minutes, seconds] = time!.split(":").map(Number);
    return minutes * 60 + seconds;
  }).toBeGreaterThan(saved.elapsed);
  await page.locator("#mode-observe").click();
  const local = () => page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")!));
  await expect.poll(async () => (await local()).elapsed).toBeGreaterThan(saved.elapsed);
  const updated = await local();
  expect(updated.target).toBe(saved.target);
  await expect.poll(read).toEqual(updated);
});

test("退出时跳过已确认的相同存档，变动的进度仍以保活请求写入本机服务", async ({ page }) => {
  const saved = await seedCheckpoint(page, "edmunds");
  const result = await page.evaluate(async saved => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const store = new FlightStore();
    const writes: [number, boolean][] = [];
    const send = window.fetch;
    window.fetch = (url, init) => {
      if (init?.method === "POST")
        writes.push([JSON.parse(String(init.body)).elapsed, Boolean(init.keepalive)]);
      return send(url, init);
    };
    try {
      await store.connect();
      await store.save(saved);
      await store.save(saved, true);
      const pending = localStorage.getItem("voyager-flight-pending-sync");
      await store.save({ ...saved, elapsed: 73 }, true);
      return { writes, pending, current: await store.read() };
    } finally {
      window.fetch = send;
    }
  }, saved);
  expect(result).toEqual({ writes: [[saved.elapsed, false], [73, true]], pending: null, current: { ...saved, elapsed: 73 } });
  const latest = await (await page.request.get("/api/flight/save")).json();
  expect(latest.state).toEqual(result.current);
});

test("已连接后断网且没有本机副本时，重复读取均保留服务端存档", async ({ page, context }) => {
  await page.goto("/api/world");
  const store = await page.evaluateHandle(async () => {
    const { FlightStore } = await import("/src/flight-store.ts");
    const storage = new FlightStore();
    await storage.connect();
    return storage;
  });
  expect(await store.evaluate(s => s.online)).toBe(true);
  await context.setOffline(true);
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(store.evaluate(s => s.read())).rejects.toThrow("无法读取服务端存档");
  }
});
