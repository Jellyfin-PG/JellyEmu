import React, { useEffect, useRef, useState } from 'react';
import { PlayerBridge } from '../services/playerBridge';
import { PlayerSessionTracker } from '../services/playerSession';
import { RetroAchievementsService } from '../services/retroAchievementsService';
import { PlayerInitialData } from '../../types/player';

interface PlayerDebugOverlayProps {
  initialData: PlayerInitialData;
}

interface DebugSnapshot {
  core: string;
  platform: string;
  execMode: string;
  coi: boolean;
  wasmHeapMb: string;
  jsHeapMb: string;
  audioState: string;
  audioRate: string;
  biosCount: number;
  biosNames: string;
  sramAutosave: boolean;
  activeSlot: number;
  playtimeSec: number;
  gamepads: number;
  raStatus: string;
}

export const PlayerDebugOverlay: React.FC<PlayerDebugOverlayProps> = ({ initialData }) => {
  const [enabled, setEnabled] = useState<boolean>(() => {
    const stored = localStorage.getItem('jellyemu:debug-overlay');
    const initial = stored !== null ? stored : (initialData.showDebugOverlay || '0');
    return initial === '1' || initial === 'true';
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const memHistoryRef = useRef<number[]>([]);
  const prevSnapRef = useRef<DebugSnapshot | null>(null);
  const prevScaleMaxRef = useRef<number>(128);
  const [memScaleMaxMb, setMemScaleMaxMb] = useState<number>(128);
  const [coreMd5, setCoreMd5] = useState<string>('—');

  const [snap, setSnap] = useState<DebugSnapshot>({
    core: initialData.core || 'unknown',
    platform: initialData.platformTag || 'unknown',
    execMode: 'Detecting…',
    coi: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
    wasmHeapMb: '—',
    jsHeapMb: '—',
    audioState: '—',
    audioRate: '—',
    biosCount: 0,
    biosNames: 'None',
    sramAutosave: PlayerBridge.isSramAutosaveEnabled(),
    activeSlot: initialData.activeSlot || 1,
    playtimeSec: 0,
    gamepads: 0,
    raStatus: 'Off',
  });

  useEffect(() => {
    const handleChange = (e: CustomEvent<{ mode: string }>) => {
      if (e.detail?.mode !== undefined) {
        const val = String(e.detail.mode);
        localStorage.setItem('jellyemu:debug-overlay', val);
        setEnabled(val === '1' || val === 'true');
      }
    };
    window.addEventListener('jellyemu:debug-overlay-changed' as any, handleChange);
    return () => {
      window.removeEventListener('jellyemu:debug-overlay-changed' as any, handleChange);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const coreId = (PlayerBridge.getConfig()?.core || initialData.core || '').trim();
    if (!coreId || coreId === 'streamu') {
      setCoreMd5('—');
      return;
    }
    let cancelled = false;
    const fetchHash = async () => {
      try {
        const resp = await fetch(PlayerBridge.getUrl(`/jellyemu/data/cores/${encodeURIComponent(coreId)}/hash`), {
          headers: PlayerBridge.getAuthHeaders()
        });
        if (!resp.ok || cancelled) return;
        const data = await resp.json();
        if (!cancelled) {
          setCoreMd5(typeof data?.md5 === 'string' && data.md5 ? data.md5 : '—');
        }
      } catch {
        if (!cancelled) setCoreMd5('—');
      }
    };
    void fetchHash();
    const retryId = window.setTimeout(fetchHash, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(retryId);
    };
  }, [enabled, initialData.core]);

  useEffect(() => {
    if (!enabled) return;

    const sample = () => {
      const emu = PlayerBridge.getEngine() as any;
      const cfg = PlayerBridge.getConfig() || initialData;
      const adapter = emu?._adapter;
      const mod = adapter?._module || (window as any).Module;

      const isWorker = Boolean(adapter?._worker || emu?._options?.useWorker);
      const execMode = isWorker
        ? 'Worker'
        : emu
          ? 'Main Thread'
          : cfg.core === 'streamu'
            ? 'WebRTC'
            : 'Booting';

      let wasmHeapMb = '—';
      const heapBytes = mod?.HEAPU8?.byteLength;
      const coreRamBytes = typeof adapter?.rawGetMemorySize === 'function' ? adapter.rawGetMemorySize() : 0;
      if (typeof heapBytes === 'number' && heapBytes > 0) {
        wasmHeapMb = `${(heapBytes / (1024 * 1024)).toFixed(1)} MB`;
      } else if (typeof coreRamBytes === 'number' && coreRamBytes > 0) {
        wasmHeapMb = `${(coreRamBytes / (1024 * 1024)).toFixed(1)} MB RAM`;
      } else if (isWorker) {
        wasmHeapMb = 'In Worker';
      }

      let jsHeapMb = '—';
      let usedJsMb = 0;
      const perfMem = (performance as any).memory;
      if (perfMem?.usedJSHeapSize) {
        usedJsMb = perfMem.usedJSHeapSize / (1024 * 1024);
        jsHeapMb = `${usedJsMb.toFixed(1)} MB`;
      }

      // Record memory sample & render live memory history graph
      const sampleMb = usedJsMb > 0 ? usedJsMb : (typeof heapBytes === 'number' && heapBytes > 0 ? heapBytes / (1024 * 1024) : 0);
      if (sampleMb > 0) {
        const hist = memHistoryRef.current;
        hist.push(sampleMb);
        if (hist.length > 60) hist.shift();

        const peak = Math.max(...hist);
        const scaleMax = Math.max(64, Math.ceil((peak * 1.2) / 32) * 32);
        if (scaleMax !== prevScaleMaxRef.current) {
          prevScaleMaxRef.current = scaleMax;
          setMemScaleMaxMb(scaleMax);
        }

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(0, h * 0.5);
          ctx.lineTo(w, h * 0.5);
          ctx.stroke();
          ctx.setLineDash([]);

          if (hist.length > 1) {
            ctx.beginPath();
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 1.5;
            for (let i = 0; i < hist.length; i++) {
              const x = (i / 59) * w;
              const y = Math.max(1, Math.min(h - 1, h - (hist[i] / scaleMax) * h));
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();

            // Subtle fill under curve
            ctx.lineTo(((hist.length - 1) / 59) * w, h);
            ctx.lineTo(0, h);
            ctx.closePath();
            ctx.fillStyle = 'rgba(52, 211, 153, 0.12)';
            ctx.fill();
          }
        }
      }

      const audioCtx: AudioContext | undefined =
        emu?.audio?._ctx || (window as any).__retrokitAudioCtx;
      const audioState = audioCtx?.state || '—';
      const audioRate = audioCtx?.sampleRate ? `${audioCtx.sampleRate} Hz` : '—';

      const biosUrls = (cfg.biosUrls || []).filter(Boolean);
      const biosNames = biosUrls.length > 0
        ? biosUrls.map((u) => u.split('?')[0].split('/').pop() || u).join(', ')
        : 'None';

      let pads = 0;
      if (navigator.getGamepads) {
        const rawPads = navigator.getGamepads();
        for (let i = 0; i < rawPads.length; i++) {
          if (rawPads[i]) pads++;
        }
      }
      const ra = RetroAchievementsService.getState();
      const raStatus = ra.hasAchievements
        ? `${ra.numUnlocked}/${ra.numTotal}`
        : 'Inactive';

      const nextSnap: DebugSnapshot = {
        core: cfg.core || 'unknown',
        platform: cfg.platformTag || 'unknown',
        execMode,
        coi: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
        wasmHeapMb,
        jsHeapMb,
        audioState,
        audioRate,
        biosCount: biosUrls.length,
        biosNames,
        sramAutosave: PlayerBridge.isSramAutosaveEnabled(),
        activeSlot: cfg.activeSlot || 1,
        playtimeSec: PlayerSessionTracker.getActivePlaytimeSeconds(),
        gamepads: pads,
        raStatus,
      };
      const prev = prevSnapRef.current;
      if (
        !prev ||
        prev.core !== nextSnap.core ||
        prev.platform !== nextSnap.platform ||
        prev.execMode !== nextSnap.execMode ||
        prev.coi !== nextSnap.coi ||
        prev.wasmHeapMb !== nextSnap.wasmHeapMb ||
        prev.jsHeapMb !== nextSnap.jsHeapMb ||
        prev.audioState !== nextSnap.audioState ||
        prev.audioRate !== nextSnap.audioRate ||
        prev.biosCount !== nextSnap.biosCount ||
        prev.biosNames !== nextSnap.biosNames ||
        prev.sramAutosave !== nextSnap.sramAutosave ||
        prev.activeSlot !== nextSnap.activeSlot ||
        prev.playtimeSec !== nextSnap.playtimeSec ||
        prev.gamepads !== nextSnap.gamepads ||
        prev.raStatus !== nextSnap.raStatus
      ) {
        prevSnapRef.current = nextSnap;
        setSnap(nextSnap);
      }
    };

    sample();
    const id = setInterval(sample, 500);
    return () => clearInterval(id);
  }, [enabled, initialData]);

  if (!enabled) return null;

  return (
    <div className="fixed top-14 right-4 z-30 pointer-events-none select-none flex flex-col gap-1.5 p-3 rounded-lg bg-neutral-950/95 backdrop-blur-md border border-white/15 font-mono text-xs text-white shadow-2xl w-[260px]">
      <div className="flex items-center justify-between border-b border-white/15 pb-1.5">
        <span className="text-white text-[11px] font-medium tracking-wide">EMULATION DEBUG</span>
        <span className="text-[10px] text-emerald-400 font-semibold uppercase">{snap.core}</span>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] pt-0.5">
        <div>
          <div className="text-white/60">SYSTEM</div>
          <div className="text-white font-medium truncate">{snap.platform}</div>
        </div>
        <div>
          <div className="text-white/60">RUNTIME</div>
          <div className="text-white font-medium">
            {snap.execMode} {snap.coi ? '(COI)' : ''}
          </div>
        </div>

        <div>
          <div className="text-white/60">WASM HEAP</div>
          <div className="text-white font-medium">{snap.wasmHeapMb}</div>
        </div>
        <div>
          <div className="text-white/60">JS HEAP</div>
          <div className="text-white font-medium">{snap.jsHeapMb}</div>
        </div>

        <div>
          <div className="text-white/60">AUDIO</div>
          <div className="text-white font-medium">
            {snap.audioState} {snap.audioRate !== '—' ? `(${snap.audioRate})` : ''}
          </div>
        </div>
        <div>
          <div className="text-white/60">GAMEPADS / RA</div>
          <div className="text-white font-medium">
            {snap.gamepads} pad · {snap.raStatus}
          </div>
        </div>

        <div>
          <div className="text-white/60">SESSION / SLOT</div>
          <div className="text-white font-medium">
            {snap.playtimeSec}s · Slot {snap.activeSlot}
          </div>
        </div>
        <div>
          <div className="text-white/60">SRAM AUTOSAVE</div>
          <div className="text-white font-medium">{snap.sramAutosave ? 'Enabled' : 'Disabled'}</div>
        </div>
      </div>

      <div className="border-t border-white/10 pt-1.5 text-[10px]">
        <div className="text-white/60">CORE MD5</div>
        <div className="text-white/90 font-mono truncate" title={coreMd5}>{coreMd5}</div>
      </div>

      <div className="border-t border-white/10 pt-1.5 text-[10px]">
        <div className="text-white/60">BIOS ({snap.biosCount})</div>
        <div className="text-white/90 truncate">{snap.biosNames}</div>
      </div>

      {/* Live Memory History Graph */}
      <div className="w-full h-11 relative rounded overflow-hidden border border-white/15 bg-black/40 mt-0.5">
        <canvas ref={canvasRef} width={236} height={44} className="w-full h-full block" />
        <div className="absolute top-0.5 left-1 text-[9px] text-white/60">MEM</div>
        <div className="absolute top-0.5 right-1 text-[9px] text-white/80">{memScaleMaxMb}MB</div>
        <div className="absolute bottom-0.5 right-1 text-[9px] text-white/80">0MB</div>
      </div>
    </div>
  );
};
