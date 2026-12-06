export type ClipQualityPreset = 'compact' | 'balanced' | 'high';

export const CLIP_QUALITY_CONFIG: Record<
  ClipQualityPreset,
  { label: string; fps: number; videoBitsPerSecond: number; hint: string }
> = {
  compact: { label: 'Compact', fps: 30, videoBitsPerSecond: 2_000_000, hint: '30fps · 2 Mbps' },
  balanced: { label: 'Balanced', fps: 60, videoBitsPerSecond: 3_500_000, hint: '60fps · 3.5 Mbps' },
  high: { label: 'High', fps: 60, videoBitsPerSecond: 6_000_000, hint: '60fps · 6 Mbps' }
};

export interface ClipRecordingResult {
  blob: Blob | null;
  ext: 'webm' | 'mp4';
  durationMs: number;
}

function findActiveCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const byId =
    (document.getElementById('retrokit-canvas') as HTMLCanvasElement | null) ||
    (document.getElementById('canvas') as HTMLCanvasElement | null);
  if (byId && byId.width > 0 && byId.height > 0) return byId;

  const ruffle = document.querySelector('ruffle-player') as any;
  const ruffleCanvas = ruffle?.shadowRoot?.querySelector?.('canvas') as HTMLCanvasElement | null;
  if (ruffleCanvas && ruffleCanvas.width > 0 && ruffleCanvas.height > 0) return ruffleCanvas;

  let best: HTMLCanvasElement | null = null;
  let bestArea = 0;
  document.querySelectorAll('canvas').forEach((c) => {
    const area = (c.width || 0) * (c.height || 0);
    if (area > bestArea) {
      bestArea = area;
      best = c;
    }
  });
  return best || byId;
}

function pickSupportedMimeType(): { mimeType: string; ext: 'webm' | 'mp4' } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }

  const candidates: Array<{ mimeType: string; ext: 'webm' | 'mp4' }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' }
  ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function tapEmulatorAudio(emu: any): { tracks: MediaStreamTrack[]; cleanup: () => void } | null {
  try {
    const emuCtx: AudioContext | undefined = emu?.audio?.getAudioContext?.() || emu?._audioCtx;
    const registry: Map<AudioContext, { ctx: AudioContext; gain: GainNode }> | undefined =
      (globalThis as any).__retrokitMasterGains;

    let targetCtx: AudioContext | undefined;
    let targetGain: GainNode | undefined;

    if (registry && typeof registry.values === 'function') {
      const entries = Array.from(registry.values()).filter(
        (e) => e?.ctx && e?.gain && typeof e.ctx.createMediaStreamDestination === 'function'
      );
      const preferred =
        entries.find((e) => e.ctx !== emuCtx && e.ctx.state === 'running') ||
        entries.find((e) => e.ctx !== emuCtx) ||
        entries.find((e) => e.ctx.state === 'running') ||
        entries[entries.length - 1];

      if (preferred) {
        targetCtx = preferred.ctx;
        targetGain = preferred.gain;
      }
    }

    if (!targetCtx || !targetGain) {
      targetCtx = emuCtx;
      targetGain = emu?.audio?._masterGain;
    }

    if (!targetCtx || !targetGain || typeof targetCtx.createMediaStreamDestination !== 'function') {
      return null;
    }
    if (targetCtx.state === 'suspended') {
      targetCtx.resume().catch(() => {});
    }
    const dest = targetCtx.createMediaStreamDestination();
    targetGain.connect(dest);
    const connectedGain = targetGain;
    return {
      tracks: dest.stream.getAudioTracks(),
      cleanup: () => {
        try {
          connectedGain.disconnect(dest);
        } catch (_) {}
      }
    };
  } catch (_) {
    return null;
  }
}

export class ClipRecorder {
  private static recorder: MediaRecorder | null = null;
  private static chunks: BlobPart[] = [];
  private static startedAt = 0;
  private static activeExt: 'webm' | 'mp4' = 'webm';
  private static activeMime = 'video/webm';
  private static cleanupFns: Array<() => void> = [];
  private static stopPromise: Promise<ClipRecordingResult | null> | null = null;

