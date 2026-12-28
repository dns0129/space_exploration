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

type Checkpoint = { state: FlightState; serialized: string; local: boolean; acknowledged: boolean };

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
  // main-thread timer also needs to let queued headers and body completion
  // run after a long task. Two zero-delay timers can both dispatch before
  // the browser delivers its first network task. Allow at most 250 ms of
  // recovery when the deadline itself was delayed. On a responsive page
  // even a stalled JSON response falls back at the normal deadline.
  const deadline = performance.now() + timeoutMs;
  let abortTimer: ReturnType<typeof setTimeout> | undefined;
  const timer = setTimeout(() => {
    const lateness = Math.max(0, performance.now() - deadline);
    abortTimer = setTimeout(() => controller.abort(), Math.min(250, lateness));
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
  private connection = 0;
  private revision = 0;
  private localRevision = 0;
  private staged?: Promise<Checkpoint | undefined>;
  async connect(): Promise<WorldConfig> {
    const connection = ++this.connection;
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
      if (connection === this.connection && JSON.stringify(config) === JSON.stringify(world)) {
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
    const connection = this.connection, revision = this.revision;
    // Reopening flight while an old POST is outstanding must not wait on
    // the network or pull an older checkpoint over the local exit snapshot.
    if (this.staged) {
      const latest = await this.staged;
      if (latest?.local) return latest.state;
      await this.writes;
    }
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
          if (connection === this.connection && revision === this.revision
            && JSON.stringify(saved.state) === pending.serialized) {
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
        if (connection === this.connection && revision === this.revision) {
          this.serverUnconfirmed = true;
          this.online = false;
        }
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
    const revision = ++this.revision, connection = this.connection;
    const send = this.online && canTryServer();
    // Stage live checkpoints now, even during pagehide. Queue only the
    // server writes so a previous POST cannot delay local persistence.
    const staged = this.staged = this.stage(state, revision, leavingPage).catch(() => undefined);
    const writing = this.writes.then(async () => {
      const copy = await staged;
      if (!copy) throw new Error("无法验证航行存档");
      return this.write(copy, leavingPage, send, connection, revision);
    });
    const finish = () => {
      if (this.staged === staged) this.staged = undefined;
    };
    this.writes = writing.then(finish, finish);
    return writing;
  }
  private async stage(state: FlightState, revision: number, leavingPage: boolean): Promise<Checkpoint | undefined> {
    let safe;
    try {
      // Active flights already have their terrain. Only imported checkpoints
      // may need to fetch fields before the full validation can run.
      safe = validateFlightState(state);
    } catch {
      await prepareSavedTerrain(state);
      safe = validateFlightState(state);
    }
    if (!safe || revision < this.localRevision) return;
    let local = false;
    const serialized = JSON.stringify(safe);
    try {
      // A paused reload of an acknowledged checkpoint has no new progress.
      // A redundant POST at pagehide could leave a false pending-sync flag.
      if (leavingPage && this.online && this.lastAcknowledged === serialized
        && localStorage.getItem(key) === serialized && localStorage.getItem(pendingKey) === null)
        return { state: safe, serialized, local: true, acknowledged: true };
      localStorage.setItem(key, serialized);
      this.localRevision = revision;
      local = true;
      localStorage.setItem(pendingKey, serialized);
    } catch {
      /* Server storage can still succeed. */
    }
    return { state: safe, serialized, local, acknowledged: false };
  }
  private async write(copy: Checkpoint, leavingPage: boolean, send: boolean,
    connection: number, revision: number): Promise<"server" | "local"> {
    const { serialized, local, acknowledged } = copy;
    if (acknowledged) return "server";
    if (send)
      try {
        const saved = await fetchWithDeadline(
          "/api/flight/save", 4000,
          (response) => response.ok,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: leavingPage,
            body: serialized,
          },
        );
        if (saved) {
          if (connection === this.connection) this.lastAcknowledged = serialized;
          try {
            if (revision === this.localRevision && localStorage.getItem(pendingKey) === serialized)
              localStorage.removeItem(pendingKey);
          } catch { /* A server acknowledgement remains valid without local storage. */ }
          return "server";
        }
      } catch {
        /* Fall back to a local save. */
      }
    if (connection === this.connection && revision === this.revision) this.online = false;
    if (local) return "local";
    throw new Error("无法保存航行，请检查浏览器存储空间。");
  }
}
