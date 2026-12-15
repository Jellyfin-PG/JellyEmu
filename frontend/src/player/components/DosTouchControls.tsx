import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { InputButtonDefinition } from '../../types/player';
import { PlayerBridge } from '../services/playerBridge';
import { VirtualStick } from './VirtualStick';
import { useGamepadLayout } from '../hooks/useGamepadLayout';

type DosKey = { label: string; key: string; code: string; keyCode: number };

const named = (label: string, code: string, keyCode: number, key = code): DosKey => ({ label, code, keyCode, key });
const escape = named('Esc', 'Escape', 27);
const enter = named('Enter', 'Enter', 13);
const space = named('Space', 'Space', 32, ' ');
const shift = named('Shift', 'ShiftLeft', 16, 'Shift');
const backspace = named('⌫', 'Backspace', 8);
const tab = named('Tab', 'Tab', 9);
const arrows = [
  named('←', 'ArrowLeft', 37), named('↑', 'ArrowUp', 38),
  named('↓', 'ArrowDown', 40), named('→', 'ArrowRight', 39)
];
const digits = [...'1234567890'].map((key) => named(key, `Digit${key}`, key.charCodeAt(0), key));
const letters = (row: string) => [...row].map((key) => named(key, `Key${key}`, key.charCodeAt(0), key.toLowerCase()));
const functions = Array.from({ length: 12 }, (_, i) => named(`F${i + 1}`, `F${i + 1}`, 112 + i));
const punctuation = [
  named('-', 'Minus', 189), named('=', 'Equal', 187),
  named('[', 'BracketLeft', 219), named(']', 'BracketRight', 221),
  named('\\', 'Backslash', 220), named(';', 'Semicolon', 186),
  named("'", 'Quote', 222), named(',', 'Comma', 188),
  named('.', 'Period', 190), named('/', 'Slash', 191)
].map((key) => ({ ...key, key: key.label }));
const shiftedKeys = new Map([..."1234567890-=[]\\;',./"].map((key, index) => [key, '!@#$%^&*()_+{}|:"<>?'[index]]));
const keyValue = (key: DosKey, shifted: boolean) => shifted && key.key.length === 1
  ? shiftedKeys.get(key.key) ?? key.key.toUpperCase() : key.key;
const quickKeys = [escape, enter, space, ...arrows];
const mouseMask = [1, 0, 2];
const overlay = 'je-generic-gamepad pointer-events-none fixed left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] z-30 mx-auto flex max-w-lg flex-col items-stretch gap-1';
const control = 'pointer-events-auto min-h-11 min-w-11 rounded-lg border border-white/25 bg-zinc-900 px-3 text-xs font-semibold text-white active:bg-zinc-600';

const canvas = () => document.querySelector<HTMLCanvasElement>('canvas[data-retrokit-canvas]');

function sendKey(key: DosKey, down: boolean, shifted = false) {
  const event = new KeyboardEvent(down ? 'keydown' : 'keyup', {
    key: keyValue(key, shifted),
    code: key.code,
    shiftKey: shifted,
    bubbles: true,
    cancelable: true
  });
  // Match RetroKit's DOM fallback and bypass the player hotkey handlers.
  Object.defineProperties(event, {
    keyCode: { value: key.keyCode },
    which: { value: key.keyCode },
    _isRetroKitSynthetic: { value: true }
  });
  canvas()?.dispatchEvent(event);
}

function sendMouse(type: string, button: number, buttons: number, dx = 0, dy = 0) {
  const target = canvas();
  if (!target) return;
  const bounds = target.getBoundingClientRect();
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button,
    buttons,
    clientX: bounds.left + bounds.width / 2,
    clientY: bounds.top + bounds.height / 2
  });
  Object.defineProperties(event, {
    movementX: { value: dx },
    movementY: { value: dy }
  });
  target.dispatchEvent(event);
}

