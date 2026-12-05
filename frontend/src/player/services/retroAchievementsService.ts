import type { AchievementDefinition, RetroKit } from '@grimmdev/retrokit';

export interface PlayerAchievementItem {
  id: number;
  title: string;
  description: string;
  points: number;
  badgeName?: string;
  badgeUrl?: string;
  unlocked: boolean;
  unlockedHardcore?: boolean;
  dateEarned?: string | null;
  dateEarnedHardcore?: string | null;
  displayOrder?: number;
  type?: string | null;
  memAddr?: string;
  progress?: {
    current: number;
    max: number;
  };
}

export interface PlayerAchievementsState {
  hasAchievements: boolean;
  requiresAuth?: boolean;
  gameId: string | null;
  gameName: string;
  raGameUrl?: string;
  numUnlocked: number;
  numTotal: number;
  progressPercent: number;
  achievements: PlayerAchievementItem[];
  isLibretroCore: boolean;
}

type MemSize =
  | 'bit0' | 'bit1' | 'bit2' | 'bit3' | 'bit4' | 'bit5' | 'bit6' | 'bit7'
  | 'low4' | 'high4'
  | 'u8' | 'u16' | 'u24' | 'u32'
  | 'u16be' | 'u32be'
  | 'const';

interface ParsedOperand {
  kind: 'mem' | 'delta' | 'prior' | 'bcd' | 'const';
  size: MemSize;
  value: number; // address for mem/delta/prior/bcd, literal for const
}

interface ParsedCondition {
  flag: string; // '', 'R', 'P', 'A', 'B', 'C', 'D', 'N', 'O', 'M', 'Q', 'G', 'T', 'I', 'Z'
  lhs: ParsedOperand;
  op: string; // '=', '!=', '<', '<=', '>', '>=', '+', '-', '*', '/', '&', '^', ''
  rhs: ParsedOperand | null;
  requiredHits: number;
  hits: number;
}

interface CompiledAchievement {
  id: number;
  groups: ParsedCondition[][]; // groups[0] = core, groups[1..] = alt
}

function parseOperand(raw: string): ParsedOperand {
  let s = raw.trim();
  let kind: ParsedOperand['kind'] = 'mem';

  if (s.startsWith('d') || s.startsWith('D')) {
    kind = 'delta';
    s = s.slice(1);
  } else if (s.startsWith('p') || s.startsWith('P')) {
    kind = 'prior';
    s = s.slice(1);
  } else if (s.startsWith('b') || s.startsWith('B')) {
    kind = 'bcd';
    s = s.slice(1);
  }

  if (s.startsWith('0x') || s.startsWith('0X')) {
    const body = s.slice(2);
    const prefix = body[0]?.toUpperCase();
    const map: Record<string, MemSize> = {
      M: 'bit0',
      N: 'bit1',
      O: 'bit2',
      P: 'bit3',
      Q: 'bit4',
      R: 'bit5',
      S: 'bit6',
      T: 'bit7',
      K: 'low4',
      U: 'high4',
      H: 'u8',
      ' ': 'u16',
      W: 'u24',
      X: 'u32',
      I: 'u16be',
      J: 'u32be',
    };
    if (prefix && map[prefix]) {
      const addr = parseInt(body.slice(1).trim(), 16) || 0;
      return { kind, size: map[prefix], value: addr };
    }
    const addr = parseInt(body.trim(), 16) || 0;
    return { kind, size: 'u16', value: addr };
  }

  if (s.startsWith('h') || s.startsWith('H')) {
    return { kind: 'const', size: 'const', value: parseInt(s.slice(1), 16) || 0 };
  }
  if (s.startsWith('v') || s.startsWith('V')) {
    return { kind: 'const', size: 'const', value: parseInt(s.slice(1), 10) || 0 };
  }
  if (s.startsWith('f') || s.startsWith('F')) {
    return { kind: 'const', size: 'const', value: Math.trunc(parseFloat(s.slice(1)) || 0) };
  }
  return { kind: 'const', size: 'const', value: parseInt(s, 10) || 0 };
}

