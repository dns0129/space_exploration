import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { unpackTerrain } from './terrain-transfer.mjs';

// Four byte big-endian dimensions, delta-coded heights, then the original
// bit-packed water mask. Uint8 overflow is intentional on both ends.
export function packTerrain({ width, height, data, waterMask }) {
  const header = Buffer.alloc(4);
  header.writeUInt16BE(width, 0);
  header.writeUInt16BE(height, 2);
  const heights = Buffer.from(data, 'base64');
  for (let i = heights.length - 1; i > 0; i--) heights[i] -= heights[i - 1];
  return deflateSync(Buffer.concat([header, heights, Buffer.from(waterMask ?? '', 'base64')]), { level: 9 });
}

/** Keep Node's synchronous geology while shipping browser rasters outside the entry bundle. */
export function runtimeTerrain({ emit = true } = {}) {
  const source = readFileSync(new URL('../shared/terrain-fields.mjs', import.meta.url), 'utf8');
  const declaration = source.match(/^const rasterDefinitions = (\{[^\n]+\});$/m);
  if (!declaration) throw new Error('Canonical terrain declaration changed');
  const rasters = JSON.parse(declaration[1]);
  const files = {}, assets = new Map();
  for (const [id, raster] of Object.entries(rasters)) {
    const bytes = JSON.stringify(raster);
    const filename = `terrain/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.json`;
    files[id] = filename; assets.set(filename, bytes);
  }
  // Only publish alternate transport files for the static site. Never grow
  // the directory download, or serve them from the development server.
  const packed = {};
  let pages = false;
  function browserSource() {
    const loader = `const rasterDefinitions = {};
const terrainSourceFiles = ${JSON.stringify(files)};
${pages ? `const packedFiles = ${JSON.stringify(packed)};
import { unpackTerrain } from '../scripts/terrain-transfer.mjs';` : ''}
const terrainRequests = new Map();
async function downloadTerrain(id) {
  ${pages ? `if (typeof DecompressionStream === 'function') {
    try {
      return await unpackTerrain(await fetch(import.meta.env.BASE_URL + packedFiles[id]));
    } catch {
      // Old caches, partial downloads and unsupported streams can use JSON.
    }
  }` : ''}
  const response = await fetch(import.meta.env.BASE_URL + terrainSourceFiles[id]);
  if (!response.ok) throw new Error('地形数据加载失败，请检查连接后重试');
  const raster = await response.json();
  if (!Number.isInteger(raster.width) || !Number.isInteger(raster.height) || typeof raster.data !== 'string')
    throw new Error('地形数据不完整');
  return raster;
}
async function loadRaster(sourceId) {
  if (rasterDefinitions[sourceId]) return;
  let request = terrainRequests.get(sourceId);
  if (!request) {
    request = downloadTerrain(sourceId).then(raster => {
      rasterDefinitions[sourceId] = raster;
    }).finally(() => terrainRequests.delete(sourceId));
    terrainRequests.set(sourceId, request);
  }
  await request;
}
export async function prepareTerrainFields(ids, progress) {
  const sources = [...new Set(ids.map(id => terrainDefinitions[id]?.sourceId).filter(Boolean))];
  // Keep four slots busy without waiting for a whole batch to finish.
  let next = 0, done = 0;
  async function consume() {
    try {
      while (next < sources.length) {
        await loadRaster(sources[next++]);
        progress?.(++done / sources.length);
      }
    } catch (error) {
      next = sources.length;
      throw error;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, sources.length) }, consume));
}
`;
    return source.replace(/export async function prepareTerrainFields\(ids\) \{[^}]+\}\s*/g, '')
      .replace(declaration[0], () => loader)
      .replace('function bytes(encoded) {', 'function bytes(encoded) { if (encoded instanceof Uint8Array) return encoded;')
      .replace('const encoded = rasterDefinitions[sourceId];',
      `const encoded = rasterDefinitions[sourceId];
    if (!encoded) throw new Error('Prepare terrain before sampling ' + id);`);
  }
  return {
    name: 'voyager-runtime-terrain', enforce: 'pre',
    async configResolved(config) {
      pages = emit && config.command === 'build' && config.define?.['import.meta.env.VITE_PUBLIC_SITE'] === JSON.stringify('true');
      if (!pages) return;
      for (const [id, raster] of Object.entries(rasters)) {
        const bytes = packTerrain(raster);
        // Verify the exact browser decoder before shipping any new heights.
        const field = await unpackTerrain(new Response(bytes));
        if (field.width !== raster.width || field.height !== raster.height ||
            !Buffer.from(raster.data, 'base64').equals(field.data) ||
            !Buffer.from(raster.waterMask ?? '', 'base64').equals(field.waterMask ?? new Uint8Array()))
          throw new Error(`Terrain transfer lost data for ${id}`);
        const filename = `terrain/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.bin`;
        packed[id] = filename;
        assets.set(filename, bytes);
      }
    },
    transform(code, id) {
      if (id.split('?')[0].endsWith('/shared/terrain-fields.mjs')) return { code: browserSource(), map: null };
    },
    generateBundle() {
      if (!emit) return;
      for (const [fileName, bytes] of assets) this.emitFile({ type: 'asset', fileName, source: bytes });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0].replace(/^\//, '');
        const bytes = assets.get(pathname);
        if (!bytes) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.end(bytes);
      });
    },
  };
}
