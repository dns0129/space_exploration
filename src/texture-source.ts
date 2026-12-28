import type { Texture, TextureLoader } from "three";

/** The single-file exporter substitutes the embedded image block for this
 * network source. Both paths share the same decoder and disposal rules. */
export async function loadTextureImage(loader: TextureLoader, file: string, signal?: AbortSignal,
    decode?: (source: Blob) => Promise<Texture | undefined>) {
  const url = `${import.meta.env.BASE_URL}textures/${file}`;
  if (!decode || location.protocol === "file:") return loader.loadAsync(url);

  // Fetching the compressed image lets the owner release the decoded pixels
  // when leaving a planet. An <img> may outlive its WebGL allocation.
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Texture ${file}: HTTP ${response.status}`);
  const source = await response.blob();
  signal?.throwIfAborted();
  const texture = await decode(source);
  if (texture) return texture;
  signal?.throwIfAborted();
  // Unsupported decoder or file. Reuse the response even with a cold cache.
  try {
    const local = URL.createObjectURL(source);
    try { return await loader.loadAsync(local); }
    finally { URL.revokeObjectURL(local); }
  } catch {
    signal?.throwIfAborted();
    return loader.loadAsync(url);
  }
}
