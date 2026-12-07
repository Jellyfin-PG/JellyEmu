import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Circle, Square, Triangle, X } from 'lucide-react';
import type { InputButtonDefinition } from '../../types/player';
import { PlayerBridge } from '../services/playerBridge';
import { VirtualStick } from './VirtualStick';
import { useGamepadLayout } from '../hooks/useGamepadLayout';

const directions: Record<number, [ReactNode, string]> = {
  4: [<ArrowUp key="up" className="size-5" aria-hidden="true" />, 'col-start-2 row-start-1'],
  5: [<ArrowDown key="down" className="size-5" aria-hidden="true" />, 'col-start-2 row-start-3'],
  6: [<ArrowLeft key="left" className="size-5" aria-hidden="true" />, 'col-start-1 row-start-2'],
  7: [<ArrowRight key="right" className="size-5" aria-hidden="true" />, 'col-start-3 row-start-2'],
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
  nds: { faces: diamond, center: [startSelect], shoulders },
  psx: { faces: diamond, center: [startSelect], shoulders: [[10, 12, 14], [11, 13, 15]], sticks: ['left', 'right'] },
  ps2: { faces: diamond, center: [startSelect], shoulders: [[10, 12, 14], [11, 13, 15]], sticks: ['left', 'right'] },
  psp: { faces: diamond, center: [startSelect], shoulders, sticks: ['left'] },
  n64: { faces: [[1, 0]], center: [[12, 3]], shoulders, sticks: ['left'], cPad: true },
  segaSaturn: { faces: [[9, 10, 11], [1, 0, 8]], center: [[3]], shoulders: [[12], [13]] }
};

const arcadePresets = ['2', '3', '4', '6', '8', 'full'];
const arcadeButtonIds = [0, 8, 1, 9, 10, 11, 12, 13];
const arcadeThreshold = 0.35;

// Short landscape uses the horizontal space to give A/B a separate column.
const shortLandscapeFaces = 'landscape:[@media(max-height:331px)]:flex-col';

const cDirections = [
  [23, <ArrowUp key="c-up" className="size-5" aria-hidden="true" />, 'col-start-2 row-start-1'],
  [21, <ArrowLeft key="c-left" className="size-5" aria-hidden="true" />, 'col-start-1 row-start-2'],
  [20, <ArrowRight key="c-right" className="size-5" aria-hidden="true" />, 'col-start-3 row-start-2'],
  [22, <ArrowDown key="c-down" className="size-5" aria-hidden="true" />, 'col-start-2 row-start-3']
] as const;

const symbolIcons: Record<string, ReactNode> = {
  '△': <Triangle className="size-4" strokeWidth={2.25} aria-hidden="true" />,
  '□': <Square className="size-4" strokeWidth={2.25} aria-hidden="true" />,
  '⨯': <X className="size-4" strokeWidth={2.25} aria-hidden="true" />,
  '○': <Circle className="size-4" strokeWidth={2.25} aria-hidden="true" />
};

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

const playStationFaces = [
  [9, '△', 'col-start-2 row-start-1 text-emerald-200'],
  [1, '□', 'col-start-1 row-start-2 text-pink-200'],
  [8, '○', 'col-start-3 row-start-2 text-rose-200'],
  [0, '×', 'col-start-2 row-start-3 text-blue-200']
] as const;

