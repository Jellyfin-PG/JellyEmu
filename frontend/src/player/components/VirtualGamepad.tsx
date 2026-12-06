import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { InputButtonDefinition } from '../../types/player';
import { PlayerBridge } from '../services/playerBridge';
import { VirtualStick } from './VirtualStick';

const directions: Record<number, [string, string]> = {
  4: ['↑', 'col-start-2 row-start-1'],
  5: ['↓', 'col-start-2 row-start-3'],
  6: ['←', 'col-start-1 row-start-2'],
  7: ['→', 'col-start-3 row-start-2'],
};

type Layout = {
  faces: (number | null)[][];
  center: number[][];
  shoulders?: [number[], number[]];
  sticks?: ('left' | 'right')[];
  cPad?: boolean;
  angled?: boolean;
};

const startSelect = [2, 3];
const shoulders: [number[], number[]] = [[10], [11]];
const twoButtons = [[0, 8]];
const diamond = [[null, 9, null], [1, null, 8], [null, 0, null]];

// These are JellyEmu input IDs. The layout only changes placement and labels.
const layouts: Partial<Record<string, Layout>> = {
  segaMD: { faces: [[10, 9, 11], [1, 0, 8]], center: [startSelect] },
  nes: { faces: twoButtons, center: [startSelect, [10, 11]] },
  gb: { faces: twoButtons, center: [startSelect], angled: true },
  gba: { faces: twoButtons, center: [startSelect], shoulders, angled: true },
  snes: { faces: diamond, center: [startSelect], shoulders },
  psx: { faces: diamond, center: [startSelect], shoulders: [[10, 12, 14], [11, 13, 15]], sticks: ['left', 'right'] },
  n64: { faces: [[1, 0]], center: [[12, 3]], shoulders, sticks: ['left'], cPad: true },
  segaSaturn: { faces: [[9, 10, 11], [1, 0, 8]], center: [[3]], shoulders: [[12], [13]] }
};

const arcadePresets = ['2', '3', '4', '6', '8', 'full'];
const arcadeButtonIds = [0, 8, 1, 9, 10, 11, 12, 13];
const arcadeThreshold = 0.35;

// Short landscape uses the horizontal space to give A/B a separate column.
const shortLandscapeFaces = 'landscape:[@media(max-height:331px)]:flex-col';

const cDirections = [
  [23, '↑', 'col-start-2 row-start-1'],
  [21, '←', 'col-start-1 row-start-2'],
  [20, '→', 'col-start-3 row-start-2'],
  [22, '↓', 'col-start-2 row-start-3']
] as const;

const stickDirectionIds = {
  left: [16, 17, 18, 19],
  right: [20, 21, 22, 23]
};

const directionStyle = 'size-11 text-lg text-white/70 data-[pressed=true]:bg-white/30';
const faceStyle = 'rounded-full border border-white/30 text-sm shadow-md';
const defaultFaceStyle = `${faceStyle} size-11 bg-zinc-800/95 data-[pressed=true]:bg-zinc-500`;
const handheldFaceStyle = `${faceStyle} size-14 bg-red-900 data-[pressed=true]:bg-red-600`;
const pillStyle = 'rounded-full border border-white/25 bg-zinc-900/95 px-3 text-[10px] data-[pressed=true]:bg-zinc-600';

function PadSurface({ color }: { color: string }) {
  return (
    <>
      <div aria-hidden="true" className={`absolute inset-y-0 left-1/3 right-1/3 -z-20 rounded-lg border border-white/30 shadow-md ${color}`} />
      <div aria-hidden="true" className={`absolute inset-x-0 top-1/3 bottom-1/3 -z-20 rounded-lg border border-white/30 shadow-md ${color}`} />
      <div aria-hidden="true" className={`absolute top-[1px] bottom-[1px] left-[calc(33.333%+1px)] right-[calc(33.333%+1px)] -z-10 rounded-[7px] ${color}`} />
      <div aria-hidden="true" className={`absolute left-[1px] right-[1px] top-[calc(33.333%+1px)] bottom-[calc(33.333%+1px)] -z-10 rounded-[7px] ${color}`} />
    </>
  );
}