  public static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  public static isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  public static getElapsedMs(): number {
    return this.isRecording() ? Math.max(0, Date.now() - this.startedAt) : 0;
  }

  public static getNextFormat(): { mimeType: string; ext: 'webm' | 'mp4' } {
    return pickSupportedMimeType();
  }

  public static start(
    emu: any,
    opts?: { preset?: ClipQualityPreset; onChunk?: (chunk: Blob) => void }
  ): { ok: boolean; hasAudio: boolean; ext: 'webm' | 'mp4'; error?: string } {
    const presetCfg = CLIP_QUALITY_CONFIG[opts?.preset || 'balanced'];
    const { mimeType, ext } = pickSupportedMimeType();

    if (this.isRecording()) {
      return { ok: false, hasAudio: false, ext, error: 'Recording already in progress' };
    }
    if (!this.isSupported()) {
      return { ok: false, hasAudio: false, ext, error: 'Browser does not support MediaRecorder canvas capture' };
    }

    const canvas = findActiveCanvas();
    if (!canvas) {
      return { ok: false, hasAudio: false, ext, error: 'Emulation canvas not ready' };
    }

    try {
      const videoStream = canvas.captureStream(presetCfg.fps);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      const cleanupList: Array<() => void> = [
        () => {
          videoStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch (_) {}
          });
        }
      ];

      const audioTap = tapEmulatorAudio(emu);
      const hasAudio = Boolean(audioTap && audioTap.tracks.length > 0);
      if (audioTap) {
        tracks.push(...audioTap.tracks);
        cleanupList.push(audioTap.cleanup);
      }

      const combinedStream = new MediaStream(tracks);
      const options: MediaRecorderOptions = { videoBitsPerSecond: presetCfg.videoBitsPerSecond };
      if (mimeType) options.mimeType = mimeType;

      const recorder = new MediaRecorder(combinedStream, options);
      this.chunks = [];
      this.activeExt = ext;
      this.activeMime = mimeType || `video/${ext}`;
      this.cleanupFns = cleanupList;
      this.startedAt = Date.now();
      this.recorder = recorder;

      const onChunk = opts?.onChunk;
      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data && e.data.size > 0) {
          if (onChunk) {
            onChunk(e.data);
          } else {
            this.chunks.push(e.data);
          }
        }
      };

      recorder.start(2000);
      return { ok: true, hasAudio, ext };
    } catch (err: any) {
      this.runCleanups();
      this.recorder = null;
      return { ok: false, hasAudio: false, ext, error: err?.message || 'Failed to start clip recording' };
    }
  }

  public static async stop(): Promise<ClipRecordingResult | null> {
    if (this.stopPromise) return this.stopPromise;
    const rec = this.recorder;
    if (!rec || rec.state === 'inactive') {
      this.runCleanups();
      this.recorder = null;
      return null;
    }

    this.stopPromise = new Promise<ClipRecordingResult | null>((resolve) => {
      const durationMs = Math.max(0, Date.now() - this.startedAt);
      const ext = this.activeExt;
      const mime = this.activeMime;

      rec.onstop = () => {
        const blob = this.chunks.length > 0 ? new Blob(this.chunks, { type: mime }) : null;
        this.chunks = [];
        this.recorder = null;
        this.runCleanups();
        this.stopPromise = null;
        resolve({ blob, ext, durationMs });
      };

      rec.onerror = () => {
        this.chunks = [];
        this.recorder = null;
        this.runCleanups();
        this.stopPromise = null;
        resolve(null);
      };

      try {
        rec.stop();
      } catch (_) {
        this.chunks = [];
        this.recorder = null;
        this.runCleanups();
        this.stopPromise = null;
        resolve(null);
      }
    });

    return this.stopPromise;
  }

  private static runCleanups(): void {
    const fns = this.cleanupFns;
    this.cleanupFns = [];
    for (const fn of fns) {
      try {
        fn();
      } catch (_) {}
    }
  }
}
