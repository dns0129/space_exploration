import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { archive } from "./archive.mjs";
import { offlineGuide, offlineGuideName } from "./offline-guide.mjs";
import { build } from "vite";
import { runtimeTerrain } from "./runtime-terrain.mjs";
import { prepareInlineImage, loadInlineImage } from "./standalone-images.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const filename = "voyager-warp.html";
// The standalone browser and optional backend read one embedded height dataset.
// Keep their physical geology identical without duplicating several MiB in ZIP.
const terrainModule = await readFile(join(project, "shared/terrain-fields.mjs"), "utf8");
const rasterDeclaration = terrainModule.match(/^const rasterDefinitions = (\{[^\n]+\});$/m);
if (!rasterDeclaration) throw new Error("Canonical terrain format changed; update the export adapter.");
const terrainJson = rasterDeclaration[1];
JSON.parse(terrainJson);
const terrainMarker = '<script id="canonical-height-data" type="application/json">';
const backendTerrainModule = 'import { openSync, readSync, closeSync } from "node:fs";\n' + terrainModule.replace(rasterDeclaration[0], `
const rasterDefinitions = (() => {
  const file = openSync(new URL("../${filename}", import.meta.url), "r");
  const chunk = Buffer.alloc(256 * 1024), marker = ${JSON.stringify(terrainMarker)};
  let prefix = "";
  try {
    for (;;) {
      const size = readSync(file, chunk, 0, chunk.length, null);
      if (!size) throw new Error("Canonical terrain dataset is missing from the game document.");
      prefix += chunk.toString("utf8", 0, size);
      const start = prefix.indexOf(marker);
      if (start < 0) { prefix = prefix.slice(-marker.length); continue; }
      const end = prefix.indexOf("</script>", start + marker.length);
      if (end >= 0) return JSON.parse(prefix.slice(start + marker.length, end));
    }
  } finally { closeSync(file); }
})();`);
// Shared collision heights are embedded in code. Original Earth DEM images
// remain in use; retired AI detail and the replaced panorama are omitted.
const retiredTextures = new Set(["surface-material-atlas.jpg", "centauri-milky-way-4k.jpg"]);
const textureFiles = (await readdir(join(project, "public/textures"), { recursive: true }))
  .map(file => file.replaceAll("\\", "/"))
  .filter(file => /\.(jpg|png)$/.test(file) && !retiredTextures.has(file)).sort();
const texturePrefix = "voyager-texture-";

let embeddedTextureLoader = false;
const result = await build({
  configFile: false,
  root: project,
  base: "./",
  publicDir: false,
  worker: { plugins: () => [runtimeTerrain({ emit: false })] },
  plugins: [
    {
      name: "standalone-local-textures",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/shared/terrain-fields.mjs")) return {
          // FlightStore checks for this marker in offline copies, including
          // loopback servers. Discard the duplicate text but retain the node.
          code: code.replace(rasterDeclaration[0], `const rasterDefinitions = (() => {
            const block = document.getElementById("canonical-height-data");
            const data = JSON.parse(block.textContent);
            block.textContent = "";
            return data;
          })();`),
          map: null,
        };
        if (!id.endsWith("/src/scene-textures.ts")) return;
        const location = "this.loader.loadAsync(`${import.meta.env.BASE_URL}textures/${file}`)";
        if (!code.includes(location))
          throw new Error("Texture loader changed; update the export adapter.");
        embeddedTextureLoader = true;
        return {
          // Leave the images out of Vite's JS parser. Deferred modules run
          // after the parser has populated the inert data blocks below.
          code: `${loadInlineImage}\n` + code.replaceAll(location,
            `loadInlineImage(this.loader, document.getElementById("${texturePrefix}" + file), file)`),
          map: null,
        };
      },
    },
  ],
  build: {
    write: false,
    modulePreload: false,
    reportCompressedSize: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

if (!embeddedTextureLoader) throw new Error("The standalone build did not embed the texture loader.");
if (Array.isArray(result)) throw new Error("Expected one application output.");
const chunks = result.output.filter((item) => item.type === "chunk");
if (
  chunks.length !== 1 ||
  chunks[0].imports.length ||
  chunks[0].dynamicImports.length
) {
  throw new Error(
    "Standalone application must have no external JavaScript imports.",
  );
}
const htmlAsset = result.output.find(
  (item) => item.type === "asset" && item.fileName === "index.html",
);
const cssAsset = result.output.find(
  (item) => item.type === "asset" && item.fileName.endsWith(".css"),
);
if (!htmlAsset || !cssAsset)
  throw new Error("Application HTML or styles are missing.");
const source = (item) =>
  typeof item.source === "string"
    ? item.source
    : Buffer.from(item.source).toString("utf8");
let html = source(htmlAsset);
const script = chunks[0].code.replace(/<\/script/gi, "<\\/script");
html = html.replace(
  /<script\b[^>]*\bsrc="[^"]+"[^>]*>\s*<\/script>/,
  () => `${terrainMarker}${terrainJson.replace(/</g, "\\u003c")}</script><script type="module">${script}</script>`,
);
html = html.replace(
  /<link\b(?=[^>]*\brel="stylesheet")[^>]*>/,
  () => `<style>${source(cssAsset)}</style>`,
);
const favicon = await readFile(join(project, "public/favicon.svg"));
html = html.replace(
  /<link\b(?=[^>]*\brel="icon")[^>]*>/,
  () =>
    `<link rel="icon" href="data:image/svg+xml;base64,${favicon.toString("base64")}">`,
);

