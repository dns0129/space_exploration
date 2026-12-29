import * as THREE from "three";
import lowTextureManifest from "../shared/texture-variants.json";
import { SURFACE_MAPS } from "./body-textures";
import { textureWidth } from "./graphics-settings";
import { decodeSurfaceBitmap } from "./surface-bitmap";
import { loadTextureImage } from "./texture-source";
import type { GraphicsSettings } from "./graphics-settings";
import type { BodyId } from "./solar-system";

const lowTextureSources = new Set(lowTextureManifest);
const surfaceMapsByFile = new Map(Object.values(SURFACE_MAPS).map(map => [map.file, map]));
// The website ships dedicated 1K chart discs. Never cache one under
// the key used by a flight or observation, even in the lowest preset.
function chartImage(file: string) {
  return import.meta.env.VITE_PUBLIC_SITE === "true" && file.startsWith("low/") && file.endsWith(".jpg")
    ? `atlas/${file.slice(4, -4)}.webp` : file;
}

const surfaceRetryMs = 20_000;
export const surfaceIdleMs = 60_000;

/** Upload density, height and light as one channel, bottom row first.
 * A full 8192×4096 RGBA canvas and its readback would each cost 128 MiB.
 * Read at most 4 MiB at a time. Native-size maps use a 4 MiB canvas too. */
export async function readTextureChannel(image: HTMLImageElement | HTMLCanvasElement,
    width: number, height: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const rows = Math.min(height, Math.max(1, Math.floor(1_048_576 / width)));
  const canvas = document.createElement("canvas");
  const scaling = image.width !== width || image.height !== height;
  canvas.width = width;
  canvas.height = scaling ? height : rows;
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法准备单通道贴图");
    const data = new Uint8Array(width * height);
    let sliceStart = performance.now();
    // Fractional image transforms can round differently after clipping. Draw
    // a downsampled fallback once, then read it back with the same row bound.
    if (scaling) context.drawImage(image, 0, 0, width, height);
    for (let top = 0; top < height; top += rows) {
      const count = Math.min(rows, height - top);
      if (!scaling) {
        context.clearRect(0, 0, width, count);
        context.drawImage(image, 0, top, width, count, 0, 0, width, count);
      }
      const rgba = context.getImageData(0, scaling ? top : 0, width, count).data;
      for (let row = 0, source = 0; row < count; row++) {
        const start = (height - 1 - top - row) * width;
        for (let x = 0; x < width; x++, source += 4) data[start + x] = rgba[source];
      }
      if (top + count < height && performance.now() - sliceStart >= 12) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        sliceStart = performance.now();
      }
    }
    return data;
  } finally {
    canvas.width = canvas.height = 1;
  }
}

type SurfaceEntry = {
  used: number;
  texture?: THREE.Texture;
  loading?: Promise<void>;
  retryAt?: number;
  deferredUntil?: number;
};

/** Owns scene image textures. The scene detaches materials before releasing their maps. */
export class SceneTextures {
  private readonly loader = new THREE.TextureLoader();
  private readonly resident = new Map<THREE.Texture, boolean>();
  private readonly surfaceMaps = new Map<string, SurfaceEntry>();
  private surfaceRequests = new AbortController();
  private disposed = false;

  constructor(
    private readonly capabilities: THREE.WebGLRenderer["capabilities"],
    private readonly compact: boolean,
    private readonly graphics: () => GraphicsSettings,
    private readonly waitForWork: (file: string, signal?: AbortSignal) => Promise<void>,
  ) {}

  get maximumWidth() {
    return Math.min(this.capabilities.maxTextureSize, textureWidth(this.graphics(), this.compact));
  }

  private anisotropy(sky = false) {
    return Math.min(sky ? 4 : this.graphics().anisotropy, this.capabilities.getMaxAnisotropy());
  }

  updateAnisotropy() {
    const surfaceLevel = this.anisotropy();
    const skyLevel = this.anisotropy(true);
    for (const [texture, sky] of this.resident) {
      const level = sky ? skyLevel : surfaceLevel;
      if (texture.anisotropy === level) continue;
      texture.anisotropy = level;
      texture.needsUpdate = true;
    }
  }

  private lowVariant(file: string) {
    return this.maximumWidth <= 2048 && lowTextureSources.has(file) ? `low/${file}` : file;
  }

  private surfaceFile(file: string) {
    const map = surfaceMapsByFile.get(file);
    const compact = this.compact || (map && this.maximumWidth < map.width);
    return this.lowVariant(compact && map?.compactFile ? map.compactFile : file);
  }

