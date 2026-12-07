import { readResponseWithProgress } from './streamProgress';

export interface RomDownloadResult {
  ok: boolean;
  buffer?: ArrayBuffer;
  contentDisposition: string;
  romName: string;
  romExt: string;
}

export async function downloadRomWithProgress(
  url: string,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void
): Promise<RomDownloadResult> {
  if (typeof Worker !== 'undefined') {
    try {
      return await new Promise<RomDownloadResult>((resolve, reject) => {
        const worker = new Worker(new URL('./romDownload.worker.ts', import.meta.url), {
          type: 'module'
        });

        worker.onmessage = (e: MessageEvent<any>) => {
          const msg = e.data;
          if (!msg) return;
          if (msg.type === 'progress') {
            onProgress?.(msg.loaded || 0, msg.total || 0);
          } else if (msg.type === 'done') {
            worker.terminate();
            resolve({
              ok: Boolean(msg.ok),
              buffer: msg.buffer,
              contentDisposition: msg.contentDisposition || '',
              romName: msg.romName || '',
              romExt: msg.romExt || ''
            });
          }
        };

        worker.onerror = (err) => {
          worker.terminate();
          reject(err);
        };

        worker.postMessage({ url, headers });
      });
    } catch (_) {
      // Fallback to main-thread fetch below
    }
  }

  const resp = await fetch(url, { headers });
  if (!resp.ok) {
    return { ok: false, contentDisposition: '', romName: '', romExt: '' };
  }
  const buffer = await readResponseWithProgress(resp, onProgress);
  return {
    ok: true,
    buffer,
    contentDisposition: resp.headers.get('content-disposition') || '',
    romName: resp.headers.get('x-rom-name') || '',
    romExt: resp.headers.get('x-rom-extension') || ''
  };
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}
