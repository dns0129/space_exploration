import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rename, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { world, validateFlightState } from "../shared/flight-state.mjs";
const project = fileURLToPath(new URL("../", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".zip": "application/zip",
};
const sessionPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

async function readCheckpoint(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return;
    throw error;
  }
}

function parseWriter(value) {
  if (typeof value !== "string") return;
  const [instance, page, save] = value.split(".");
  const connection = Number(page), revision = Number(save);
  if (!sessionPattern.test(instance)
    || !Number.isSafeInteger(connection) || connection < 1
    || !Number.isSafeInteger(revision) || revision < 1
    || value !== `${instance}.${connection}.${revision}`) return;
  return { value, instance, connection, revision };
}

export function createVoyagerServer({
  staticRoot = resolve(project, "dist"),
  dataDir = resolve(project, "data"),
  indexFile = "index.html",
  serveOnlyIndex = false,
} = {}) {
  const writes = new Map();
  const instance = randomUUID();
  let connections = 0;
  const json = (res, status, data) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(data));
  };
  const conflict = (res, reason) => {
    res.setHeader("X-Voyager-Conflict", reason);
    return json(res, 409, { error: "Stale save writer" });
  };
  const session = (req, res) => {
    let id = (req.headers.cookie ?? "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("voyager_session="))
      ?.slice(16);
    if (!id || !sessionPattern.test(id)) {
      id = randomUUID();
      res.setHeader(
        "Set-Cookie",
        `voyager_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`,
      );
    }
    return id;
  };
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        if (url.pathname === "/api/health" && req.method === "GET")
          return json(res, 200, { status: "ok", version: world.version });
        if (url.pathname === "/api/world" && req.method === "GET") {
          res.setHeader("X-Voyager-Writer", `${instance}.${++connections}`);
          return json(res, 200, world);
        }
        if (url.pathname === "/api/flight/save") {
          if (!["GET", "POST"].includes(req.method))
            return json(res, 405, { error: "Method not allowed" });
          if (req.method === "POST") {
            // Same-origin browser saves; no CORS or third-party write access is enabled.
            if (
              req.headers.origin &&
              req.headers.origin !== `http://${req.headers.host}` &&
              req.headers.origin !== `https://${req.headers.host}`
            )
              return json(res, 403, {
                error: "Origin does not match this server",
              });
            if (!req.headers["content-type"]?.startsWith("application/json"))
              return json(res, 415, { error: "Expected application/json" });
          }
          const id = session(req, res),
            path = resolve(dataDir, `${id}.json`);
          if (req.method === "GET") {
            await writes.get(id);
            const saved = await readCheckpoint(path);
            const state = validateFlightState(saved?.state);
            return json(res, 200, state ? { state, savedAt: saved.savedAt } : { state: null });
          }
          const chunks = [];
          let size = 0,
            oversize = false;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 8192) oversize = true;
            if (!oversize) chunks.push(chunk);
          }
          if (oversize) return json(res, 413, { error: "Save exceeds 8 KiB" });
          let value;
          try {
            value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            return json(res, 400, { error: "Invalid JSON" });
          }
          const state = validateFlightState(value);
          if (!state) return json(res, 400, { error: "Invalid flight state" });
          const header = req.headers["x-voyager-writer"];
          const writer = parseWriter(header);
          if (header !== undefined && !writer)
            return json(res, 400, { error: "Invalid save writer" });
          if (writer && writer.instance !== instance) return conflict(res, "restarted");
          if (writer && writer.connection > connections) return conflict(res, "writer");
          const pending = (writes.get(id) ?? Promise.resolve())
            .catch(() => {})
            .then(async () => {
              // Compare inside the session queue. An older page's keepalive
              // may arrive after a newer save has already been acknowledged.
              const previous = parseWriter((await readCheckpoint(path))?.writer);
              if (writer && previous?.instance === instance &&
                (writer.connection < previous.connection ||
                  (writer.connection === previous.connection && writer.revision <= previous.revision)))
                return null;
              // Legacy clients can still save without resetting the ordering.
              const savedAt = new Date().toISOString();
              const record = { state, savedAt, writer: writer?.value ?? previous?.value };
              await mkdir(dataDir, { recursive: true });
              const temporary = resolve(dataDir, `${id}.${randomUUID()}.tmp`);
              await writeFile(temporary, JSON.stringify(record), {
                mode: 0o600,
              });
              await rename(temporary, path);
              return savedAt;
            });
          writes.set(id, pending);
          try {
            const savedAt = await pending;
            if (!savedAt) return conflict(res, "writer");
            return json(res, 200, { savedAt });
          } finally {
            if (writes.get(id) === pending) writes.delete(id);
          }
        }
        return json(res, 404, { error: "API not found" });
      }
      if (!["GET", "HEAD"].includes(req.method))
        return json(res, 405, { error: "Method not allowed" });
      if (serveOnlyIndex && !["/", "/" + indexFile].includes(url.pathname))
        return json(res, 404, { error: "File not found" });
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return json(res, 400, { error: "Invalid path" });
      }
      if (pathname.includes("\0"))
        return json(res, 400, { error: "Invalid path" });
      let path = resolve(
        staticRoot,
        `.${pathname === "/" ? "/" + indexFile : pathname}`,
      );
      if (!path.startsWith(resolve(staticRoot) + sep))
        return json(res, 403, { error: "Path outside game directory" });
      let info;
      try {
        info = await stat(path);
        if (!info.isFile()) throw Object.assign(new Error('Not a file'), { code: 'EISDIR' });
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "EISDIR") throw error;
        if (!extname(pathname) && req.headers.accept?.includes("text/html")) {
          path = resolve(staticRoot, indexFile);
          info = await stat(path);
        } else return json(res, 404, { error: "File not found" });
      }
      const compressed = info.size <= 16 * 1024 * 1024 && /\.(html|js|css|json)$/.test(path)
        && (req.headers['accept-encoding'] ?? '').split(',').some(part => {
          const [encoding, parameter] = part.trim().split(';');
          return encoding === 'gzip' && (!parameter || Number(parameter.trim().replace(/^q=/, '')) > 0);
        });
      const etag = `W/"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}${compressed ? '-gz' : ''}"`;
      const headers = {
        "Content-Type": mime[extname(path)] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": /\/(assets|terrain)\//.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache',
        "ETag": etag,
        "Vary": 'Accept-Encoding',
        // Let offline HTML clients recognize the bundled API without a probe.
        ...(path.endsWith(".html") ? { "Server-Timing": "voyager" } : {}),
        ...(compressed ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': info.size }),
      };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      if (compressed) await pipeline(createReadStream(path), createGzip(), res);
      else await pipeline(createReadStream(path), res);
    } catch (error) {
      if (["ERR_STREAM_PREMATURE_CLOSE", "ECONNRESET"].includes(error.code)) return;
      console.error("Voyager server request failed:", error.message);
      if (!res.headersSent)
        json(res, 500, { error: "Server could not complete request" });
      else res.end();
    }
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const standalone = process.argv.includes("--standalone");
  const directory = process.argv.includes('--directory');
  const server = createVoyagerServer({
    staticRoot: directory ? resolve(project, 'game') : standalone ? project : resolve(project, "dist"),
    indexFile: standalone ? "voyager-warp.html" : "index.html",
    serveOnlyIndex: standalone,
    dataDir: process.env.VOYAGER_DATA_DIR ?? resolve(project, "data"),
  });
  const port = Number(process.env.PORT ?? 3000),
    host = process.env.VOYAGER_HOST ?? "127.0.0.1";
  server.on("error", (error) => {
    console.error(`Unable to start Voyager: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () =>
    console.log(
      `Voyager flight server ready: http://${host}:${port}/ (saves: ${process.env.VOYAGER_DATA_DIR ?? resolve(project, "data")})`,
    ),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => server.close(() => process.exit(0)));
}
