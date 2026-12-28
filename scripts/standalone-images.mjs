// The exporter embeds these two functions in the HTML. Keep them independent
// of Node and of module bindings. Each script element owns one source for the
// lifetime of its document, across scene disposal, retries and BFCache visits.
export function prepareInlineImage(block) {
  if (!block || typeof Uint8Array.fromBase64 !== "function" ||
      typeof URL.createObjectURL !== "function" || typeof Blob !== "function") return;
  const uri = block.textContent;
  const prefix = /^data:(image\/(?:png|jpeg));base64,/.exec(uri);
  if (!prefix) return;
  try {
    const data = Uint8Array.fromBase64(uri.slice(prefix[0].length));
    const image = new Blob([data], { type: prefix[1] });
    const url = URL.createObjectURL(image);
    block.textContent = url;
    block.voyagerImage = image;
  } catch { /* Older browsers and restricted contexts can still use the data URI. */ }
}

export async function loadInlineImage(loader, block, file, decode, signal) {
  signal?.throwIfAborted();
  const uri = block?.textContent;
  if (!uri) throw new Error("离线贴图缺失 " + file);
  const image = block.voyagerImage;
  if (!image) return loader.loadAsync(uri);
  if (decode) {
    const texture = await decode(image);
    if (texture) return texture;
    signal?.throwIfAborted();
  }
  try {
    return await loader.loadAsync(block.textContent);
  } catch {
    signal?.throwIfAborted();
    // Some viewers can mint blob URLs but block image loads from them.
    // Restore this one file, leaving the other images compact.
    if (block.voyagerImage === image) {
      // Simultaneous consumers need distinct Three textures, but a single
      // recovery read is enough even for an 8K image.
      const recovery = block.voyagerRecovery ??= new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reader.onabort = () => reject(reader.error ?? new Error(file));
        reader.readAsDataURL(image);
      });
      try {
        const data = await recovery;
        if (block.voyagerImage === image) {
          block.textContent = data;
          delete block.voyagerImage;
          URL.revokeObjectURL(uri);
        }
      } finally {
        if (block.voyagerRecovery === recovery) delete block.voyagerRecovery;
      }
    }
    // A quality switch can retire one caller while the others are still
    // sharing a recovery read. Only active callers need the second decode.
    signal?.throwIfAborted();
    return loader.loadAsync(block.textContent);
  }
}
