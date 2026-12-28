import { build } from 'vite';
import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archive } from './archive.mjs';
import { offlineGuide, offlineGuideName } from './offline-guide.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const root = join(project, 'dist-directory');
await rm(root, { recursive: true, force: true });
await build({ root: project, base: './', build: { outDir: join(root, 'game'), emptyOutDir: true } });
for (const file of ['surface-material-atlas.jpg','centauri-milky-way-4k.jpg'])
  await rm(join(root, 'game/textures', file), { force: true });
await mkdir(join(root,'server'), { recursive: true });
await copyFile(join(project,'server/server.mjs'),join(root,'server/server.mjs'));
await mkdir(join(root,'shared'), { recursive: true });
for (const file of await readdir(join(project,'shared'))) if (/\.(mjs|json)$/.test(file))
  await copyFile(join(project,'shared',file),join(root,'shared',file));
for (const file of ['ASSETS.md','THIRD_PARTY_NOTICES.md']) await copyFile(join(project,file),join(root,file));
await writeFile(join(root,'启动航行.bat'), '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nnode server/server.mjs --directory\r\npause\r\n');
await writeFile(join(root,'启动航行.sh'), '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\nexec node server/server.mjs --directory\n');
await writeFile(join(root, offlineGuideName), offlineGuide('directory'));
const entries = [];
for (const file of (await readdir(root, { recursive: true })).sort()) if (/\.[^/]+$/.test(file))
  entries.push([file.replaceAll('\\','/'),await readFile(join(root,file))]);
const zip = archive(entries);
await mkdir(join(project,'dist-standalone'), { recursive: true });
await writeFile(join(project,'dist-standalone/voyager-directory.zip'),zip);
console.log(`Exported resource directory package (${(zip.length/1048576).toFixed(1)} MiB); ${entries.length} files.`);
