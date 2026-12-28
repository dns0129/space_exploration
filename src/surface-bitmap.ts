import { Texture } from "three";

// WebGL ignores UNPACK_FLIP_Y_WEBGL for ImageBitmap. Check the actual Blob
// path once before using it for an equirectangular map. Some browsers accept
// the option but leave the northern and southern hemispheres reversed.
const options: ImageBitmapOptions = {
  imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
};
let orientation: Promise<boolean> | undefined;
async function supportsFlippedPixels() {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 2;
  const ctx = probe.getContext("2d");
  if (!ctx) return false;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 1, 1);
  const blob = await new Promise<Blob | null>(resolve => probe.toBlob(resolve));
  if (!blob) return false;
  const sample = await createImageBitmap(blob, options);
  try {
    ctx.clearRect(0, 0, 1, 2);
    ctx.drawImage(sample, 0, 0);
    const pixels = ctx.getImageData(0, 0, 1, 2).data;
    return pixels[3] === 0 && pixels[7] === 255;
  } finally { sample.close(); }
}

/** Only for native-size, opaque RGB surfaces. Keep the pixels for later
 * anisotropy changes, then close on disposal, including cancelled uploads. */
export async function decodeSurfaceBitmap(source: Blob, width: number, signal?: AbortSignal) {
  if (typeof createImageBitmap !== "function" || source.type !== "image/jpeg") return;
  if (!await (orientation ??= supportsFlippedPixels().catch(() => false))) return;
  signal?.throwIfAborted();
  const bitmap = await createImageBitmap(source, options).catch(() => undefined);
  if (!bitmap) return;
  if (signal?.aborted || bitmap.width !== width || bitmap.height * 2 !== width) {
    bitmap.close();
    signal?.throwIfAborted();
    return;
  }
  const texture = new Texture(bitmap);
  texture.flipY = false;
  const close = () => {
    texture.removeEventListener("dispose", close);
    bitmap.close();
  };
  texture.addEventListener("dispose", close);
  return texture;
}