  atlasMap(id: BodyId) {
    const map = SURFACE_MAPS[id];
    if (!map) return;
    const compact = map.compactFile ?? map.file;
    const file = lowTextureSources.has(compact) ? chartImage(`low/${compact}`) : compact;
    return { file, key: this.surfaceFile(map.file) === file ? map.file : `atlas/${file}` };
  }

  private assertOpen() {
    if (this.disposed) throw new Error("场景已关闭");
  }

  private loadImage(file: string, signal?: AbortSignal) {
    if (file.startsWith("atlas/")) {
      return loadTextureImage(this.loader, file, signal).catch(() => {
        signal?.throwIfAborted();
        this.assertOpen();
        return loadTextureImage(this.loader, `low/${file.slice(6, -5)}.jpg`, signal);
      });
    }
    const width = surfaceMapsByFile.get(file)?.width;
    // Earth channels, panoramas, resized images and atlas discs retain
    // their original orientation and HTML image processing.
    const native = width === 8192 && this.maximumWidth >= width && typeof createImageBitmap === "function";
    return loadTextureImage(this.loader, file, signal, native ? async source => {
      await this.waitForWork(file, signal);
      this.assertOpen();
      signal?.throwIfAborted();
      return decodeSurfaceBitmap(source, width, signal);
    } : undefined);
  }

  private async decode(file: string, signal?: AbortSignal) {
    this.assertOpen();
    signal?.throwIfAborted();
    // TextureLoader cannot cancel an in-flight image. Let the next quality
    // start immediately and dispose late responses before decode or upload.
    const imageRequest = this.loadImage(file, signal);
    const texture = signal ? await new Promise<THREE.Texture>((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      imageRequest.then(map => {
        signal.removeEventListener("abort", cancel);
        if (signal.aborted) map.dispose();
        else resolve(map);
      }, error => {
        signal.removeEventListener("abort", cancel);
        reject(error);
      });
    }) : await imageRequest;
    try {
      signal?.throwIfAborted();
      await this.waitForWork(file, signal);
      this.assertOpen();
      signal?.throwIfAborted();
      const image = texture.image as HTMLImageElement;
      await image.decode?.().catch(() => undefined);
      signal?.throwIfAborted();
      await this.waitForWork(file, signal);
      this.assertOpen();
      signal?.throwIfAborted();
      return texture;
    } catch (error) {
      texture.dispose();
      throw error;
    }
  }

