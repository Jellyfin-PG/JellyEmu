type Timer = ReturnType<typeof setTimeout>;
type ButtonState = { pressed: boolean; lastChange: number; queue: boolean[]; timer?: Timer };

/** Preserve quick taps for cores that poll inputs once per frame. */
export class VirtualButtonSequencer {
  private readonly states = new Map<number, ButtonState>();

  constructor(
    private readonly send: (id: number, pressed: boolean, held: ReadonlySet<number>) => void,
    private readonly clock = { now: () => performance.now(), setTimeout: (callback: () => void, delay: number) => globalThis.setTimeout(callback, delay), clearTimeout: (timer: Timer) => globalThis.clearTimeout(timer) }
  ) {}

  set(id: number, pressed: boolean): void {
    let state = this.states.get(id);
    if (!state) {
      state = { pressed: false, lastChange: -Infinity, queue: [] };
      this.states.set(id, state);
    }
    const last = state.queue.length ? state.queue[state.queue.length - 1] : state.pressed;
    if (last === pressed) return;
    state.queue.push(pressed);
    this.drain(id, state);
  }

  releaseAll(): void {
    for (const [id, state] of this.states) {
      if (state.timer !== undefined) this.clock.clearTimeout(state.timer);
      state.queue = [];
      state.timer = undefined;
      if (state.pressed) {
        state.pressed = false;
        this.send(id, false, this.held());
      }
    }
    this.states.clear();
  }

  private held(): Set<number> {
    return new Set([...this.states].filter(([, state]) => state.pressed).map(([id]) => id));
  }

  private drain(id: number, state: ButtonState): void {
    if (state.timer !== undefined || state.queue.length === 0) return;
    const minimum = state.pressed ? 48 : 32;
    const delay = Math.max(0, minimum - (this.clock.now() - state.lastChange));
    if (delay > 0) {
      state.timer = this.clock.setTimeout(() => {
        state.timer = undefined;
        this.drain(id, state);
      }, delay);
      return;
    }
    state.pressed = state.queue.shift()!;
    state.lastChange = this.clock.now();
    this.send(id, state.pressed, this.held());
    this.drain(id, state);
  }
}