export function VirtualGamepad({ buttons, schemeId, lefty, onOpenDiscSelect, arcadePreferenceKey }: {
  buttons: InputButtonDefinition[];
  schemeId?: string;
  lefty: boolean;
  onOpenDiscSelect?: () => void;
  arcadePreferenceKey?: string;
}) {
  const active = useRef(new Map<number, number>());
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());

  const isArcade = schemeId === 'arcade';
  const [arcadePreset, setArcadePreset] = useState(() => {
    if (arcadePreferenceKey) {
      try {
        const saved = localStorage.getItem(arcadePreferenceKey);
        if (saved && arcadePresets.includes(saved)) return saved;
      } catch {
        // The player still works when storage is unavailable.
      }
    }
    return '6';
  });
  const arcadeDirections = useRef(new Set<number>());
  const moveArcadeJoystick = useCallback((x: number, y: number) => {
    const next = new Set<number>();
    if (y < -arcadeThreshold) next.add(4);
    if (y > arcadeThreshold) next.add(5);
    if (x < -arcadeThreshold) next.add(6);
    if (x > arcadeThreshold) next.add(7);
    for (const id of arcadeDirections.current) {
      if (!next.has(id)) PlayerBridge.sendVirtualInput(id, false, next);
    }
    for (const id of next) {
      if (!arcadeDirections.current.has(id)) PlayerBridge.sendVirtualInput(id, true, next);
    }
    arcadeDirections.current = next;
  }, []);
  const changeArcadePreset = (preset: string) => {
    // Changing the visible button bank can unmount a held button.
    for (const id of new Set(active.current.values())) PlayerBridge.sendVirtualInput(id, false, new Set());
    active.current.clear();
    setPressed(new Set());
    setArcadePreset(preset);
    if (arcadePreferenceKey) {
      try {
        localStorage.setItem(arcadePreferenceKey, preset);
      } catch {
        // Keep the current choice for this session.
      }
    }
  };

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

  const renderButton = (button: InputButtonDefinition, style: string, text?: string, scroll = false) => {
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
        className={`pointer-events-auto min-h-11 min-w-11 font-semibold text-white
          ${scroll ? 'touch-pan-y' : 'touch-none'} ${style} ${direction?.[1] ?? ''}`}
      >
        {direction?.[0] ?? text ?? button.label}
      </button>
    );
  };

  const dpad = buttons.filter((button) => button.id in directions);
  const actions = buttons.filter((button) => button.id >= 0 && button.id < 24 && !(button.id in directions));
  const arcadeButtons = arcadeButtonIds.slice(0, Number(arcadePreset));
  const arcadeLayout: Layout | undefined = isArcade && arcadePreset !== 'full'
    ? {
        faces: [arcadeButtons.slice(0, 3), arcadeButtons.slice(3, 6), arcadeButtons.slice(6)].filter((row) => row.length),
        center: [startSelect]
      }
    : undefined;
  const layout = arcadeLayout ?? (schemeId ? layouts[schemeId] : undefined);
  const actionsById = new Map(actions.map((button) => [button.id, button]));
  const findButtons = (ids: readonly number[]) => ids.flatMap((id) => actionsById.get(id) ?? []);
  const centerIds = isArcade ? [startSelect] : layout?.center ?? [];
  const centerRows = centerIds.map(findButtons).filter((row) => row.length > 0);
  const sticks = layout?.sticks?.filter((side) => stickDirectionIds[side].every((id) => actionsById.has(id))) ?? [];
  const arrangedIds = new Set([
    ...(layout?.faces.flat() ?? []),
    ...centerIds.flat(),
    ...(arcadeLayout ? actions.map((button) => button.id) : []),
    ...(layout?.shoulders?.flat() ?? []),
    ...sticks.flatMap((side) => stickDirectionIds[side]),
    ...(layout?.cPad ? cDirections.map(([id]) => id) : [])
  ]);
  const otherButtons = actions.filter((button) => !arrangedIds.has(button.id));
  const selectDisc = schemeId === 'psx' ? onOpenDiscSelect : undefined;
  const hasCenter = isArcade || centerRows.length > 0 || sticks.length > 0 || Boolean(selectDisc);
  const coloredFaces = schemeId === 'nes' || schemeId === 'gb' || schemeId === 'gba';
  const sideClass = `row-start-1 flex flex-col items-center justify-end gap-1 ${layout?.shoulders ? 'self-stretch' : ''}`;

  const renderShoulders = (ids: number[] = []) => (
    <div className="mb-auto flex gap-1">
      {findButtons(ids).map((button) => renderButton(button,
        `${pillStyle} px-0 size-11`
      ))}
    </div>
  );

  return (
    <div
      role="group"
      aria-label="Virtual gamepad"
      className="fixed bottom-[max(5rem,calc(4rem+env(safe-area-inset-bottom)))] left-[max(0.5rem,env(safe-area-inset-left))]
        right-[max(0.5rem,env(safe-area-inset-right))] z-30 grid grid-cols-2 items-end gap-x-2 gap-y-1
        min-[540px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
    >
      <div className={`${sideClass} ${lefty ? 'col-start-2 justify-self-end min-[540px]:col-start-3' : 'col-start-1 justify-self-start'}`}>
        {layout?.shoulders && renderShoulders(layout.shoulders[0])}
        {arcadeLayout && <VirtualStick side="left" label="Arcade joystick" onMove={moveArcadeJoystick} />}
        {!arcadeLayout && dpad.length > 0 && (
          <div className="relative isolate grid grid-cols-3 grid-rows-3">
            <PadSurface color="bg-zinc-900" />
            {dpad.map((button) => renderButton(button, `rounded-md ${directionStyle}`))}
          </div>
        )}
      </div>

      {hasCenter && (
        <div className="col-span-2 row-start-2 flex flex-col items-center gap-1
          min-[540px]:col-span-1 min-[540px]:col-start-2 min-[540px]:row-start-1"
        >
          {sticks.length > 0 && (
            <div className={`flex gap-2 ${lefty ? 'flex-row-reverse' : ''}`}>
              {sticks.map((side) => <VirtualStick key={side} side={side} />)}
            </div>
          )}
          {isArcade && (
            <select
              aria-label="Arcade button layout"
              value={arcadePreset}
              onChange={(event) => changeArcadePreset(event.target.value)}
              className={`pointer-events-auto min-h-11 text-white ${pillStyle}`}
            >
              {arcadePresets.map((preset) => (
                <option key={preset} value={preset}>{preset === 'full' ? 'Full gamepad' : `${preset} buttons`}</option>
              ))}
            </select>
          )}
          {centerRows.map((row, index) => (
            <div key={row[0].id} className="flex gap-2 whitespace-nowrap">
              {row.map((button) => renderButton(
                button,
                pillStyle,
                schemeId === 'nes' && button.id === 11 ? 'EJECT / INSERT'
                  : isArcade && button.id === 2 ? 'COIN' : undefined
              ))}
              {index === 0 && selectDisc && (
                <button
                  type="button"
                  aria-label="Select Disc"
                  className={`pointer-events-auto min-h-11 min-w-11 font-semibold text-white ${pillStyle} active:bg-zinc-600`}
                  onClick={selectDisc}
                >
                  DISC
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className={`${sideClass} min-w-0 ${lefty ? 'col-start-1 justify-self-start' : 'col-start-2 justify-self-end min-[540px]:col-start-3'}`}>
        {layout?.shoulders && renderShoulders(layout.shoulders[1])}
        <div
          className={layout?.cPad
            ? `flex flex-col items-center gap-3 landscape:[@media(max-height:331px)]:items-end
              ${lefty ? 'landscape:[@media(max-height:331px)]:flex-row-reverse' : 'landscape:[@media(max-height:331px)]:flex-row'}`
            : 'contents'}
        >
          {layout?.cPad && (
            <div role="group" aria-label="C-buttons" className="relative isolate grid grid-cols-3 grid-rows-3">
              <PadSurface color="bg-amber-700" />
              <span aria-hidden="true" className="pointer-events-none col-start-2 row-start-2 grid place-items-center text-xs font-bold text-white">
                C
              </span>
              {cDirections.flatMap(([id, arrow, position]) => {
                const button = actionsById.get(id);
                return button ? renderButton(button, `size-11 rounded-md text-lg ${position} data-[pressed=true]:bg-amber-500`, arrow) : [];
              })}
            </div>
          )}
          {layout?.faces.map((row, rowIndex) => (
            <div
              key={rowIndex}
              className={`flex ${row.includes(null) ? '' : 'gap-1.5'} ${layout.angled ? 'items-start' : ''}
                ${layout.cPad ? shortLandscapeFaces : ''}`}
            >
              {row.flatMap((id, index) => {
                if (id === null) return <span key={`space-${index}`} aria-hidden="true" className="size-11" />;
                const button = actionsById.get(id);
                if (!button) return [];
                const style = coloredFaces ? handheldFaceStyle : defaultFaceStyle;
                const position = layout.angled && index === 0 ? 'mt-3' : '';
                const label = schemeId === 'psx' ? button.label.split(' ')[0]
                  : arcadeLayout ? String(arcadeButtonIds.indexOf(button.id) + 1) : undefined;
                const face = arcadeLayout ? { ...button, label: `Button ${label}` } : button;
                return renderButton(face, `${style} ${position}`, label);
              })}
            </div>
          ))}
        </div>
        {otherButtons.length > 0 && (
          <div className={`grid w-36 max-w-full grid-cols-3 gap-1 min-[540px]:w-44
            ${isArcade ? 'pointer-events-auto max-h-[max(7rem,calc(100dvh-14rem))] overflow-y-auto' : ''}`}>
            {otherButtons.map((button) => renderButton(
              button,
              button.label.length === 1
                ? `${defaultFaceStyle} justify-self-center`
                : `${pillStyle} break-words px-1`,
              undefined,
              isArcade
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
