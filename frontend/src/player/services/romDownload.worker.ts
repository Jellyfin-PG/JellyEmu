/// <reference lib="webworker" />

interface DownloadRequest {
  url: string;
  headers: Record<string, string>;
}

const RANGE_THRESHOLD_BYTES = 32 * 1024 * 1024; // 32 MB
const RANGE_WORKERS = 4;

async function readStreamWithProgress(
  resp: Response,
  total: number,
  onDelta: (bytes: number) => void
): Promise<Uint8Array> {
  if (!resp.body) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    onDelta(buf.byteLength);
    return buf;
  }

  const reader = resp.body.getReader();
  if (total > 0) {
    const out = new Uint8Array(total);
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (offset + value.byteLength <= out.byteLength) {
          out.set(value, offset);
          offset += value.byteLength;
        } else {
          // Fallback if server returned more bytes than Content-Length
          const expanded = new Uint8Array(offset + value.byteLength);
          expanded.set(out.subarray(0, offset));
          expanded.set(value, offset);
          return expanded;
        }
        onDelta(value.byteLength);
      }
    }
    return offset === out.byteLength ? out : out.subarray(0, offset);
  }

  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      loaded += value.byteLength;
      onDelta(value.byteLength);
    }
  }
  const merged = new Uint8Array(loaded);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.byteLength;
  }
  return merged;
}

self.onmessage = async (event: MessageEvent<DownloadRequest>) => {
  const { url: rawUrl, headers } = event.data;
  let safeUrl: string;
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin !== self.location.origin || (resolved.protocol !== 'http:' && resolved.protocol !== 'https:')) {
      throw new Error('Disallowed ROM URL origin');
    }
    safeUrl = resolved.toString();
  } catch {
    (self as DedicatedWorkerGlobalScope).postMessage({ type: 'done', ok: false, status: 400 });
    return;
  }
  const url = safeUrl;
  try {
    let total = 0;
    let acceptRanges = false;
    let contentDisposition = '';
    let romName = '';
    let romExt = '';

    try {
      const headResp = await fetch(url, { method: 'HEAD', headers });
      if (headResp.ok) {
        total = Number(headResp.headers.get('content-length') || 0);
        acceptRanges = (headResp.headers.get('accept-ranges') || '').toLowerCase().includes('bytes');
        contentDisposition = headResp.headers.get('content-disposition') || '';
        romName = headResp.headers.get('x-rom-name') || '';
        romExt = headResp.headers.get('x-rom-extension') || '';
      }
    } catch (_) {}

    let loaded = 0;
    let lastReport = 0;
    const report = (delta: number, force = false) => {
      loaded += delta;
      const now = Date.now();
      if (force || now - lastReport >= 100) {
        lastReport = now;
        (self as DedicatedWorkerGlobalScope).postMessage({ type: 'progress', loaded, total });
      }
    };

    if (acceptRanges && total >= RANGE_THRESHOLD_BYTES) {
      try {
        const out = new Uint8Array(total);
        const chunkSize = Math.ceil(total / RANGE_WORKERS);
        const tasks: Array<Promise<void>> = [];

        for (let i = 0; i < RANGE_WORKERS; i++) {
          const start = i * chunkSize;
          if (start >= total) break;
          const end = Math.min(total - 1, start + chunkSize - 1);
          tasks.push(
            (async () => {
              const r = await fetch(url, {
                headers: { ...headers, Range: `bytes=${start}-${end}` }
              });
              if (r.status !== 206) {
                throw new Error(`Expected 206 Partial Content, got ${r.status}`);
              }
              if (!r.body) {
                const buf = new Uint8Array(await r.arrayBuffer());
                out.set(buf, start);
                report(buf.byteLength);
                return;
              }
              const reader = r.body.getReader();
              let offset = start;
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                  out.set(value, offset);
                  offset += value.byteLength;
                  report(value.byteLength);
                }
              }
            })()
          );
        }

        await Promise.all(tasks);
        report(0, true);
        const buffer = out.buffer;
        (self as DedicatedWorkerGlobalScope).postMessage(
          { type: 'done', ok: true, buffer, contentDisposition, romName, romExt },
          [buffer]
        );
        return;
      } catch (_) {
        loaded = 0;
      }
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      (self as DedicatedWorkerGlobalScope).postMessage({ type: 'done', ok: false, status: resp.status });
      return;
    }

    total = Number(resp.headers.get('content-length') || total || 0);
    contentDisposition = resp.headers.get('content-disposition') || contentDisposition;
    romName = resp.headers.get('x-rom-name') || romName;
    romExt = resp.headers.get('x-rom-extension') || romExt;

    const bytes = await readStreamWithProgress(resp, total, (d) => report(d));
    report(0, true);

    const transferable = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;

    (self as DedicatedWorkerGlobalScope).postMessage(
      { type: 'done', ok: true, buffer: transferable, contentDisposition, romName, romExt },
      [transferable]
    );
  } catch (err: any) {
    (self as DedicatedWorkerGlobalScope).postMessage({
      type: 'done',
      ok: false,
      error: err?.message || 'ROM download failed'
    });
  }
};
