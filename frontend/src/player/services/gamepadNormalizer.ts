const HAT_TOLERANCE = 0.12;

function hatMatches(value: number, target: number): boolean {
  return Math.abs(value - target) <= HAT_TOLERANCE;
}

function makeButton(pressed: boolean, value = pressed ? 1 : 0): GamepadButton {
  return { pressed, touched: pressed, value };
}

function decodeHatAxis9(axis9: number | undefined): {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
} {
  if (typeof axis9 !== 'number' || Number.isNaN(axis9) || axis9 > 1.1) {
    return { up: false, down: false, left: false, right: false };
  }
  const up =
    hatMatches(axis9, -1.0) ||
    hatMatches(axis9, -0.71429) ||
    hatMatches(axis9, 1.0);
  const right =
    hatMatches(axis9, -0.71429) ||
    hatMatches(axis9, -0.42857) ||
    hatMatches(axis9, -0.14286);
  const down =
    hatMatches(axis9, -0.14286) ||
    hatMatches(axis9, 0.14286) ||
    hatMatches(axis9, 0.42857);
  const left =
    hatMatches(axis9, 0.42857) ||
    hatMatches(axis9, 0.71429) ||
    hatMatches(axis9, 1.0);
  return { up, down, left, right };
}

function is8BitDo64Raw(gp: Gamepad): boolean {
  return gp.mapping !== 'standard' && /2dc8[-_:]?3019|8bitdo\s*64/i.test(gp.id || '');
}

/**
 * Normalizes a non-standard 8BitDo 64 Bluetooth Controller (`2dc8-3019`)
 * Gamepad snapshot into the standard W3C Gamepad button/axis layout while
 * leaving all standard and other controllers untouched.
 */
export function normalizeGamepad(gp: Gamepad | null): Gamepad | null {
  if (!gp || !is8BitDo64Raw(gp)) return gp;

  const srcBtn = (idx: number): GamepadButton =>
    gp.buttons[idx] ?? makeButton(false, 0);
  const dpad = decodeHatAxis9(gp.axes[9]);

  const buttons: GamepadButton[] = [
    srcBtn(0), // 0: A -> BUTTON_1
    srcBtn(1), // 1: B -> BUTTON_2
    makeButton(false), // 2: X
    makeButton(false), // 3: Y
    srcBtn(6), // 4: L -> LEFT_TOP_SHOULDER
    srcBtn(7), // 5: R -> RIGHT_TOP_SHOULDER
    srcBtn(8), // 6: Z (left shoulder) -> LEFT_BOTTOM_SHOULDER
    srcBtn(9), // 7: Z (right shoulder) -> RIGHT_BOTTOM_SHOULDER
    srcBtn(10), // 8: Select -> SELECT
    srcBtn(11), // 9: Start -> START
    srcBtn(13), // 10: L3 -> LEFT_STICK
    makeButton(false), // 11: R3
    makeButton(dpad.up), // 12: DPAD_UP
    makeButton(dpad.down), // 13: DPAD_DOWN
    makeButton(dpad.left), // 14: DPAD_LEFT
    makeButton(dpad.right), // 15: DPAD_RIGHT
    srcBtn(12), // 16: Home -> HOME
    srcBtn(17) // 17: Star
  ];

  const axes = [
    gp.axes[0] ?? 0, // 0: Joystick X
    gp.axes[1] ?? 0, // 1: Joystick Y
    gp.axes[2] ?? 0, // 2: C-pad X -> RIGHT_STICK_X
    gp.axes[5] ?? 0 // 3: C-pad Y -> RIGHT_STICK_Y
  ];

  return {
    axes,
    buttons,
    connected: gp.connected,
    hapticActuators: (gp as any).hapticActuators ?? [],
    id: gp.id,
    index: gp.index,
    mapping: 'standard',
    timestamp: gp.timestamp,
    vibrationActuator: gp.vibrationActuator
  } as Gamepad;
}

export function installGamepadNormalizer(): void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return;
  }
  const nav = navigator as any;
  if (nav.__jeGamepadNormalized) return;
  const origGetGamepads = navigator.getGamepads.bind(navigator);
  nav.getGamepads = () => origGetGamepads().map((gp) => normalizeGamepad(gp));
  nav.__jeGamepadNormalized = true;
}