export function VirtualGamepad({ buttons, schemeId, lefty, onOpenDiscSelect, arcadePreferenceKey }: {
  buttons: InputButtonDefinition[];
  schemeId?: string;
  lefty: boolean;
  onOpenDiscSelect?: () => void;
  arcadePreferenceKey?: string;
}) {
  const active = useRef(new Map<number, number>());
  const pendingRelease = useRef(new Map<number, number>());
  const gamepad = useGamepadLayout();
  const buttonRefs = useRef(new Map<number, HTMLButtonElement>());
  const setPressedAttr = useCallback((id: number, isPressed: boolean) => {
    buttonRefs.current.get(id)?.setAttribute('data-pressed', isPressed ? 'true' : 'false');
  }, []);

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
    for (const id of new Set([...active.current.values(), ...pendingRelease.current.keys()])) {
      setPressedAttr(id, false);
      PlayerBridge.sendVirtualInput(id, false, new Set());
    }
    for (const timer of pendingRelease.current.values()) window.clearTimeout(timer);
    pendingRelease.current.clear();
    active.current.clear();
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
      const held = new Set([...active.current.values(), ...pendingRelease.current.keys()]);
      for (const timer of pendingRelease.current.values()) window.clearTimeout(timer);
      pendingRelease.current.clear();
      active.current.clear();
      for (const id of held) {
        setPressedAttr(id, false);
        PlayerBridge.sendVirtualInput(id, false, new Set());
      }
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
  }, [setPressedAttr]);

  const press = (event: PointerEvent<HTMLButtonElement>, id: number) => {
    if (event.button !== 0 || active.current.has(event.pointerId)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const held = new Set([...active.current.values(), ...pendingRelease.current.keys()]);
    const pending = pendingRelease.current.get(id);
    if (pending !== undefined) {
      window.clearTimeout(pending);
      pendingRelease.current.delete(id);
    }
    active.current.set(event.pointerId, id);
    if (!held.has(id)) {
      held.add(id);
      setPressedAttr(id, true);
      PlayerBridge.sendVirtualInput(id, true, held);
    }
  };

  const release = (event: PointerEvent<HTMLButtonElement>) => {
    const id = active.current.get(event.pointerId);
    if (id === undefined) return;
    active.current.delete(event.pointerId);
    if ([...active.current.values()].includes(id)) return;
    const finish = () => {
      pendingRelease.current.delete(id);
      const held = new Set([...active.current.values(), ...pendingRelease.current.keys()]);
      if (!held.has(id)) {
        setPressedAttr(id, false);
        PlayerBridge.sendVirtualInput(id, false, held);
      }
    };
    if (event.type === 'pointerup') pendingRelease.current.set(id, window.setTimeout(finish, 80));
    else finish();
  };

  const formatVirtualLabel = (label: string): ReactNode => {
    const symbolMatch = label.match(/^([△□⨯○])\s+/u);
    if (symbolMatch) return symbolIcons[symbolMatch[1]];
    return label
      .replace(/^INSERT COIN$/, 'COIN')
      .replace(/^MICROPHONE$/, 'MIC')
      .replace(/^LEFT BUTTON$/, 'L')
      .replace(/^RIGHT BUTTON$/, 'R')
      .replace(/^LEFT DIFFICULTY/, 'L DIFF')
      .replace(/^RIGHT DIFFICULTY/, 'R DIFF')
      .replace(/^FIRE \(BOTTOM\)$/, 'FIRE')
      .replace(/^FIRE 2 \(TOP\)$/, 'FIRE 2')
      .replace(/^OPTION\b/, 'OPT');
  };

  const renderButton = (button: InputButtonDefinition, style: string, content?: ReactNode, scroll = false) => {
    const direction = directions[button.id];
    return (
      <button
        key={button.id}
        ref={(el) => {
          if (el) buttonRefs.current.set(button.id, el);
          else buttonRefs.current.delete(button.id);
        }}
        type="button"
        aria-label={button.label}
        tabIndex={-1}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => press(event, button.id)}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        data-pressed="false"
        className={`pointer-events-auto inline-flex min-h-11 min-w-11 items-center justify-center font-semibold text-white
          transition-transform duration-75 will-change-transform data-[pressed=true]:scale-95
          ${scroll ? 'touch-pan-y' : 'touch-none'} ${style} ${direction?.[1] ?? ''}`}
      >
        {direction?.[0] ?? content ?? formatVirtualLabel(button.label)}
      </button>
    );
  };

  const {
    dpad,
    arcadeLayout,
    layout,
    actionsById,
    centerRows,
    sticks,
    otherButtons
  } = useMemo(() => {
    const dpadList = buttons.filter((button) => button.id in directions);
    const actionsList = buttons.filter((button) => button.id >= 0 && button.id < 24 && !(button.id in directions));
    const presetButtons = arcadeButtonIds.slice(0, Number(arcadePreset));
    const computedArcadeLayout: Layout | undefined = isArcade && arcadePreset !== 'full'
      ? {
          faces: [presetButtons.slice(0, 3), presetButtons.slice(3, 6), presetButtons.slice(6)].filter((row) => row.length),
          center: [startSelect]
        }
      : undefined;
    const activeLayout = computedArcadeLayout ?? (schemeId ? layouts[schemeId] : undefined);
    const byId = new Map(actionsList.map((button) => [button.id, button]));
    const find = (ids: readonly number[]) => ids.flatMap((id) => byId.get(id) ?? []);
    const centerIds = isArcade ? [startSelect] : activeLayout?.center ?? [];
    const computedCenterRows = centerIds.map(find).filter((row) => row.length > 0);
    const activeSticks = activeLayout?.sticks?.filter((side) => stickDirectionIds[side].every((id) => byId.has(id))) ?? [];
    const arrangedIds = new Set([
      ...(activeLayout?.faces.flat() ?? []),
      ...centerIds.flat(),
      ...(computedArcadeLayout ? actionsList.map((button) => button.id) : []),
      ...(activeLayout?.shoulders?.flat() ?? []),
      ...activeSticks.flatMap((side) => stickDirectionIds[side]),
      ...(activeLayout?.cPad ? cDirections.map(([id]) => id) : [])
    ]);
    return {
      dpad: dpadList,
      arcadeButtons: presetButtons,
      arcadeLayout: computedArcadeLayout,
      layout: activeLayout,
      actionsById: byId,
      centerRows: computedCenterRows,
      sticks: activeSticks,
      otherButtons: actionsList.filter((button) => !arrangedIds.has(button.id))
    };
  }, [buttons, isArcade, arcadePreset, schemeId]);

  const findButtons = (ids: readonly number[]) => ids.flatMap((id) => actionsById.get(id) ?? []);
  const singleLeftStick = sticks.length === 1 && sticks[0] === 'left';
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

  const renderAction = (id: number, style: string, text?: string) => {
    const button = actionsById.get(id);
    return button ? renderButton(button, style, text) : null;
  };

  if (schemeId === 'psx' || schemeId === 'ps2') {
    const shoulderStyle = 'rounded-lg border border-white/40 bg-black/70 text-xs active:bg-white/30';
    const centerStyle = 'rounded-full border border-white/40 bg-black/70 px-2 text-[10px] active:bg-white/30';

    return (
      <div ref={gamepad} role="group" aria-label="Virtual gamepad" className="je-ps-gamepad font-semibold" data-left-handed={lefty}>
        <div className="je-ps-top">
          <div className="je-ps-left-shoulders flex gap-1" role="group" aria-label="Left shoulders">
            {renderAction(12, shoulderStyle)}
            {renderAction(10, shoulderStyle)}
          </div>
          <div className="je-ps-center flex justify-center gap-1">
            {renderAction(2, centerStyle)}
            {renderAction(3, centerStyle)}
          </div>
          <div className="je-ps-right-shoulders flex gap-1" role="group" aria-label="Right shoulders">
            {renderAction(11, shoulderStyle)}
            {renderAction(13, shoulderStyle)}
          </div>
        </div>

        <div className="je-ps-controls">
          <div className="je-ps-dpad grid grid-cols-3 grid-rows-3" role="group" aria-label="Directional pad">
            {dpad.map((button) => renderButton(button, 'rounded-md border border-white/40 bg-black/70 text-lg active:bg-white/30'))}
          </div>
          <div className="je-ps-faces grid grid-cols-3 grid-rows-3" role="group" aria-label="Action buttons">
            {playStationFaces.map(([id, symbol, position]) => renderAction(id, `rounded-full border border-white/40 bg-black/70 text-xl active:bg-white/30 ${position}`, symbol))}
          </div>
          <div className="je-ps-sticks flex justify-center gap-3">
            {actionsById.has(16) && <VirtualStick side="left" clickId={actionsById.has(14) ? 14 : undefined} />}
            {schemeId === 'psx' && onOpenDiscSelect && (
              <button
                type="button"
                aria-label="Select Disc"
                className={`pointer-events-auto min-h-11 min-w-11 self-center text-white ${pillStyle}`}
                onClick={onOpenDiscSelect}
              >
                DISC
              </button>
            )}
            {actionsById.has(20) && <VirtualStick side="right" clickId={actionsById.has(15) ? 15 : undefined} />}
          </div>
        </div>
      </div>
    );
  }


  return (
    <div
      ref={gamepad}
      role="group"
      aria-label="Virtual gamepad"
      className="je-generic-gamepad fixed left-[max(0.5rem,env(safe-area-inset-left))]
        right-[max(0.5rem,env(safe-area-inset-right))] z-30 grid grid-cols-2 items-end gap-x-2 gap-y-1
        min-[540px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
    >
      <div className={`${sideClass} ${lefty ? 'col-start-2 justify-self-end min-[540px]:col-start-3' : 'col-start-1 justify-self-start'}`}>
        {layout?.shoulders && renderShoulders(layout.shoulders[0])}
        {arcadeLayout && <VirtualStick side="left" label="Arcade joystick" onMove={moveArcadeJoystick} />}
        {!arcadeLayout && (dpad.length > 0 || singleLeftStick) && (
          <div className={`flex items-end gap-2 ${lefty ? 'flex-row-reverse' : ''}`}>
            {dpad.length > 0 && (
              <div className="relative isolate grid grid-cols-3 grid-rows-3">
                <PadSurface color="bg-zinc-900" />
                {dpad.map((button) => renderButton(button, `rounded-md ${directionStyle}`))}
              </div>
            )}
            {singleLeftStick && (
              <div className="hidden min-[540px]:block">
                <VirtualStick side="left" />
              </div>
            )}
          </div>
        )}
      </div>

      {hasCenter && (
        <div className="col-span-2 row-start-2 flex flex-col items-center gap-1
          min-[540px]:col-span-1 min-[540px]:col-start-2 min-[540px]:row-start-1"
        >
          {sticks.length > 0 && (
            <div className={`flex gap-2 ${lefty ? 'flex-row-reverse' : ''} ${singleLeftStick ? 'min-[540px]:hidden' : ''}`}>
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
                const label = arcadeLayout ? String(arcadeButtonIds.indexOf(button.id) + 1) : undefined;
                const face = arcadeLayout ? { ...button, label: `Button ${label}` } : button;
                return renderButton(face, `${style} ${position}`, label);
              })}
            </div>
          ))}
        </div>
        {otherButtons.length > 0 && (
          <div className={`grid w-36 max-w-full grid-cols-3 gap-1 min-[540px]:w-44
            ${isArcade ? 'pointer-events-auto max-h-[max(7rem,calc(100dvh-14rem))] overflow-y-auto' : ''}`}>
            {otherButtons.map((button) => {
              const shortLabel = formatVirtualLabel(button.label);
              return renderButton(
                button,
                typeof shortLabel !== 'string' || shortLabel.length === 1
                  ? `${defaultFaceStyle} justify-self-center`
                  : `${pillStyle} break-words px-1`,
                shortLabel,
                isArcade
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
