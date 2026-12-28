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

export class FlightSaveConflict extends Error {
  constructor() { super("其他页面已更新存档，请返回星图后重新进入航行。"); }
}

type Checkpoint = {
  state: FlightState;
  serialized: string;
  local: boolean;
  acknowledged: boolean;
  previous?: string | null;
  previousMarker?: string | null;
};

async function readLocalCheckpoint(raw: string): Promise<FlightState> {
  const value = JSON.parse(raw);
  await prepareSavedTerrain(value);
  const state = validateFlightState(value);
  if (!state) throw new Error("无法读取本机存档");
  return state;
}

// The existing format uses two identical JSON strings for unsynced progress.
// Reserve the marker first. A quota error must never leave a new primary
// without its marker, or the old server checkpoint would win on reconnect.
function stageLocal(raw: string, previous: string | null, marker: string | null) {
  if (marker !== raw) localStorage.setItem(pendingKey, raw);
  try {
    if (previous !== raw) localStorage.setItem(key, raw);
  } catch (error) {
    if (marker !== raw && localStorage.getItem(key) === previous && localStorage.getItem(pendingKey) === raw) {
      if (marker === null) localStorage.removeItem(pendingKey);
      else localStorage.setItem(pendingKey, marker);
    }
    throw error;
  }
}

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
  private writer?: string;
  private localSnapshot?: string | null;
  private revision = 0;
  private localRevision = 0;
  private staged?: Promise<Checkpoint | "conflict" | undefined>;
  async connect(): Promise<WorldConfig> {
    const connection = ++this.connection;
    this.online = false;
    this.serverUnconfirmed = false;
    this.lastAcknowledged = undefined;
    this.writer = undefined;
    this.localSnapshot = undefined;
    if (import.meta.env.VITE_PUBLIC_SITE === "true" || !["http:", "https:"].includes(location.protocol))
      return world;
    this.serverUnconfirmed = true;
    if (!canTryServer()) return world;
    try {
      const result = await fetchWithDeadline(
        "/api/world", 2500,
        async response => response.ok ? {
          config: await response.json(),
          writer: response.headers?.get("X-Voyager-Writer") ?? undefined,
        } : null,
      );
      if (connection === this.connection && result && JSON.stringify(result.config) === JSON.stringify(world)) {
        this.writer = result.writer;
        this.online = true;
        this.serverUnconfirmed = false;
        return result.config;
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
      if (latest === "conflict") throw new FlightSaveConflict();
      if (latest?.local) {
        this.localSnapshot = latest.serialized;
        return latest.state;
      }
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
    let pendingRaw: string | undefined;
    try {
      const local = localStorage.getItem(key);
      this.localSnapshot = local;
      if (local !== null && localStorage.getItem(pendingKey) === local) pendingRaw = local;
    } catch { /* Storage may be unavailable; retain the server path. */ }
    // Once a pending checkpoint is identified, a missing terrain file or
    // invalid record must pause autosave, not silently restore older progress.
    const pending = pendingRaw === undefined ? undefined : await readLocalCheckpoint(pendingRaw);
    if (pending && !this.localServer) return pending;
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
            && JSON.stringify(saved.state) === pendingRaw) {
            this.lastAcknowledged = pendingRaw;
            try {
              if (localStorage.getItem(pendingKey) === pendingRaw) localStorage.removeItem(pendingKey);
            } catch { /* The local checkpoint remains usable without acknowledgement. */ }
          }
          return pending;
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
    if (pending) return pending;
    const raw = localStorage.getItem(key);
    if (raw !== null) return readLocalCheckpoint(raw);
    if (readError) throw new Error("无法读取服务端存档");
    return null;
  }
  save(state: FlightState, leavingPage = false): Promise<"server" | "local"> {
    const revision = ++this.revision, connection = this.connection;
    // Bind the request before it joins the queue. Reopening flight can
    // establish another connection before a pagehide write gets dispatched.
    const writer = this.writer && `${this.writer}.${revision}`;
    const send = this.online && canTryServer();
    // Stage live checkpoints now, even during pagehide. Queue only the
    // server writes so a previous POST cannot delay local persistence.
    const staged = this.staged = this.stage(state, revision, leavingPage).catch(() => undefined);
    const writing = this.writes.then(async () => {
      const copy = await staged;
      if (copy === "conflict") throw new FlightSaveConflict();
      if (!copy) throw new Error("无法验证航行存档");
      return this.write(copy, leavingPage, send, connection, revision, writer);
    });
    const finish = () => {
      if (this.staged === staged) this.staged = undefined;
    };
    this.writes = writing.then(finish, finish);
    return writing;
  }
  private async stage(state: FlightState, revision: number, leavingPage: boolean): Promise<Checkpoint | "conflict" | undefined> {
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
    let local = false, previous: string | null | undefined, previousMarker: string | null | undefined;
    const serialized = JSON.stringify(safe);
    try {
      previous = localStorage.getItem(key);
      // The primary may have been replaced by another open tab. Protect it
      // synchronously, even on static pages that have no save API.
      if (this.localSnapshot !== undefined && this.localSnapshot !== previous) return "conflict";
      const marker = previousMarker = localStorage.getItem(pendingKey);
      // A paused reload of an acknowledged checkpoint has no new progress.
      // A redundant POST at pagehide could leave a false pending-sync flag.
      if (leavingPage && this.online && this.lastAcknowledged === serialized
        && previous === serialized && marker === null) {
        this.localRevision = revision;
        return { state: safe, serialized, local: true, acknowledged: true };
      }
      stageLocal(serialized, previous, marker);
      this.localSnapshot = serialized;
      this.localRevision = revision;
      local = true;
    } catch {
      /* Server storage can still succeed. */
    }
    return { state: safe, serialized, local, acknowledged: false, previous, previousMarker };
  }
  private async write(copy: Checkpoint, leavingPage: boolean, send: boolean,
    connection: number, revision: number, writer?: string): Promise<"server" | "local"> {
    const { serialized, local, acknowledged, previous } = copy;
    if (acknowledged) return "server";
    if (send)
      try {
        const saved = await fetchWithDeadline(
          "/api/flight/save", 4000,
          response => response.status === 409 && response.headers?.get("X-Voyager-Conflict") === "writer"
            ? "conflict" as const : response.ok,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(writer && { "X-Voyager-Writer": writer }) },
            keepalive: leavingPage,
            body: serialized,
          },
        );
        if (saved === "conflict") {
          // Roll back this tentative copy only if it still owns both slots.
          // An acknowledgement arriving after a newer edit must not undo it.
          try {
            if (local && previous !== undefined && revision === this.localRevision &&
                localStorage.getItem(key) === serialized && localStorage.getItem(pendingKey) === serialized) {
              if (copy.previousMarker == null) localStorage.removeItem(pendingKey);
              else localStorage.setItem(pendingKey, copy.previousMarker);
              if (previous === null) localStorage.removeItem(key);
              else localStorage.setItem(key, previous);
              if (connection === this.connection) this.localSnapshot = previous;
            }
          } catch { /* A quota failure cannot authorize an older server write. */ }
          throw new FlightSaveConflict();
        }
        if (saved) {
          try {
            const marker = localStorage.getItem(pendingKey);
            if (local && revision === this.localRevision && marker === serialized)
              localStorage.removeItem(pendingKey);
            // The server may have accepted a save that didn't fit locally.
            // Only a newer successful stage supersedes that acknowledgement.
            // A second failed save (e.g. on exit) must not revive the old copy.
            if (!local && revision > this.localRevision && previous !== undefined) {
              const primary = localStorage.getItem(key);
              const unchanged = primary === previous && (marker === null || marker === previous);
              // A preceding POST in this queue may already have refreshed the copy.
              if (unchanged || (marker === null && primary === this.lastAcknowledged)) {
                if (marker !== null) localStorage.removeItem(pendingKey);
                if (primary !== serialized) localStorage.setItem(key, serialized);
                if (connection === this.connection) this.localSnapshot = serialized;
              }
            }
          } catch { /* A server acknowledgement remains valid without local storage. */ }
          if (connection === this.connection) this.lastAcknowledged = serialized;
          return "server";
        }
      } catch (error) {
        if (error instanceof FlightSaveConflict) throw error;
        /* Fall back to a local save. */
      }
    if (connection === this.connection && revision === this.revision) this.online = false;
    if (local) return "local";
    throw new Error("无法保存航行，请检查浏览器存储空间。");
  }
}
