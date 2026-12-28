import { createServer } from "node:http";
import { readFile, mkdir, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, expect, devices } from "@playwright/test";
import { PNG } from "pngjs";
import { verifyBetelgeuseFlight } from "./verify-betelgeuse.mjs";
import { verifyBlackHoleFlight, verifyTidalLanding } from "./verify-black-hole.mjs";
import { verifyBarnardFlight } from "./verify-barnard.mjs";
import { verifyEchoRiftFlight } from "./verify-echo-rift.mjs";
import { verifySurfaceFlight } from "./verify-surface.mjs";
import { verifyWalkingFlight } from "./verify-walking.mjs";
import { verifyStationVisit } from "./verify-station.mjs";
import { verifyBridgeEarthShot } from "./verify-bridge-earth.mjs";
import { verifyStarMap } from "./verify-star-map.mjs";

const root = fileURLToPath(new URL("../dist-site/", import.meta.url));
const output = fileURLToPath(new URL("../test-results/site/", import.meta.url));
const base = process.env.VOYAGER_SITE_BASE || "/space_exploration/";
const version = JSON.parse(
  await readFile(resolve(root, "version.json"), "utf8"),
);
const downloads = [
  [version.download, "voyager-warp.zip", "下载离线版"],
  [version.directoryDownload, "voyager-directory.zip", "目录离线版"],
];
for (const [download, filename] of downloads) {
  assert.equal(download.revision, version.revision);
  assert.equal(download.url, base + "downloads/" + filename);
  assert.match(download.sha256, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(download.size) && download.size > 0);
}
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    if (!pathname.startsWith(base)) {
      res.writeHead(404).end();
      return;
    }
    const file = resolve(root, pathname.slice(base.length) || "index.html");
    if (!file.startsWith(resolve(root) + sep)) {
      res.writeHead(404).end();
      return;
    }
    // Checking download headers should not buffer either full offline package.
    const data = req.method === "HEAD" ? undefined : await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "Content-Length": data?.length ?? (await stat(file)).size,
    });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await mkdir(output, { recursive: true });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

async function verifySiteUpdate(page) {
  const [first, latest] = ["f", "e", "d"].map(char => char.repeat(40))
    .filter(sha => sha !== version.revision);
  let published = first;
  await page.route("**/version.json?*", route =>
    route.fulfill({ json: { revision: published, builtAt: version.builtAt } }));
  const banner = page.locator(".site-update");
  const refresh = banner.locator("button");
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(async () => {
    if (!(await banner.count())) await focus();
    return banner.count();
  }, { timeout: 30000 }).toBe(1);
  await expect(banner).toContainText("新版本已上线");
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-mode", "flight");

  // Another deployment completes while the player keeps flying. Do not
  // navigate to the SHA captured when the invitation first appeared.
  published = latest;
  await Promise.all([
    page.waitForURL(url => url.searchParams.get("build") === latest),
    refresh.click(),
  ]);
  assert.equal(new URL(page.url()).searchParams.get("mode"), "flight");
  await expect(page.locator("#canvas-host")).toHaveAttribute(
    "data-mode", "flight", { timeout: 45000 },
  );

  // A stale document served under the new build URL already has the target
  // SHA. Use the same watcher on the homepage to avoid another WebGL startup.
  const stale = new URL(`${origin}${base}?build=${latest}&from=game#tidal-worlds`);
  await page.goto(stale.href);
  await expect(banner).toHaveCount(1);
  // Finish lazy poster requests before disconnecting the browser.
  await page.evaluate(() => Promise.all(Array.from(document.images, image => {
    image.loading = "eager";
    return image.decode();
  })));
  await page.context().setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await refresh.click();
  await expect(refresh).toHaveText("重试刷新");
  assert.equal(page.url(), stale.href);
  const filter = page.locator('[data-group="black-hole"]');
  await filter.evaluate(node => node.scrollIntoView({ block: "center" }));
  await filter.click();
  await expect(page.locator("[data-destination]:visible")).toHaveCount(4);

  await page.context().setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
  const [documentResponse] = await Promise.all([
    page.waitForResponse(response =>
      response.request().resourceType() === "document" &&
      response.request().frame() === page.mainFrame()),
    page.waitForURL(url => url.search !== stale.search, { waitUntil: "domcontentloaded" }),
    refresh.click(),
  ]);
  assert.equal(documentResponse.status(), 200);
  await expect(banner).toHaveCount(1);
  const reloaded = new URL(page.url());
  assert.notEqual(reloaded.search, stale.search);
  assert.equal(reloaded.pathname, stale.pathname);
  assert.equal(reloaded.hash, stale.hash);
  for (const [key, value] of stale.searchParams)
    assert.equal(reloaded.searchParams.get(key), value);

  // This test server still serves the original bundle. A rollback should
  // quietly remove the obsolete prompt without another navigation.
  published = version.revision;
  await focus();
  await expect(banner).toHaveCount(0);
  assert.equal(page.url(), reloaded.href);
}

