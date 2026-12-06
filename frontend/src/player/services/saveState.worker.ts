/// <reference lib="webworker" />

interface SaveWorkerRequest {
  op: 'compress' | 'decompress';
  buffer: ArrayBuffer;
}

self.onmessage = async (event: MessageEvent<SaveWorkerRequest>) => {
  const { op, buffer } = event.data;
  const input = new Uint8Array(buffer);

  try {
    if (op === 'compress') {
      if (typeof CompressionStream === 'undefined' || input.byteLength < 256) {
        (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, buffer }, [buffer]);
        return;
      }
      const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
      const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
      const out = compressed.byteLength > 0 && compressed.byteLength < input.byteLength ? compressed : input;
      const outBuf =
        out.byteOffset === 0 && out.byteLength === out.buffer.byteLength ? out.buffer : out.slice().buffer;
      (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, buffer: outBuf }, [outBuf]);
      return;
    }

    if (
      input.byteLength < 2 ||
      input[0] !== 0x1f ||
      input[1] !== 0x8b ||
      typeof DecompressionStream === 'undefined'
    ) {
      (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, buffer }, [buffer]);
      return;
    }

    const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream('gzip'));
    const decompressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const outBuf =
      decompressed.byteOffset === 0 && decompressed.byteLength === decompressed.buffer.byteLength
        ? decompressed.buffer
        : decompressed.slice().buffer;
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, buffer: outBuf }, [outBuf]);
  } catch (_) {
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: false, buffer }, [buffer]);
  }
};