  private async prepare(file: string, { sky = false, monochrome = false, smooth = false } = {}, signal?: AbortSignal) {
    let texture = await this.decode(file, signal);
    try {
      this.assertOpen();
      signal?.throwIfAborted();
      const image = texture.image as HTMLImageElement;
      const width = Math.min(image.width, this.maximumWidth);
      const height = Math.max(1, Math.round(image.height * width / image.width));
      if (monochrome) {
        const data = await readTextureChannel(image, width, height, signal);
        this.assertOpen();
        signal?.throwIfAborted();
        texture.dispose();
        texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
      } else if (width < image.width) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        if (smooth) context.imageSmoothingQuality = "high";
        context.drawImage(image, 0, 0, width, height);
        texture.image = canvas;
      }
      if (!monochrome) texture.colorSpace = THREE.SRGBColorSpace;
      if (!sky) texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = this.anisotropy(sky);
      texture.name = file;
      texture.needsUpdate = true;
      this.resident.set(texture, sky);
      return texture;
    } catch (error) {
      texture.dispose();
      throw error;
    }
  }

  loadSky(file: string) {
    return this.prepare(file, { sky: true, smooth: true });
  }

  loadEarth(file: string, monochrome = false, signal?: AbortSignal) {
    return this.prepare(this.lowVariant(file), { monochrome }, signal);
  }

  /** The chart's small Earth disc only needs daylight and clouds. Composite
   * the two compact sources once, before either is submitted to WebGL. */
  async loadEarthPreview() {
    const sources = await Promise.allSettled([
      this.decode(chartImage("low/earth-day.jpg")), this.decode(chartImage("low/earth-clouds-4k.jpg")),
    ]);
    try {
      this.assertOpen();
      const image = (source: typeof sources[number]) => {
        if (source.status === "rejected") throw source.reason;
        return source.value.image as HTMLImageElement;
      };
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(1024, this.maximumWidth);
      canvas.height = canvas.width / 2;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("地球星图纹理无法初始化");
      context.drawImage(image(sources[0]), 0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = "screen";
      context.globalAlpha = 0.78;
      context.drawImage(image(sources[1]), 0, 0, canvas.width, canvas.height);
      const texture = new THREE.CanvasTexture(canvas);
      texture.name = "earth-chart";
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      this.resident.set(texture, false);
      return texture;
    } finally {
      for (const source of sources) if (source.status === "fulfilled") source.value.dispose();
    }
  }

  private async loadSurface(file: string, signal: AbortSignal) {
    const primary = this.surfaceFile(file);
    try {
      return await this.prepare(primary, { smooth: true }, signal);
    } catch (error) {
      const compact = surfaceMapsByFile.get(file)?.compactFile;
      const fallback = compact && this.lowVariant(compact);
      if (!fallback || fallback === primary || this.disposed || signal.aborted) throw error;
      await this.waitForWork(primary, signal);
      return this.prepare(fallback, { smooth: true }, signal);
    }
  }

  surface(key: string | undefined) {
    return key === undefined ? undefined : this.surfaceMaps.get(key)?.texture;
  }

  requestSurface(key: string, file: string, onReady: () => void, retry = false, foreground = false): SurfaceEntry {
    const now = performance.now();
    let entry = this.surfaceMaps.get(key);
    if (!entry) this.surfaceMaps.set(key, entry = { used: now });
    entry.used = now;
    if (entry.texture || entry.loading || (!retry && (now < (entry.retryAt ?? 0)
      || (!foreground && now < (entry.deferredUntil ?? 0))))) return entry;
    const requested = entry;
    requested.deferredUntil = undefined;
    requested.loading = this.loadSurface(file, this.surfaceRequests.signal).then(texture => {
      if (this.surfaceMaps.get(key) !== requested) {
        this.release(texture);
        return;
      }
      requested.texture = texture;
      requested.retryAt = undefined;
      requested.used = performance.now(); // Network time does not count as idle time.
      onReady();
    }).catch(() => {
      if (this.surfaceMaps.get(key) !== requested) return;
      requested.retryAt = performance.now() + surfaceRetryMs;
      console.warn(`Surface map ${file} unavailable; keeping the procedural surface.`);
    }).finally(() => { requested.loading = undefined; });
    return entry;
  }

  /** Only for an unbound response that no active selection requested. */
  dropLateLargeSurface(key: string) {
    const texture = this.surface(key);
    if (!texture || texture.image.width <= 4096) return false;
    this.surfaceMaps.delete(key);
    this.release(texture);
    return true;
  }

  private bytes(texture: THREE.Texture) {
    const { width = 1, height = 1 } = texture.image ?? {};
    return width * height * (texture.format === THREE.RedFormat ? 1 : 4)
      * (texture.generateMipmaps ? 4 / 3 : 1);
  }

  trimSurfaceMaps(budget: number, pinned: ReadonlySet<string | undefined>, mode: "atlas" | "flight" | "observation",
    detach: (texture: THREE.Texture) => void) {
    const now = performance.now();
    let used = 0;
    for (const texture of this.resident.keys()) used += this.bytes(texture);
    const entries = [...this.surfaceMaps].filter(([, entry]) => entry.texture);
    // An 8K RGBA surface with mipmaps needs ~171 MiB before counting its
    // decoded image. Keep an immediate backtrack warm in observation mode,
    // reserving space for a pending selection before decoding the next one.
    let large: Set<string> | undefined;
    if (mode === "observation" && this.maximumWidth > 4096) {
      large = new Set();
      for (const [key, entry] of entries)
        if (entry.texture!.image?.width > 4096) large.add(key);
      for (const key of pinned)
        if (key && !this.surface(key) && (surfaceMapsByFile.get(key)?.width ?? 0) > 4096 &&
            this.surfaceFile(key) === key) large.add(key);
    }
    if (used > budget || (large && large.size > 2)) entries.sort((a, b) => a[1].used - b[1].used);
    let count = entries.length;
    for (const [key, entry] of entries) {
      const excess = large && large.size > 2 && large.has(key);
      if (pinned.has(key) || (!excess && used <= budget && now - entry.used < surfaceIdleMs)) continue;
      large?.delete(key);
      const texture = entry.texture!;
      detach(texture);
      used -= this.bytes(texture);
      count--;
      this.release(texture);
      entry.texture = undefined;
      // Defer background streaming to avoid churn under memory pressure.
      // The current body and destination may need this image immediately.
      entry.deferredUntil = mode === "atlas" || key.startsWith("atlas/") ? undefined : now + surfaceRetryMs;
    }
    return { used, count };
  }

  clearSurfaceMaps() {
    this.surfaceRequests.abort();
    this.surfaceRequests = new AbortController();
    for (const entry of this.surfaceMaps.values()) if (entry.texture) this.release(entry.texture);
    this.surfaceMaps.clear();
  }

  release(texture: THREE.Texture) {
    if (this.resident.delete(texture)) texture.dispose();
  }

  dispose() {
    this.disposed = true;
    this.surfaceRequests.abort();
    this.surfaceMaps.clear();
    for (const texture of this.resident.keys()) texture.dispose();
    this.resident.clear();
  }
}