const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  args: process.env.PLAYWRIGHT_HARDWARE === "1" ? [] : [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
        "--disable-gpu-compositing",
  ],
});
try {
  for (const mobile of process.argv.includes("--mobile") ? [true] : [false, true]) {
    const name = mobile ? "mobile" : "desktop";
    const context = await browser.newContext({
      ...(mobile
        ? devices["Pixel 7"]
        : { viewport: { width: 1440, height: 1000 } }),
      reducedMotion: "reduce",
    });
    context.setDefaultTimeout(90000);
    const page = await context.newPage();
    const errors = [],
      requests = [],
      failed = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("request", (request) => requests.push(request.url()));
    page.on("response", (response) => {
      if (response.status() >= 400)
        failed.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(origin + base);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "去看更远的",
    );
    for (const [download, filename, label] of downloads) {
      const href = `${download.url}?build=${version.revision}`;
      await expect(page.getByRole("link", { name: label })).toHaveAttribute("href", href);
      const response = await page.request.head(origin + href);
      assert.equal(response.status(), 200, filename);
      assert.equal(Number(response.headers()["content-length"]), download.size, filename);
      await response.dispose();
    }
    const image = await page
      .locator(".hero-planet img")
      .evaluate(async (image) => {
        await image.decode();
        return image.naturalWidth;
      });
    assert.equal(image, 900, "Home must show the actual rendered Earth poster");
    if (!mobile) {
      const viewport = page.viewportSize();
      for (const width of [320, 380, 393, 760, 768, 1102, viewport.width]) {
        await page.setViewportSize({ ...viewport, width });
        const layout = await page.evaluate(() => {
          const bounds = (selector) => document.querySelector(selector).getBoundingClientRect();
          const launch = bounds(".header-launch");
          const caption = bounds(".planet-coordinate");
          const range = document.createRange();
          range.selectNodeContents(document.querySelector(".header-launch").firstChild);
          return {
            fits: document.documentElement.scrollWidth <= innerWidth,
            singleLine: new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size === 1,
            launch: launch.height <= 50 && launch.left >= bounds(".site-header .site-brand").right,
            caption: caption.right <= bounds(".hero").right,
          };
        });
        for (const [key, valid] of Object.entries(layout))
          assert(valid, `Home ${key} failed at ${width}px`);
      }
    }
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Home must fit the viewport",
    );
    if (mobile) {
      await page.getByRole("button", { name: "打开导航" }).click();
      await expect(
        page.getByRole("navigation", { name: "网站导航" }),
      ).toBeVisible();
      await page
        .locator(".site-nav")
        .getByRole("link", { name: "驾驶指南" })
        .click();
      await expect(
        page.getByRole("button", { name: "打开导航" }),
      ).toHaveAttribute("aria-expanded", "false");
    }
    const sites = page.locator("#tidal-worlds [data-route]");
    await expect(sites).toHaveCount(3);
    for (const id of ["miller", "mann", "edmunds"]) {
      const link = page.locator(`#tidal-worlds [data-route="${id}"]`);
      await expect(link).toHaveAttribute("href", new RegExp(`game.html.*#map=black-hole&orbit=${id}$`));
      const poster = link.locator("img");
      await poster.scrollIntoViewIfNeeded();
      assert.deepEqual(await poster.evaluate(async img => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; }), [1200, 800]);
    }
    await page.locator('[data-group="black-hole"]').click();
    await expect(page.locator("[data-destination]:visible")).toHaveCount(4);
    await page.locator('[data-group="all"]').click();
    await expect(page.locator("[data-destination]:visible")).toHaveCount(59);
    await page.getByRole("button", { name: "巴纳德星 b", exact: true }).click();
    await expect(page.locator("#destination-name")).toHaveText("巴纳德星 b");
    await expect(page.locator("#destination-link")).toHaveAttribute("href", new RegExp("game.html.*#planet=barnard-b$"));
    await expect(page.locator("#destination-description")).toContainText(/示意|概念/);
    await page.getByRole("button", { name: "海王星", exact: true }).click();
    await expect(page.locator("#destination-name")).toHaveText("海王星");
    await expect(page.locator("#destination-link")).toHaveAttribute(
      "href",
      new RegExp("game.html.*#planet=neptune$"),
    );
    await page.screenshot({
      path: resolve(output, `home-${name}.png`),
      // Full-page capture resets touch emulation in system Chromium; retain it before opening the game.
      fullPage: !mobile,
    });
    // Playwright may disable BFCache. Replay its persisted lifecycle on the
    // homepage and check both the immediate request and a later focus check.
    const versionChecks = () => requests.filter(url => url.startsWith(origin + base + "version.json?")).length;
    const beforeRestore = versionChecks();
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await expect.poll(versionChecks).toBeGreaterThan(beforeRestore);
    const afterRestore = versionChecks();
    await expect.poll(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      return versionChecks();
    }).toBeGreaterThan(afterRestore);
    await page.getByRole("link", { name: "观测海王星", exact: true }).click();
    await expect(page.locator("#canvas-host")).toHaveAttribute(
      "data-body",
      "neptune",
      { timeout: 45000 },
    );
    const shot = PNG.sync.read(await page.locator("canvas").screenshot());
    let pixels = 0;
    for (let i = 0; i < shot.data.length; i += 4)
      if (shot.data[i] + shot.data[i + 1] + shot.data[i + 2] > 240) pixels++;
    assert(pixels > 5000, "Online game must render actual planetary pixels");
    // Native fidelity is an explicit setting; the default high preset now uses 4K.
    await page.locator('#quality').selectOption('ultra');
    for (const id of ["mars", "moon"]) {
      if (id === "mars") await page.locator('button[data-body="mars"]').click();
      else await page.locator("#satellite-target").selectOption(id);
      await expect(page.locator("#canvas-host")).toHaveAttribute("data-body", id, { timeout: 45000 });
      await expect(page.locator("canvas")).toHaveAttribute("data-surface-map", `${id}-real${mobile ? "" : "-8k"}.jpg`, { timeout: 60000 });
      await expect(page.locator("canvas")).toHaveAttribute("data-surface-resolution", mobile ? "4096x2048" : "8192x4096", { timeout: 60000 });
    }
    await page.getByRole("link", { name: "星际探索首页", exact: true }).click();
    await page.getByRole("link", { name: "立即启航", exact: true }).click();
    await expect(page.locator("#canvas-host")).toHaveAttribute(
      "data-mode",
      "flight",
      { timeout: 45000 },
    );
    await page
      .getByRole("combobox", { name: "航行画质" })
      .selectOption("standard");
    await expect(page.locator("#flight-storage")).toHaveText("本机存档");
    await page.keyboard.down("w");
    await page.waitForFunction(
      () =>
        Number(
          document
            .querySelector("#flight-speed")
            .textContent.replaceAll(",", ""),
        ) > 5,
    );
    await page.keyboard.up("w");
    await page.getByRole("button", { name: "暂停航行", exact: true }).click();
    await page.getByRole("button", { name: "保存航行", exact: true }).click();
    await expect(page.locator("#flight-storage")).toHaveText("已保存 · 本机");
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("voyager-flight-v1")),
    );
    assert(
      Math.hypot(...saved.velocity) > 0,
      "Saved flight must include actual movement",
    );
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
    await expect(page.locator("#canvas-host")).toHaveAttribute(
      "data-mode",
      "flight",
      { timeout: 45000 },
    );
    await expect(
      page.getByRole("button", { name: "恢复存档", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "恢复存档", exact: true }).click();
    await expect(page.locator("#flight-nearest")).toHaveText("地球");
    await expect(page.locator("#toast")).toHaveText("已恢复航行存档");
    await page
      .getByRole("combobox", { name: "航行画质" })
      .selectOption("standard");
    await page.locator('button[data-body="mars"]').click();
    await page.keyboard.press("j");
    await expect(page.locator("#warp-engine")).toHaveAttribute(
      "data-phase",
      "transit",
      { timeout: 30000 },
    );
    await page.screenshot({ path: resolve(output, `flight-${name}.png`) });
    await expect(page.locator("#warp-engine")).toHaveAttribute(
      "data-phase",
      "ready",
      { timeout: 60000 },
    );
    await expect(page.locator("#flight-nearest")).toHaveText("火星");
    await page.getByRole("combobox", { name: "恒星系统", exact: true }).selectOption("alpha-centauri");
    await expect(page.locator("#flight-distance-unit")).toHaveText("光年");
    await expect(page.locator("canvas")).toHaveAttribute("data-system", "solar");
    await page.locator('button[data-body="proxima-b"]').click();
    await page.locator("#flight-jump").click();
    await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "transit", { timeout: 30000 });
    await expect(page.locator("#warp-engine")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
    await expect(page.locator("canvas")).toHaveAttribute("data-system", "proxima-centauri");
    await expect(page.locator("canvas")).toHaveAttribute("data-background", "milky-way-4k.jpg");
    await expect(page.locator("#flight-nearest")).toHaveText("比邻星 b");
    await page.locator("#flight-pause").click();
    await page.locator("#flight-save").click();
    await expect(page.locator("#flight-storage")).toHaveText("已保存 · 本机");
    const interstellarSave = await page.evaluate(() => JSON.parse(localStorage.getItem("voyager-flight-v1")));
    assert.equal(interstellarSave.systemId, "proxima-centauri");
    assert.equal(interstellarSave.target, "proxima-b");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
    await expect(page.locator("#flight-resume")).toBeEnabled({ timeout: 45000 });
    await page.locator("#flight-resume").click();
    await expect(page.locator("canvas")).toHaveAttribute("data-system", "proxima-centauri");
    await expect(page.locator("canvas")).toHaveAttribute("data-background", "milky-way-4k.jpg");
    await expect(page.locator("#flight-target")).toHaveText("比邻星 b");
    await page.screenshot({ path: resolve(output, `centauri-${name}.png`) });
    await verifyBetelgeuseFlight(page);
    await verifyEchoRiftFlight(page);
    await verifyBlackHoleFlight(page);
    await verifyBarnardFlight(page);
    await verifySurfaceFlight(page);
    const loadedWalkingEngine = () => requests.some(url => /\/assets\/rapier-[^/]+\.js$/.test(new URL(url).pathname));
    assert(!loadedWalkingEngine(), "Browsing, flying and landing must not preload the walking physics engine");
    await verifyWalkingFlight(page);
    assert(loadedWalkingEngine(), "The first walk must load Rapier from this build");
    await page.screenshot({ path: resolve(output, `landed-${name}.png`) });
    await verifyStationVisit(page);
    await page.screenshot({ path: resolve(output, `station-interior-${name}.png`) });
    await verifyBridgeEarthShot(page);
    await verifyStarMap(page);
    await verifyTidalLanding(page, mobile ? "edmunds" : "miller");
    // Start again through the deployed homepage. This also checks that
    // reloading a surface checkpoint keeps the build and the flight route.
    await page.goto(origin + base);
    const routeStart = requests.length;
    await page.locator('#tidal-worlds [data-route="mann"]').click();
    await expect(page.locator("#star-map")).toHaveAttribute("data-parent", "mann", { timeout: 90000 });
    assert.equal(new URL(page.url()).searchParams.get("build"), version.revision);
    if (mobile) {
      const profile = page.locator("#map-profile");
      await expect(page.locator(".map-stats")).toBeInViewport({ ratio: 1 });
      await profile.tap();
      await expect(page.locator(".map-facts")).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#map-land")).toBeInViewport({ ratio: 1 });
      await profile.tap();
      await expect(profile).toHaveAttribute("aria-expanded", "false");
      await page.locator(".header-tools [data-open-graphics]").tap();
      const grid = page.locator("#graphics-options");
      await expect(grid).toBeVisible();
      if (await grid.evaluate(node => node.scrollHeight > node.clientHeight + 1)) {
        await page.locator("#graphics-more").tap();
        await expect.poll(() => grid.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
      }
      await page.locator("#graphics-dialog .graphics-close").tap();
      await expect(page.locator("#graphics-dialog")).toBeHidden();
      await expect(page.locator("#star-map")).toHaveAttribute("data-parent", "mann");
    }
    await verifyTidalLanding(page, "mann", { fromMap: true, reload: true });
    const restoredRoute = new URL(page.url());
    assert.equal(restoredRoute.searchParams.get("build"), version.revision);
    assert.equal(restoredRoute.searchParams.get("mode"), "flight");
    const routeTextures = requests.slice(routeStart).map(url => new URL(url).pathname)
      .filter(path => path.startsWith(base + "textures/"));
    assert(routeTextures.some(path => path.includes("/mann-")), "The Mann route must load its own map");
    assert(!routeTextures.some(path => path.includes("/earth-")), "Direct landing must not preload Earth maps");
    await verifySiteUpdate(page);
    assert(
      requests.every((url) => url.startsWith(origin + base) || url.startsWith(`blob:${origin}/`)),
      "All online assets must remain under the project base path",
    );
    assert(
      !requests.some((url) => new URL(url).pathname.includes("/api/")),
      "Static website must never request a backend API",
    );
    assert.deepEqual(failed, [], "All deployed paths must return successfully");
    assert.deepEqual(errors, [], "Online website must have no browser errors");
    console.log(
      `${name}: homepage, planet links, rendered game, direct flight, local save after refresh, warp, station docking/interior, direct Mann landing, walking restore and deployment update passed`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