function parseCondition(token: string): ParsedCondition | null {
  let s = token.trim();
  if (!s) return null;

  let flag = '';
  const colonIdx = s.indexOf(':');
  if (colonIdx === 1) {
    flag = s[0].toUpperCase();
    s = s.slice(2);
  }

  let requiredHits = 0;
  const parenMatch = s.match(/\((\d+)\)\s*$/);
  const dotMatch = s.match(/\.(\d+)\.\s*$/);
  if (parenMatch) {
    requiredHits = parseInt(parenMatch[1], 10) || 0;
    s = s.slice(0, parenMatch.index);
  } else if (dotMatch) {
    requiredHits = parseInt(dotMatch[1], 10) || 0;
    s = s.slice(0, dotMatch.index);
  }

  const ops = ['<=', '>=', '!=', '==', '=', '<', '>', '+', '-', '*', '/', '&', '^'];
  let foundOp = '';
  let opIdx = -1;
  for (const op of ops) {
    const idx = s.indexOf(op);
    if (idx > 0) {
      foundOp = op === '==' ? '=' : op;
      opIdx = idx;
      break;
    }
  }

  if (opIdx === -1) {
    return {
      flag,
      lhs: parseOperand(s),
      op: '',
      rhs: null,
      requiredHits,
      hits: 0,
    };
  }

  const opLen = s.startsWith('==', opIdx) ? 2 : foundOp.length;
  const lhsRaw = s.slice(0, opIdx);
  const rhsRaw = s.slice(opIdx + opLen);
  return {
    flag,
    lhs: parseOperand(lhsRaw),
    op: foundOp,
    rhs: parseOperand(rhsRaw),
    requiredHits,
    hits: 0,
  };
}

function compileMemAddr(id: number, memAddr: string): CompiledAchievement | null {
  if (!memAddr || !memAddr.trim()) return null;
  const rawGroups = memAddr.split('S');
  const groups: ParsedCondition[][] = [];
  for (const g of rawGroups) {
    const conds: ParsedCondition[] = [];
    for (const part of g.split('_')) {
      const c = parseCondition(part);
      if (c) conds.push(c);
    }
    groups.push(conds);
  }
  return groups.some((g) => g.length > 0) ? { id, groups } : null;
}

function readFromBuffer(buf: Uint8Array, addr: number, size: MemSize): number {
  if (addr < 0 || addr >= buf.length) return 0;
  const b0 = buf[addr] ?? 0;
  const b1 = buf[addr + 1] ?? 0;
  const b2 = buf[addr + 2] ?? 0;
  const b3 = buf[addr + 3] ?? 0;
  switch (size) {
    case 'bit0': return (b0 >> 0) & 1;
    case 'bit1': return (b0 >> 1) & 1;
    case 'bit2': return (b0 >> 2) & 1;
    case 'bit3': return (b0 >> 3) & 1;
    case 'bit4': return (b0 >> 4) & 1;
    case 'bit5': return (b0 >> 5) & 1;
    case 'bit6': return (b0 >> 6) & 1;
    case 'bit7': return (b0 >> 7) & 1;
    case 'low4': return b0 & 0x0f;
    case 'high4': return (b0 >> 4) & 0x0f;
    case 'u8': return b0;
    case 'u16': return b0 | (b1 << 8);
    case 'u24': return b0 | (b1 << 8) | (b2 << 16);
    case 'u32': return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    case 'u16be': return (b0 << 8) | b1;
    case 'u32be': return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    default: return 0;
  }
}

function fromBcd(val: number): number {
  let result = 0;
  let mult = 1;
  let v = val >>> 0;
  while (v > 0) {
    result += (v & 0x0f) * mult;
    mult *= 10;
    v >>>= 4;
  }
  return result;
}

function compareValues(lhs: number, op: string, rhs: number): boolean {
  switch (op) {
    case '=': return lhs === rhs;
    case '!=': return lhs !== rhs;
    case '<': return lhs < rhs;
    case '<=': return lhs <= rhs;
    case '>': return lhs > rhs;
    case '>=': return lhs >= rhs;
    default: return false;
  }
}

function combineArithmetic(lhs: number, op: string, rhs: number): number {
  switch (op) {
    case '+': return lhs + rhs;
    case '-': return lhs - rhs;
    case '*': return lhs * rhs;
    case '/': return rhs === 0 ? 0 : Math.trunc(lhs / rhs);
    case '&': return (lhs & rhs) >>> 0;
    case '^': return (lhs ^ rhs) >>> 0;
    default: return lhs;
  }
}

/**
 * Evaluates RetroAchievements MemAddr logic against live Libretro WASM RAM.
 */
export class RcheevosEvaluator {
  private compiled = new Map<number, CompiledAchievement>();
  private unlockedIds = new Set<number>();
  private prevRam: Uint8Array | null = null;
  private priorRam: Uint8Array | null = null;

