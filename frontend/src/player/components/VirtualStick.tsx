import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { PlayerBridge } from '../services/playerBridge';
import { VirtualButtonSequencer } from '../services/virtualButtonSequencer';

export function VirtualStick({ side, clickId, label: customLabel, onMove }: { side: 'left' | 'right'; clickId?: number; label?: string; onMove?: (x: number, y: number) => void }) {
  const pointer = useRef<number | null>(null);
  const centerTap = useRef(false);
  const clicks = useRef<VirtualButtonSequencer | null>(null);
  if (!clicks.current) {
    clicks.current = new VirtualButtonSequencer((id, pressed, held) => PlayerBridge.sendVirtualInput(id, pressed, held));
  }
  const knobRef = useRef<HTMLSpanElement | null>(null);
  const clickLabel = side === 'left' ? 'L3' : 'R3';
  const label = customLabel ?? (side === 'left' ? 'Left analog stick' : 'Right analog stick');
  const setKnobOffset = useCallback((x: number, y: number) => {
    if (knobRef.current) knobRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, []);
  const send = useCallback((x: number, y: number) => {
    if (onMove) onMove(x, y);
    else PlayerBridge.sendVirtualStick(side, x, y);
  }, [onMove, side]);

  const reset = useCallback(() => {
    if (pointer.current === null) return;
    pointer.current = null;
    centerTap.current = false;
    send(0, 0);
    setKnobOffset(0, 0);
  }, [send, setKnobOffset]);

  useEffect(() => {
    const release = () => {
      reset();
      clicks.current?.releaseAll();
    };
    const onVisibilityChange = () => {
      if (document.hidden) release();
    };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      release();
    };
  }, [reset]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - bounds.left - bounds.width / 2;
    const dy = event.clientY - bounds.top - bounds.height / 2;
    centerTap.current &&= Math.hypot(dx, dy) <= 7;
    const x = dx / (bounds.width / 3);
    const y = dy / (bounds.height / 3);
    const distance = Math.hypot(x, y);
    const scale = centerTap.current || distance < 0.12 ? 0 : 1 / Math.max(1, distance);
    send(x * scale, y * scale);
    const travel = bounds.width / 4 - 2;
    setKnobOffset(x * scale * travel, y * scale * travel);
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointer.current) return;
    const click = event.type === 'pointerup' && centerTap.current;
    reset();
    if (click && clickId !== undefined) {
      clicks.current?.set(clickId, true);
      clicks.current?.set(clickId, false);
    }
  };

  return (
    <div
      role="group"
      aria-label={label}
      title={clickId === undefined ? label : `${label}. Tap center for ${clickLabel}.`}
      className="pointer-events-auto relative grid size-16 touch-none place-items-center rounded-full
        border border-white/30 bg-zinc-900/90"
      onPointerDown={(event) => {
        if (event.button !== 0 || pointer.current !== null) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        centerTap.current = true;
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span
        ref={knobRef}
        aria-hidden="true"
        className="pointer-events-none grid size-9 place-items-center rounded-full border border-white/40
          bg-zinc-700 text-[10px] font-semibold text-white/90 shadow will-change-transform"
      >
        {customLabel ? '↕' : clickId === undefined ? (side === 'left' ? 'L' : 'R') : clickLabel}
      </span>
    </div>
  );
}
