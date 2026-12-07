/** Read a response while reporting bytes received, including unknown-length streams. */
export async function readResponseWithProgress(response: Response, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  const size = Number(response.headers.get('content-length'));
  const total = Number.isSafeInteger(size) && size > 0 ? size : 0;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onProgress?.(buffer.byteLength, total || buffer.byteLength);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value?.byteLength) {
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.(loaded, total);
    }
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  onProgress?.(loaded, total || loaded);
  return bytes.buffer;
}

/** Track all files without reporting a misleading percentage when a size is unknown. */
export function aggregateProgress(files: Array<{ key: string; size: number }>, onProgress: (loaded: number, total: number) => void) {
  const parts = new Map(files.map(({ key, size }) => [key, { loaded: 0, total: Number.isSafeInteger(size) && size > 0 ? size : 0 }]));
  return (key: string, loaded: number, total: number) => {
    const part = parts.get(key);
    if (!part) return;
    part.loaded = Math.max(0, loaded);
    if (Number.isSafeInteger(total) && total > 0) part.total = total;
    const values = [...parts.values()];
    const sum = values.reduce((n, value) => n + value.loaded, 0);
    const totalSize = values.every(value => value.total > 0) ? values.reduce((n, value) => n + value.total, 0) : 0;
    onProgress(sum, totalSize);
  };
}
