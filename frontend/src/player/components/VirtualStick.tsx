import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { PlayerBridge } from '../services/playerBridge';

const neutral = { x: 0, y: 0 };

export function VirtualStick({ side, label, onMove }: {
  side: 'left' | 'right';
  label?: string;
  onMove?: (x: number, y: number) => void;
}) {
  const pointer = useRef<number | null>(null);
  const [position, setPosition] = useState(neutral);

  const send = useCallback((x: number, y: number) => {
    if (onMove) onMove(x, y);
    else PlayerBridge.sendVirtualStick(side, x, y);
  }, [onMove, side]);

  useEffect(() => {
    const reset = () => {
      if (pointer.current === null) return;
      pointer.current = null;
      send(0, 0);
      setPosition(neutral);
    };
    const onVisibilityChange = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reset();
    };
  }, [send]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const radius = bounds.width / 3;
    const x = (event.clientX - bounds.left - bounds.width / 2) / radius;
    const y = (event.clientY - bounds.top - bounds.height / 2) / radius;
    const distance = Math.hypot(x, y);
    const scale = distance < 0.12 ? 0 : 1 / Math.max(1, distance);
    send(x * scale, y * scale);
    const travel = bounds.width / 4 - 2;
    setPosition({ x: x * scale * travel, y: y * scale * travel });
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointer.current) return;
    pointer.current = null;
    send(0, 0);
    setPosition(neutral);
  };

  return (
    <div
      role="group"
      aria-label={label ?? (side === 'left' ? 'Left analog stick' : 'Right analog stick')}
      className="pointer-events-auto relative grid size-[72px] touch-none place-items-center rounded-full
        border border-white/30 bg-zinc-900"
      onPointerDown={(event) => {
        if (event.button !== 0 || pointer.current !== null) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none grid size-9 place-items-center rounded-full border border-white/40
          bg-zinc-700 text-[10px] font-semibold text-white/80 shadow"
        style={{ transform: `translate(${position.x}px, ${position.y}px)` }}
      >
        {label ? '↕' : side === 'left' ? 'L' : 'R'}
      </span>
    </div>
  );
}
