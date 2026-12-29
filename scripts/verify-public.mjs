import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";

const root = new URL("https://dns0129.github.io/space_exploration/");
const expected = process.env.GITHUB_SHA;
assert.match(expected ?? "", /^[a-f0-9]{40}$/, "An exact target commit is required");
const evidence = { expectedRevision: expected, checkedAt: null, requests: [], failures: [], version: null, download: null };
// Leave the end of the Actions job free to upload the report, even on a slow CDN.
const deadline = AbortSignal.timeout(8 * 60_000);
let attempt = 0;
async function request(path, options = {}) {
  const url = new URL(path, root);
  url.searchParams.set("verify", expected);
  // A version, its HTML, and the archives can propagate at different times.
  // A stale response cached by an edge must not poison every subsequent check.
  url.searchParams.set("attempt", String(attempt));
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.any([deadline, AbortSignal.timeout(30000)]), ...options });
  evidence.requests.push({ url: url.href, method: options.method ?? "GET", status: response.status });
  return response;
}
async function get(path, json = false) {
  const response = await request(path);
  assert.equal(response.status, 200, `${path} must return public HTTP 200`);
  return json ? response.json() : response.text();
}
async function verifyDownload(download, filename = "voyager-warp.zip") {
  assert.equal(download?.revision, expected, "Offline download must come from the deployed source revision");
  assert.equal(download.url, root.pathname + "downloads/" + filename, "Offline download must use the public site path");
  assert(Number.isSafeInteger(download.size) && download.size > 0, "Offline download must declare its exact byte size");
  assert.match(download.sha256, /^[a-f0-9]{64}$/, "Offline download must publish its SHA-256");
  const head = await request(download.url, { method: "HEAD", headers: { "Accept-Encoding": "identity" } });
  assert.equal(head.status, 200, "Public offline download must return HTTP 200");
  assert.equal(Number(head.headers.get("content-length")), download.size, "Public ZIP size must match deployment metadata");

  const response = await request(download.url, {
    headers: { Range: "bytes=0-3", "Accept-Encoding": "identity" },
  });
  assert([200, 206].includes(response.status), "Public offline download must serve a ZIP byte range");
  if (response.status === 206)
    assert.equal(response.headers.get("content-range"), `bytes 0-3/${download.size}`, "ZIP byte range must describe the published package size");
  assert(response.body, "Public ZIP response must have a body");
  // Some CDNs ignore Range. Read only the ZIP header and cancel immediately
  // rather than buffering a complete full-resolution download in the verifier.
  const reader = response.body.getReader();
  const signature = new Uint8Array(4);
  let offset = 0;
  try {
    while (offset < signature.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const length = Math.min(value.length, signature.length - offset);
      signature.set(value.subarray(0, length), offset);
      offset += length;
    }
  } finally {
    await reader.cancel();
  }
  assert.deepEqual([...signature], [0x50, 0x4b, 0x03, 0x04], "Public offline download must contain a real ZIP header");
  evidence[filename === "voyager-warp.zip" ? "download" : "directoryDownload"] = { ...download, rangeStatus: response.status, signature: "504b0304" };
}
async function verifyRevision() {
  evidence.version = await get("version.json", true);
  assert.equal(evidence.version?.revision, expected, "Public version.json must match the deployed commit");
  const home = await get("");
  const game = await get("game.html");
  const downloaded = new Map();
  for (const [name, html] of [["home", home], ["game", game]]) {
    const entries = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(match => match[1]);
    assert(entries.length > 0, `Public ${name} must load a built JavaScript entry`);
    const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)].map(match => match[1]);
    let revisionEmbedded = false;
    for (const path of new Set([...entries, ...preloads])) {
      if (!downloaded.has(path)) downloaded.set(path, await get(path));
      const asset = downloaded.get(path);
      assert(asset.length > 1000, `Public asset ${path} must be available`);
      revisionEmbedded ||= asset.includes(expected);
    }
    assert(revisionEmbedded, `Public ${name} JavaScript must embed the exact build revision`);
  }
  const hero = home.match(/<link[^>]+rel="preload"[^>]+as="image"[^>]+href="([^"]+\.webp)"/)?.[1];
  assert(hero, "Homepage must preload its lightweight Earth image");
  for (const [url, local] of [[hero, "earth.webp"], ["textures/atlas/earth-day.webp", "atlas/earth-day.webp"],
    ["textures/atlas/miller-4k.webp", "atlas/miller-4k.webp"]]) {
    const image = await request(url, { method: "HEAD", headers: { "Accept-Encoding": "identity" } });
    assert.equal(image.status, 200, url);
    assert.equal(Number(image.headers.get("content-length")), (await stat(new URL(`../src/site-art/${local}`, import.meta.url))).size, url);
  }
  // A valid JS entry alone cannot detect a missing or stale public texture.
  evidence.tidalImages = [];
  for (const id of ["miller", "mann", "edmunds"]) {
    for (const path of [`site/${id}.jpg`, `textures/${id}-8k.jpg`, `textures/${id}-4k.jpg`, `textures/low/${id}-4k.jpg`]) {
      const local = await stat(new URL(`../public/${path}`, import.meta.url));
      const image = await request(path, { method: "HEAD", headers: { "Accept-Encoding": "identity" } });
      assert.equal(image.status, 200, `Public image ${path} must be available`);
      assert.match(image.headers.get("content-type") ?? "", /^image\/jpeg\b/i, path);
      assert.equal(Number(image.headers.get("content-length")), local.size, `Public image ${path} has the wrong size`);
      evidence.tidalImages.push({ path, size: local.size });
    }
  }
  await verifyDownload(evidence.version.download);
  await verifyDownload(evidence.version.directoryDownload, "voyager-directory.zip");
}

await mkdir("test-results/public", { recursive: true });
try {
  for (attempt = 1; ; attempt++) {
    Object.assign(evidence, { version: null, download: null, directoryDownload: null, tidalImages: [] });
    try {
      await verifyRevision();
      evidence.checkedAt = new Date().toISOString();
      break;
    } catch (error) {
      evidence.failures.push({ attempt, revision: evidence.version?.revision, message: error.message });
      console.log(`Public deployment check ${attempt}: ${error.message}`);
      if (attempt >= 16 || deadline.aborted) throw error;
      await new Promise(resolve => setTimeout(resolve, 15000));
    }
  }
  console.log(`PASS public home/game/assets/download HTTP 200; ZIP size and signature match; version.json revision ${expected}`);
} finally {
  await writeFile("test-results/public/deployment.json", JSON.stringify(evidence, null, 2) + "\n");
}