// Keep large base64 runs out of both the executable module and JS string
// concatenations with the Chinese UI. Compact each data block immediately
// while parsing so only one file at a time needs a temporary decode buffer.
const endBody = html.lastIndexOf("</body>");
if (endBody < 0 || !textureFiles.length) throw new Error("Cannot embed offline texture data.");
const parts = [Buffer.from(html.slice(0, endBody)),
  Buffer.from(`<script>const voyagerPrepareImage = ${prepareInlineImage};</script>\n`)];
const compact = Buffer.from("<script>voyagerPrepareImage(document.currentScript.previousElementSibling)</script>\n");
for (const file of textureFiles) {
  if (!/^[a-zA-Z0-9_./-]+$/.test(file)) throw new Error(`Unsafe offline texture name: ${file}`);
  const image = await readFile(join(project, "public/textures", file));
  const mime = file.endsWith(".png") ? "image/png" : "image/jpeg";
  parts.push(Buffer.from(`<script id="${texturePrefix}${file}" type="application/x-voyager-image">data:${mime};base64,${image.toString("base64")}</script>\n`, "ascii"), compact);
}
parts.push(Buffer.from(html.slice(endBody)));
const documentBytes = Buffer.concat(parts);
parts.length = 0;

const windowsStart =
  '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul\r\nif errorlevel 1 (echo 请先安装 Node.js 24 LTS & pause & exit /b 1)\r\necho 浏览器打开 http://127.0.0.1:3000/\r\nnode server/server.mjs --standalone\r\npause\r\n';
const unixStart =
  '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\necho "Open http://127.0.0.1:3000/ after the server starts."\nexec node server/server.mjs --standalone\n';

await mkdir(join(project, "dist-standalone"), { recursive: true });
await writeFile(join(project, "dist-standalone", filename), documentBytes);
// Package the same runtime modules as the directory edition, including all
// transitive terrain dependencies. Only the raster storage adapter differs.
const sharedRuntime = [];
for (const file of (await readdir(join(project, "shared"))).sort()) {
  if (!/\.(mjs|json)$/.test(file)) continue;
  sharedRuntime.push([`shared/${file}`, file === "terrain-fields.mjs"
    ? backendTerrainModule : await readFile(join(project, "shared", file))]);
}
const zip = archive([
  [filename, documentBytes],
  [offlineGuideName, offlineGuide("standalone")],
  ["启动航行.bat", windowsStart],
  ["启动航行.sh", unixStart],
  ["server/server.mjs", await readFile(join(project, "server/server.mjs"))],
  ...sharedRuntime,
  ["ASSETS.md", await readFile(join(project, "ASSETS.md"))],
  ["THIRD_PARTY_NOTICES.md", await readFile(join(project, "THIRD_PARTY_NOTICES.md"))],
  ["public/textures/provenance.json", await readFile(join(project, "public/textures/provenance.json"))],
]);
// Full-resolution downloads are generated into the Pages artifact. Git's
// 100 MiB blob limit must not force the offline runtime to lose its imagery.
// Keep the previously tracked downloads/ archives unchanged.
await writeFile(join(project, "dist-standalone/voyager-warp.zip"), zip);
console.log(
  `Exported ${filename} (${(documentBytes.length / 1048576).toFixed(1)} MiB, ${textureFiles.length} textures) and dist-standalone/voyager-warp.zip (${(zip.length / 1048576).toFixed(1)} MiB).`,
);
