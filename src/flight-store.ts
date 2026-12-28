import { world, validateFlightState } from "../shared/flight-state.mjs";
import type { WorldConfig, FlightState } from "../shared/flight-state.mjs";
import { prepareTerrainFields } from "../shared/terrain-fields.mjs";

async function prepareSavedTerrain(value: unknown) {
  if (!value || typeof value !== "object") return;
  const state = value as Partial<FlightState>;
  const ids = [state.landedBody, state.walking?.bodyId, state.referenceFrame?.kind === 'body-fixed' ? state.referenceFrame.bodyId : undefined]
    .filter((id): id is NonNullable<typeof id> => typeof id === "string" && world.bodies.some(body => body.id === id));
  await prepareTerrainFields(ids);
}

const key = "voyager-flight-v1";
const pendingKey = "voyager-flight-pending-sync";

function isLoopback() {
  const host = location.hostname;
  return host === "localhost" || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(host);
}

function canTryServer() {
  if (navigator.onLine) return true;
  // Losing the internet connection does not take a loopback server down.
  if (!isLoopback()) return false;
  // An embedded copy may also have been opened from a plain static preview.
  // While offline, only probe its API if our server delivered the document.
  if (!document.getElementById("canonical-height-data")) return true;
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  return !!navigation?.serverTiming?.some(metric => metric.name === "voyager");
}

async function fetchWithDeadline<T>(
  path: string,
  timeoutMs: number,
  consume: (response: Response) => Promise<T> | T,
  init?: RequestInit,
): Promise<T> {
  const controller = new AbortController();
  // A native AbortSignal timeout can expire while terrain creation blocks the
  // main thread, aborting a response that has already arrived. A cancellable
  // main-thread timer yields once before aborting, letting queued headers and
  // body completion run after a long task. Keep the deadline active through
  // JSON consumption so a stalled response body still falls back.
  let abortTimer: ReturnType<typeof setTimeout> | undefined;
  const timer = setTimeout(() => {
    abortTimer = setTimeout(() => controller.abort(), 0);
  }, timeoutMs);
  try {
    return await consume(await fetch(path, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
    clearTimeout(abortTimer);
  }
}

export class FlightStore {
  online = false;
  get localServer() { return this.online && isLoopback(); }
  private serverUnconfirmed = false;
  private writes: Promise<void> = Promise.resolve();
  private lastAcknowledged?: string;
  async connect(): Promise<WorldConfig> {
    this.online = false;
    this.serverUnconfirmed = false;
    this.lastAcknowledged = undefined;
    if (import.meta.env.VITE_PUBLIC_SITE === "true" || !["http:", "https:"].includes(location.protocol))
      return world;
    this.serverUnconfirmed = true;
    if (!canTryServer()) return world;
    try {
      const config = await fetchWithDeadline(
        "/api/world", 2500,
        (response) => response.ok ? response.json() : null,
      );
      if (JSON.stringify(config) === JSON.stringify(world)) {
        this.online = true;
        this.serverUnconfirmed = false;
        return config;
      }
    } catch {
      /* Offline navigation keeps the local world. */
    }
    return world;
  }
  async read(): Promise<FlightState | null> {
    await this.writes;
    let readError = this.serverUnconfirmed;
    if (this.online && !canTryServer()) {
      readError = true;
      this.serverUnconfirmed = true;
      this.online = false;
    }
    // A successful local fallback is newer than the last acknowledged server
    // checkpoint. Reconnecting must not discard it during a graphics-heavy reload.
    let pending: { state: FlightState; serialized: string } | undefined;
    try {
      const local = localStorage.getItem(key);
      if (local && localStorage.getItem(pendingKey) === local) {
        const value = JSON.parse(local);
        await prepareSavedTerrain(value);
        const state = validateFlightState(value);
        if (state) {
          if (!this.localServer) return state;
          pending = { state, serialized: local };
        }
      }
    } catch { /* Storage may be unavailable; retain the server path. */ }
    if (this.online)
      try {
        const saved = await fetchWithDeadline(
          "/api/flight/save", 2500,
          (response) => response.ok ? response.json() : null,
        );
        if (!saved || !("state" in saved)) throw new Error("无法读取服务端存档");
        // A keepalive write can outlive the previous document. Only a
        // byte-for-byte match acknowledges it. A newer local save always wins.
        if (pending) {
          if (JSON.stringify(saved.state) === pending.serialized) {
            this.lastAcknowledged = pending.serialized;
            try {
              if (localStorage.getItem(pendingKey) === pending.serialized) localStorage.removeItem(pendingKey);
            } catch { /* The local checkpoint remains usable without acknowledgement. */ }
          }
          return pending.state;
        }
        await prepareSavedTerrain(saved.state);
        const state = validateFlightState(saved?.state);
        if (state) return state;
        if (saved.state !== null) throw new Error("服务端存档无效");
      } catch {
        readError = true;
        this.serverUnconfirmed = true;
        this.online = false;
      }
    if (pending) return pending.state;
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const value = JSON.parse(raw);
      await prepareSavedTerrain(value);
      const state = validateFlightState(value);
      if (state) return state;
      throw new Error("无法读取本机存档");
    }
    if (readError) throw new Error("无法读取服务端存档");
    return null;
  }
  save(state: FlightState, leavingPage = false): Promise<"server" | "local"> {
    const writing = this.writes.then(() => this.write(state, leavingPage));
    this.writes = writing.then(() => {}, () => {});
    return writing;
  }
  private async write(state: FlightState, leavingPage: boolean): Promise<"server" | "local"> {
    if (this.online && !canTryServer()) this.online = false;
    await prepareSavedTerrain(state);
    const safe = validateFlightState(state);
    if (!safe) throw new Error("Invalid flight state");
    let local = false;
    const serialized = JSON.stringify(safe);
    try {
      // A paused reload of an acknowledged checkpoint has no new progress.
      // A redundant POST at pagehide could leave a false pending-sync flag.
      if (leavingPage && this.online && this.lastAcknowledged === serialized
        && localStorage.getItem(key) === serialized && localStorage.getItem(pendingKey) === null)
        return "server";
      localStorage.setItem(key, serialized);
      local = true;
      localStorage.setItem(pendingKey, serialized);
    } catch {
      /* Server storage can still succeed. */
    }
    if (this.online)
      try {
        const saved = await fetchWithDeadline(
          "/api/flight/save", 4000,
          (response) => response.ok,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: leavingPage,
            body: JSON.stringify(safe),
          },
        );
        if (saved) {
          this.lastAcknowledged = serialized;
          try {
            if (localStorage.getItem(pendingKey) === serialized) localStorage.removeItem(pendingKey);
          } catch { /* A server acknowledgement remains valid without local storage. */ }
          return "server";
        }
      } catch {
        /* Fall back to a local save. */
      }
    this.online = false;
    if (local) return "local";
    throw new Error("无法保存航行，请检查浏览器存储空间。");
  }
}