export function DosTouchControls({ buttons, lefty }: { buttons: InputButtonDefinition[]; lefty: boolean }) {
  const gamepad = useGamepadLayout();
  const [mode, setMode] = useState<'mouse' | 'keyboard' | 'gamepad'>('mouse');
  const [shifted, setShifted] = useState(false);
  const [functionKeys, setFunctionKeys] = useState(false);
  const heldKeys = useRef(new Map<number, { key: DosKey; shifted: boolean }>());
  const heldMouse = useRef(new Map<number, number>());
  const heldPad = useRef(new Map<number, number>());
  const track = useRef<{ id: number; x: number; y: number } | null>(null);
  const mouseButtons = () => [...heldMouse.current.values()].reduce((mask, button) => mask | mouseMask[button], 0);
  const releaseKey = (id: number) => {
    const held = heldKeys.current.get(id);
    if (!held) return;
    heldKeys.current.delete(id);
    if (![...heldKeys.current.values()].some((other) => other.key.code === held.key.code)) {
      sendKey(held.key, false, held.shifted);
    }
    if (held.shifted && ![...heldKeys.current.values()].some((other) => other.shifted)) sendKey(shift, false);
  };
  const releaseMouse = (id: number) => {
    const button = heldMouse.current.get(id);
    if (button === undefined) return;
    heldMouse.current.delete(id);
    const mask = mouseButtons();
    if (!(mask & mouseMask[button])) sendMouse('mouseup', button, mask);
  };
  const releasePad = (pointer: number) => {
    const id = heldPad.current.get(pointer);
    if (id === undefined) return;
    heldPad.current.delete(pointer);
    const held = new Set(heldPad.current.values());
    if (!held.has(id)) PlayerBridge.sendVirtualInput(id, false, held);
  };
  const releaseAll = () => {
    for (const id of heldKeys.current.keys()) releaseKey(id);
    for (const id of heldMouse.current.keys()) releaseMouse(id);
    for (const id of heldPad.current.keys()) releasePad(id);
    track.current = null;
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAll();
    };
  }, []);

  const changeMode = (next: typeof mode) => {
    releaseAll();
    setShifted(false);
    setFunctionKeys(false);
    setMode(next);
  };
  const capture = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return false;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    return true;
  };
  const keyButton = (key: DosKey, compact = false) => (
    <button
      key={key.code}
      type="button"
      aria-label={key.code}
      className={compact
        ? 'min-h-8 min-w-0 rounded border border-white/20 bg-zinc-800 px-0.5 text-xs text-white active:bg-zinc-500'
        : control}
      onPointerDown={(event) => {
        if (!capture(event)) return;
        const active = [...heldKeys.current.values()];
        const useShift = mode === 'keyboard' && shifted;
        heldKeys.current.set(event.pointerId, { key, shifted: useShift });
        if (useShift && !active.some((held) => held.shifted)) sendKey(shift, true, true);
        if (!active.some((held) => held.key.code === key.code)) sendKey(key, true, useShift);
      }}
      onPointerUp={(event) => releaseKey(event.pointerId)}
      onPointerCancel={(event) => releaseKey(event.pointerId)}
      onLostPointerCapture={(event) => releaseKey(event.pointerId)}
      onClick={(event) => {
        // Keyboard / assistive activation generates a click without a pointer press.
        if (event.detail !== 0) return;
        const useShift = mode === 'keyboard' && shifted;
        if (useShift) sendKey(shift, true, true);
        sendKey(key, true, useShift);
        sendKey(key, false, useShift);
        if (useShift) sendKey(shift, false);
      }}
    >{compact && key.key.length === 1 ? keyValue(key, shifted) : key.label}</button>
  );

  if (mode === 'gamepad') {
    const padButton = (button: InputButtonDefinition, label = button.label) => (
      <button key={button.id} type="button" aria-label={button.label} className={control}
        onPointerDown={(event) => {
          if (!capture(event)) return;
          const held = new Set(heldPad.current.values());
          heldPad.current.set(event.pointerId, button.id);
          if (held.has(button.id)) return;
          held.add(button.id);
          PlayerBridge.sendVirtualInput(button.id, true, held);
        }}
        onPointerUp={(event) => releasePad(event.pointerId)}
        onPointerCancel={(event) => releasePad(event.pointerId)}
        onLostPointerCapture={(event) => releasePad(event.pointerId)}
      >{label}</button>
    );
    const actions = [0, 8, 1, 9, 10, 11].flatMap((id) => buttons.find((button) => button.id === id) ?? []);
    return (
      <div ref={gamepad} role="group" aria-label="DOS gamepad" className={overlay}>
        <div className={`flex items-end justify-between gap-2 ${lefty ? 'flex-row-reverse' : ''}`}>
          <VirtualStick side="left" />
          <div className="grid grid-cols-2 gap-1">
            {actions.map((button) => padButton(button, button.label.split(' ').at(-1)))}
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-1">
          {buttons.filter(({ id }) => id === 2 || id === 3).map((button) => padButton(button, button.id === 2 ? 'Keyboard' : 'Start'))}
          <button type="button" className={control} onClick={() => changeMode('mouse')}>Mouse / keyboard</button>
        </div>
      </div>
    );
  }

  return (
    <div ref={gamepad} role="group" aria-label="DOS touch controls" className={overlay}>
      {mode === 'mouse' && (
        <div className={`flex items-stretch gap-2 ${lefty ? 'flex-row-reverse' : ''}`}>
          <div role="group" aria-label="Mouse trackpad"
            className="pointer-events-auto grid min-h-16 flex-1 touch-none select-none place-items-center rounded-xl border border-white/25 bg-zinc-900/95 text-xs text-white/80"
            onPointerDown={(event) => {
              if (track.current || !capture(event)) return;
              track.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            }}
            onPointerMove={(event) => {
              const previous = track.current;
              if (previous?.id !== event.pointerId) return;
              sendMouse('mousemove', 0, mouseButtons(), event.clientX - previous.x, event.clientY - previous.y);
              track.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            }}
            onLostPointerCapture={(event) => {
              if (track.current?.id === event.pointerId) track.current = null;
            }}
          >Trackpad</div>
          <div className="flex flex-col gap-1">
            {([0, 2] as const).map((button) => (
              <button key={button} type="button" className={control}
                onPointerDown={(event) => {
                  if (!capture(event)) return;
                  const before = mouseButtons();
                  heldMouse.current.set(event.pointerId, button);
                  if (!(before & mouseMask[button])) sendMouse('mousedown', button, mouseButtons());
                }}
                onPointerUp={(event) => releaseMouse(event.pointerId)}
                onPointerCancel={(event) => releaseMouse(event.pointerId)}
                onLostPointerCapture={(event) => releaseMouse(event.pointerId)}
                onClick={(event) => {
                  if (event.detail !== 0) return;
                  sendMouse('mousedown', button, mouseMask[button]);
                  sendMouse('mouseup', button, 0);
                }}
              >{button === 0 ? 'Left click' : 'Right click'}</button>
            ))}
          </div>
        </div>
      )}
      {mode === 'keyboard' && (
        <div aria-label="On-screen keyboard" role="group"
          className="pointer-events-auto grid max-h-[calc(100dvh-12rem)] grid-cols-10 gap-0.5 overflow-y-auto rounded-xl bg-zinc-900/95 p-1"
        >
          {(functionKeys ? functions : [...digits, ...letters('QWERTYUIOP'), ...letters('ASDFGHJKL'), tab,
            ...letters('ZXCVBNM'), backspace, ...punctuation])
            .map((key) => keyButton(key, true))}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-1">
        {quickKeys.map((key) => keyButton(key))}
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        <button type="button" className={control} onClick={() => changeMode(mode === 'keyboard' ? 'mouse' : 'keyboard')}>
          {mode === 'keyboard' ? 'Mouse' : 'Keyboard'}
        </button>
        {mode === 'keyboard' && (
          <>
            <button type="button" className={control} aria-pressed={shifted} onClick={() => setShifted(!shifted)}>Shift</button>
            <button type="button" className={control} aria-pressed={functionKeys} onClick={() => {
              releaseAll();
              setFunctionKeys(!functionKeys);
            }}>F1–F12</button>
          </>
        )}
        <button type="button" className={control} onClick={() => changeMode('gamepad')}>Gamepad</button>
      </div>
    </div>
  );
}