  public load(items: PlayerAchievementItem[]): void {
    this.compiled.clear();
    this.unlockedIds.clear();
    this.prevRam = null;
    this.priorRam = null;

    for (const item of items) {
      if (item.unlocked) {
        this.unlockedIds.add(item.id);
        continue;
      }
      if (item.memAddr) {
        const c = compileMemAddr(item.id, item.memAddr);
        if (c) this.compiled.set(item.id, c);
      }
    }
  }

  public markUnlocked(id: number): void {
    this.unlockedIds.add(id);
    this.compiled.delete(id);
  }

  public step(
    ram: Uint8Array,
    onUnlock: (id: number) => void,
    onProgress?: (id: number, current: number, max: number) => void
  ): void {
    if (this.compiled.size === 0 || ram.length === 0) return;

    if (!this.prevRam || this.prevRam.length !== ram.length) {
      this.prevRam = new Uint8Array(ram);
      this.priorRam = new Uint8Array(ram);
    }

    for (const [id, ach] of this.compiled.entries()) {
      if (this.unlockedIds.has(id)) continue;

      let resetAll = false;
      const groupResults: boolean[] = [];

      for (const group of ach.groups) {
        const res = this.evalGroup(group, ram, (cur, max) => onProgress?.(id, cur, max));
        if (res.reset) resetAll = true;
        groupResults.push(res.passed);
      }

      if (resetAll) {
        for (const group of ach.groups) {
          for (const c of group) c.hits = 0;
        }
        continue;
      }

      const coreOk = groupResults[0] ?? false;
      const altOk = groupResults.length <= 1 || groupResults.slice(1).some(Boolean);
      if (coreOk && altOk) {
        this.unlockedIds.add(id);
        this.compiled.delete(id);
        onUnlock(id);
      }
    }

    // Update Delta (prevRam) and Prior (priorRam)
    for (let i = 0; i < ram.length; i++) {
      if (ram[i] !== this.prevRam[i]) {
        this.priorRam![i] = this.prevRam[i];
        this.prevRam[i] = ram[i];
      }
    }
  }

  private evalOperand(op: ParsedOperand, ram: Uint8Array, indirectOffset: number): number {
    if (op.kind === 'const') return op.value;
    const addr = (op.value + indirectOffset) >>> 0;
    const buf =
      op.kind === 'delta'
        ? this.prevRam!
        : op.kind === 'prior'
          ? this.priorRam!
          : ram;
    const raw = readFromBuffer(buf, addr, op.size);
    return op.kind === 'bcd' ? fromBcd(raw) : raw;
  }

  private evalGroup(
    group: ParsedCondition[],
    ram: Uint8Array,
    onMeasured: (current: number, max: number) => void
  ): { passed: boolean; reset: boolean } {
    if (group.length === 0) return { passed: true, reset: false };

    let paused = false;
    let reset = false;
    let addSourceAcc = 0;
    let indirectOffset = 0;
    let chainActive = false;
    let chainResult = true;
    let chainOp: 'N' | 'O' = 'N';
    let hitBonus = 0;
    let resetNext = false;

    const results: boolean[] = [];

    // First pass check for PauseIf
    for (const c of group) {
      if (c.flag === 'P') {
        const lhs = this.evalOperand(c.lhs, ram, 0);
        const rhs = c.rhs ? this.evalOperand(c.rhs, ram, 0) : 0;
        if (compareValues(lhs, c.op, rhs)) {
          paused = true;
          break;
        }
      }
    }
    if (paused) return { passed: false, reset: false };

    for (const c of group) {
      if (c.flag === 'P') continue;

      if (resetNext) {
        c.hits = 0;
        resetNext = false;
      }

      const lhsVal = this.evalOperand(c.lhs, ram, indirectOffset) + addSourceAcc;
      const rhsVal = c.rhs ? this.evalOperand(c.rhs, ram, indirectOffset) : 0;
      addSourceAcc = 0;
      indirectOffset = 0;

      if (c.flag === 'I') {
        indirectOffset = c.rhs ? combineArithmetic(lhsVal, c.op, rhsVal) : lhsVal;
        continue;
      }
      if (c.flag === 'A') {
        addSourceAcc = c.rhs ? combineArithmetic(lhsVal, c.op, rhsVal) : lhsVal;
        continue;
      }
      if (c.flag === 'B') {
        addSourceAcc = -(c.rhs ? combineArithmetic(lhsVal, c.op, rhsVal) : lhsVal);
        continue;
      }

      const condTrue = c.op ? compareValues(lhsVal, c.op, rhsVal) : lhsVal !== 0;

      if (c.flag === 'C') {
        if (condTrue) hitBonus += 1;
        continue;
      }
      if (c.flag === 'D') {
        if (condTrue) hitBonus -= 1;
        continue;
      }
      if (c.flag === 'Z') {
        if (condTrue) resetNext = true;
        continue;
      }

      const combined: boolean = chainActive
        ? chainOp === 'N'
          ? chainResult && condTrue
          : chainResult || condTrue
        : condTrue;

      if (c.flag === 'N' || c.flag === 'O') {
        chainActive = true;
        chainResult = combined;
        chainOp = c.flag;
        continue;
      }

      chainActive = false;

      if (c.flag === 'R') {
        if (combined) reset = true;
        continue;
      }

      if (c.flag === 'M' || c.flag === 'G') {
        const target = c.requiredHits > 0 ? c.requiredHits : Math.max(1, rhsVal);
        if (c.requiredHits > 0) {
          if (combined && c.hits < c.requiredHits) c.hits += 1;
          onMeasured(c.hits, target);
        } else {
          onMeasured(lhsVal, target);
        }
      }

      if (c.requiredHits > 0) {
        if (combined && c.hits < c.requiredHits) {
          c.hits += 1 + hitBonus;
          if (c.hits < 0) c.hits = 0;
        }
        hitBonus = 0;
        results.push(c.hits >= c.requiredHits);
      } else {
        hitBonus = 0;
        results.push(combined);
      }
    }

    return {
      passed: results.length === 0 ? false : results.every(Boolean),
      reset,
    };
  }
}

