// This function is also used verbatim by the Pages build. The original JSON
// route remains available for browsers without streaming decompression.
export async function unpackTerrain(response) {
  if (!response.ok || !response.body) throw new Error('地形包下载失败');
  const stream = response.body.pipeThrough(new DecompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  const header = new DataView(buffer);
  const width = header.getUint16(0), height = header.getUint16(2);
  const length = width * height;
  const maskBytes = buffer.byteLength - 4 - length;
  if (!length || (maskBytes !== 0 && maskBytes !== Math.ceil(length / 8)))
    throw new Error('地形包长度不符');
  const data = new Uint8Array(buffer, 4, length);
  for (let i = 1; i < length; i++) data[i] += data[i - 1];
  return { width, height, data, waterMask: maskBytes ? new Uint8Array(buffer, 4 + length) : undefined };
}
