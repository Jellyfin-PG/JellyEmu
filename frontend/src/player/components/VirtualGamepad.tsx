import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { InputButtonDefinition } from '../../types/player';
import { PlayerBridge } from '../services/playerBridge';

const directions: Record<number, [string, string]> = {
  4: ['↑', 'col-start-2 row-start-1'],
  5: ['↓', 'col-start-2 row-start-3'],
  6: ['←', 'col-start-1 row-start-2'],
  7: ['→', 'col-start-3 row-start-2'],
};

// The IDs are JellyEmu input IDs. The rows only change their on-screen position.
const faceRowsByScheme: Partial<Record<string, number[][]>> = {
  segaMD: [[10, 9, 11], [1, 0, 8]], // X Y Z, then A B C
  nes: [[0, 8]], // B A
};
const centerIds = [2, 3];
const diskIds = [10, 11];

const directionStyle = 'size-11 text-lg text-white/70 data-[pressed=true]:bg-white/30';
const faceStyle = 'rounded-full border border-white/30 text-sm shadow-md';
const defaultFaceStyle = `${faceStyle} size-11 bg-zinc-800/95 data-[pressed=true]:bg-zinc-500`;
const nesFaceStyle = `${faceStyle} size-14 bg-red-900 data-[pressed=true]:bg-red-600`;
const pillStyle = 'rounded-full border border-white/25 bg-zinc-900/95 px-3 text-[10px] data-[pressed=true]:bg-zinc-600';

export function VirtualGamepad({ buttons, schemeId, lefty }: {
  buttons: InputButtonDefinition[];
  schemeId?: string;
  lefty: boolean;
}) {
  const active = useRef(new Map<number, number>());
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    const releaseAll = () => {
      const held = new Set(active.current.values());
      active.current.clear();
      for (const id of held) PlayerBridge.sendVirtualInput(id, false, new Set());
      if (held.size > 0) setPressed(new Set());
    };
    const onVisibilityChange = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      releaseAll();
    };
  }, []);

  const press = (event: PointerEvent<HTMLButtonElement>, id: number) => {
    if (event.button !== 0 || active.current.has(event.pointerId)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const held = new Set(active.current.values());
    active.current.set(event.pointerId, id);
    if (!held.has(id)) {
      held.add(id);
      setPressed(held);
      PlayerBridge.sendVirtualInput(id, true, held);
    }
  };

  const release = (event: PointerEvent<HTMLButtonElement>) => {
    const id = active.current.get(event.pointerId);
    if (id === undefined) return;
    active.current.delete(event.pointerId);
    const held = new Set(active.current.values());
    if (!held.has(id)) {
      setPressed(held);
      PlayerBridge.sendVirtualInput(id, false, held);
    }
  };

  const renderButton = (button: InputButtonDefinition, style: string, text?: string) => {
    const direction = directions[button.id];
    return (
      <button
        key={button.id}
        type="button"
        aria-label={button.label}
        tabIndex={-1}
        onPointerDown={(event) => press(event, button.id)}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        data-pressed={pressed.has(button.id)}
        className={`pointer-events-auto touch-none min-h-11 min-w-11 font-semibold text-white
          ${style} ${direction?.[1] ?? ''}`}
      >
        {direction?.[0] ?? text ?? button.label}
      </button>
    );
  };

  const dpad = buttons.filter((button) => button.id in directions);
  const actions = buttons.filter((button) => button.id >= 0 && button.id < 24 && !(button.id in directions));
  const faceRows = schemeId ? faceRowsByScheme[schemeId] : undefined;
  const actionsById = new Map(actions.map((button) => [button.id, button]));
  const centerRows = faceRows
    ? (schemeId === 'nes' ? [centerIds, diskIds] : [centerIds])
        .map((row) => row.flatMap((id) => actionsById.get(id) ?? []))
        .filter((row) => row.length > 0)
    : [];
  const arrangedIds = new Set([...(faceRows?.flat() ?? []), ...centerRows.flat().map((button) => button.id)]);
  const otherButtons = actions.filter((button) => !arrangedIds.has(button.id));
  const centerSpace = centerRows.length === 2 ? 'pb-24' : 'pb-12';

  return (
    <div
      role="group"
      aria-label="Virtual gamepad"
      className={`fixed left-[max(0.5rem,env(safe-area-inset-left))]
        right-[max(0.5rem,env(safe-area-inset-right))]
        bottom-[max(5rem,calc(4rem+env(safe-area-inset-bottom)))] z-30 flex items-end
        justify-between gap-2 ${lefty ? 'flex-row-reverse' : ''}
        ${centerRows.length ? `${centerSpace} min-[540px]:pb-0` : ''}`}
    >
      {dpad.length > 0 && (
        <div className="relative isolate grid grid-cols-3 grid-rows-3">
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-1/3 right-1/3 -z-10 rounded-lg bg-zinc-900"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-1/3 bottom-1/3 -z-10 rounded-lg bg-zinc-900"
          />
          {dpad.map((button) => renderButton(button, `rounded-md ${directionStyle}`))}
        </div>
      )}

      {centerRows.length > 0 && (
        <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
          {centerRows.map((row) => (
            <div key={row[0].id} className="flex gap-2 whitespace-nowrap">
              {row.map((button) => renderButton(
                button,
                pillStyle,
                schemeId === 'nes' && button.id === 11 ? 'EJECT / INSERT' : undefined
              ))}
            </div>
          ))}
        </div>
      )}

      <div className={`flex min-w-0 max-w-[56%] flex-col items-center gap-1.5
        ${lefty ? 'mr-auto' : 'ml-auto'} ${faceRows ? '' : 'w-44'}`}
      >
        {faceRows?.map((row) => (
          <div key={row[0]} className="flex gap-1.5">
            {row.flatMap((id) => {
              const button = actionsById.get(id);
              if (!button) return [];
              return renderButton(button, schemeId === 'nes' ? nesFaceStyle : defaultFaceStyle);
            })}
          </div>
        ))}
        {otherButtons.length > 0 && (
          <div className={`grid w-full gap-1 ${faceRows ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {otherButtons.map((button) => renderButton(
              button,
              button.label.length === 1
                ? `${defaultFaceStyle} justify-self-center`
                : `${pillStyle} break-words px-1`
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