export class RetroAchievementsService {
  private static evaluator = new RcheevosEvaluator();
  private static rafId: number | null = null;
  private static lastTickMs = 0;
  private static activeState: PlayerAchievementsState = {
    hasAchievements: false,
    gameId: null,
    gameName: '',
    numUnlocked: 0,
    numTotal: 0,
    progressPercent: 0,
    achievements: [],
    isLibretroCore: false,
  };
  private static listeners = new Set<(state: PlayerAchievementsState) => void>();

  public static getState(): PlayerAchievementsState {
    return this.activeState;
  }

  public static subscribe(fn: (state: PlayerAchievementsState) => void): () => void {
    this.listeners.add(fn);
    fn(this.activeState);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private static emitState(): void {
    const snapshot = {
      ...this.activeState,
      achievements: [...this.activeState.achievements],
    };
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public static async initializeForGame(params: {
    itemId?: string;
    userId?: string;
    gameName?: string;
    core?: string;
    isLibretroCore: boolean;
    getUrl: (path: string) => string;
    getAuthHeaders: () => Record<string, string>;
    emu?: RetroKit | null;
    username?: string;
    token?: string;
    connectToken?: string;
    hardcore?: boolean;
  }): Promise<PlayerAchievementsState> {
    this.stopLoop();

    if (!params.itemId || !params.userId) {
      this.activeState = {
        hasAchievements: false,
        gameId: null,
        gameName: params.gameName || '',
        numUnlocked: 0,
        numTotal: 0,
        progressPercent: 0,
        achievements: [],
        isLibretroCore: params.isLibretroCore,
      };
      this.emitState();
      return this.activeState;
    }

    try {
      const resp = await fetch(
        params.getUrl(`/jellyemu/retroachievements/list/${params.itemId}/${params.userId}`),
        { headers: params.getAuthHeaders() }
      );
      if (resp.ok) {
        const data = await resp.json();
        const items: PlayerAchievementItem[] = Array.isArray(data.achievements) ? data.achievements : [];

        // If on a Libretro core and logged in, also fetch MemAddr via dorequest.php?r=patch
        const patchToken = params.connectToken || params.token;
        if (params.isLibretroCore && data.gameId && params.username && patchToken) {
          try {
            const patchUrl = params.getUrl(
              `/jellyemu/retroachievements/dorequest.php?r=patch&g=${encodeURIComponent(data.gameId)}&u=${encodeURIComponent(params.username)}&t=${encodeURIComponent(patchToken)}`
            );
            const patchResp = await fetch(patchUrl, { headers: params.getAuthHeaders() });
            if (patchResp.ok) {
              const patchJson = await patchResp.json();
              const patchAch = patchJson?.PatchData?.Achievements;
              if (Array.isArray(patchAch)) {
                const memMap = new Map<number, string>();
                for (const pa of patchAch) {
                  if (pa?.ID && pa?.MemAddr) {
                    memMap.set(Number(pa.ID), String(pa.MemAddr));
                  }
                }
                  for (const item of items) {
                    const mem = memMap.get(item.id);
                    if (mem) item.memAddr = mem;
                  }
                } else {
                  console.warn('[RetroAchievements] r=patch returned no Achievements:', patchJson);
                }
              }
            } catch (err) {
              console.warn('[RetroAchievements] r=patch error:', err);
            }
          } else if (params.isLibretroCore && data.gameId) {
            console.warn('[RetroAchievements] Skipping r=patch (missing username or token).');
          }

        this.activeState = {
          hasAchievements: Boolean(data.hasAchievements),
          requiresAuth: Boolean(data.requiresAuth),
          gameId: data.gameId ?? null,
          gameName: data.gameName || params.gameName || '',
          raGameUrl: data.raGameUrl,
          numUnlocked: Number(data.numUnlocked || 0),
          numTotal: Number(data.numTotal || items.length),
          progressPercent: Number(data.progressPercent || 0),
          achievements: items,
          isLibretroCore: params.isLibretroCore,
        };

        this.evaluator.load(items);
        this.emitState();

        const withMem = items.filter((i) => !i.unlocked && i.memAddr).length;
        console.info(
          `[RetroAchievements] Loaded gameId=${data.gameId}, total=${items.length}, lockedWithMemAddr=${withMem}, isLibretro=${params.isLibretroCore}, hasConnectToken=${Boolean(params.connectToken)}`
        );

        if (params.isLibretroCore && params.emu && withMem > 0) {
          this.startLoop(params);
        }
        return this.activeState;
      }
    } catch (_) {}

    return this.activeState;
  }

  public static syncFromRetroKitLoaded(loaded: AchievementDefinition[]): void {
    if (!loaded || loaded.length === 0) return;
    if (this.activeState.achievements.length === 0) {
      const items: PlayerAchievementItem[] = loaded.map((a) => ({ ...a }));
      const numUnlocked = items.filter((i) => i.unlocked).length;
      const numTotal = items.length;
      this.activeState = {
        ...this.activeState,
        hasAchievements: numTotal > 0,
        numUnlocked,
        numTotal,
        progressPercent: numTotal > 0 ? Math.round((numUnlocked / numTotal) * 100) : 0,
        achievements: items,
      };
      this.emitState();
    }
  }

  public static async unlockAchievement(params: {
    achievementId: number;
    itemId?: string;
    userId?: string;
    hardcore?: boolean;
    getUrl: (path: string) => string;
    getAuthHeaders: () => Record<string, string>;
    emu?: RetroKit | null;
    onUnlocked?: (achievement: PlayerAchievementItem, hardcore: boolean) => void;
  }): Promise<{ success: boolean; error?: string }> {
    const target = this.activeState.achievements.find((a) => a.id === params.achievementId);
    if (!target) return { success: false, error: 'Achievement not found' };
    if (target.unlocked) return { success: true };

    // Prefer backend unlock endpoint (avoids CORS & works for non-libretro cores too)
    if (params.itemId && params.userId) {
      try {
        const resp = await fetch(
          params.getUrl(
            `/jellyemu/retroachievements/unlock/${params.itemId}/${params.userId}/${params.achievementId}?hardcore=${params.hardcore ? 'true' : 'false'}`
          ),
          {
            method: 'POST',
            headers: params.getAuthHeaders(),
          }
        );
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.success === false) {
          return { success: false, error: data.error || 'RetroAchievements rejected unlock' };
        }
      } catch (err: any) {
        return { success: false, error: err?.message || 'Network error unlocking achievement' };
      }
    } else if (params.emu) {
      await params.emu.achievements.unlock(
        params.achievementId,
        params.getUrl('/jellyemu/retroachievements/dorequest.php')
      );
    }

    this.evaluator.markUnlocked(params.achievementId);
    target.unlocked = true;
    if (params.hardcore) target.unlockedHardcore = true;
    target.dateEarned = new Date().toISOString();

    const numUnlocked = this.activeState.achievements.filter((a) => a.unlocked).length;
    const numTotal = this.activeState.numTotal || this.activeState.achievements.length;
    this.activeState = {
      ...this.activeState,
      numUnlocked,
      progressPercent: numTotal > 0 ? Math.round((numUnlocked / numTotal) * 100) : 0,
    };
    this.emitState();
    params.onUnlocked?.(target, Boolean(params.hardcore));
    return { success: true };
  }

  private static readSystemRam(emu: any, core?: string): Uint8Array | null {
    const adapter = emu?._adapter;
    if (!adapter) return null;

    // Prefer Libretro RETRO_MEMORY_SYSTEM_RAM (id = 2) over adapter.rawReadMemory (which uses id = 0 SAVE_RAM)
    const mod = adapter._module;
    let ram: Uint8Array | null = null;
    if (mod && typeof mod._retro_get_memory_data === 'function' && typeof mod._retro_get_memory_size === 'function' && mod.HEAPU8) {
      try {
        const wramSize = mod._retro_get_memory_size(2);
        const wramPtr = wramSize > 0 ? mod._retro_get_memory_data(2) : 0;
        if (wramPtr && wramSize > 0) {
          const wram = new Uint8Array(mod.HEAPU8.buffer, wramPtr, wramSize).slice();
          const c = (core || '').toLowerCase();
          const isGb = ['gambatte', 'sameboy', 'tgbdual', 'gearboy'].some((k) => c.includes(k));
          // GB/GBC MemAddr maps WRAM at 0xC000-0xDFFF in a 64KB address space
          if (isGb && wram.length <= 0x8000) {
            const flat = new Uint8Array(0x10000);
            const copyLen = Math.min(wram.length, 0x2000);
            flat.set(wram.subarray(0, copyLen), 0xc000);
            // Echo RAM 0xE000-0xFDFF mirrors 0xC000-0xDDFF
            flat.set(wram.subarray(0, Math.min(wram.length, 0x1e00)), 0xe000);
            const sramSize = mod._retro_get_memory_size(0);
            const sramPtr = sramSize > 0 ? mod._retro_get_memory_data(0) : 0;
            if (sramPtr && sramSize > 0) {
              const sram = new Uint8Array(mod.HEAPU8.buffer, sramPtr, Math.min(sramSize, 0x2000));
              flat.set(sram, 0xa000);
            }
            ram = flat;
          } else {
            ram = wram;
          }
        }
      } catch (_) {}
    }

    if (!ram && typeof adapter.rawGetMemorySize === 'function' && typeof adapter.rawReadMemory === 'function') {
      const size = adapter.rawGetMemorySize();
      if (size > 0) ram = adapter.rawReadMemory(0, size);
    }

    return ram;
  }

  private static startLoop(params: {
    itemId?: string;
    userId?: string;
    core?: string;
    hardcore?: boolean;
    getUrl: (path: string) => string;
    getAuthHeaders: () => Record<string, string>;
    emu?: RetroKit | null;
  }): void {
    let loggedDiag = false;
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (now - this.lastTickMs < 16) return;
      this.lastTickMs = now;

      const emu = params.emu as any;
      const paused = typeof emu?.isPaused === 'function' ? emu.isPaused() : Boolean(emu?.isPaused);
      if (!emu || paused) return;
      const ram = this.readSystemRam(emu, params.core);
      if (!loggedDiag) {
        loggedDiag = true;
        const adapter = emu?._adapter;
        const mod = adapter?._module;
        console.info('[RetroAchievements] Evaluator tick active:', {
          core: params.core,
          hasAdapter: Boolean(adapter),
          hasModule: Boolean(mod),
          hasRetroGetMem: typeof mod?._retro_get_memory_data === 'function',
          wram2Size: typeof mod?._retro_get_memory_size === 'function' ? mod._retro_get_memory_size(2) : null,
          ramLength: ram?.length ?? 0
        });
      }
      if (!ram) return;

      this.evaluator.step(
        ram,
        (unlockedId) => {
          this.unlockAchievement({
            achievementId: unlockedId,
            itemId: params.itemId,
            userId: params.userId,
            hardcore: params.hardcore,
            getUrl: params.getUrl,
            getAuthHeaders: params.getAuthHeaders,
            emu: params.emu,
            onUnlocked: (ach, hc) => {
              emu.emit?.('achievementUnlocked', { achievement: ach, hardcore: hc });
            },
          });
        },
        (achId, current, max) => {
          const item = this.activeState.achievements.find((a) => a.id === achId);
          if (item) {
            item.progress = { current, max };
            this.emitState();
          }
        }
      );
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public static stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
