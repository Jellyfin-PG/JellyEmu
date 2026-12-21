import type { AchievementDefinition, RetroKit } from '@grimmdev/retrokit';

type StandaloneRule = { id: number; memAddr: string };
type StandaloneActivity = { leaderboards: StandaloneRule[]; richPresence?: string };
type NativeBoardStream = { overflow: boolean; events: { id: number; type: number; value: number }[] };
type LocalBoard = {
  id: number;
  title: string;
  format?: string;
  lowerIsBetter?: boolean;
  status?: 'running' | 'canceled' | 'finished';
  value?: number;
};

export interface ServerLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  score: number;
  formattedScore: string;
  core?: string;
  updatedAt?: string;
}

export interface ServerLeaderboard {
  leaderboardId: number;
  title: string;
  format: string;
  lowerIsBetter: boolean;
  entries: ServerLeaderboardEntry[];
}

type StandaloneAchievementCore = RetroKit & {
  identifyAchievementMedia?(): Promise<string | null>;
  configureAchievementRules?(rules: readonly StandaloneRule[], activity?: StandaloneActivity): Promise<boolean>;
  getRichPresence?(): Promise<string | null>;
  drainLeaderboardEvents?(): Promise<NativeBoardStream | null>;
  drainAchievementUnlocks?(): Promise<number[]>;
  stopAchievementTracking?(): Promise<void>;
};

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
  awardSubmission?: 'pending' | 'rejected';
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
  liveUnlocks?: boolean;
  hardcoreUnavailable?: boolean;
  localLeaderboards?: LocalBoard[];
  localLeaderboardError?: boolean;
  serverLeaderboards?: ServerLeaderboard[];
  richPresence?: string;
}

type MemSize =
  | 'bit0' | 'bit1' | 'bit2' | 'bit3' | 'bit4' | 'bit5' | 'bit6' | 'bit7'
  | 'low4' | 'high4' | 'bitcount'
  | 'u8' | 'u16' | 'u24' | 'u32'
  | 'u16be' | 'u32be'
  | 'f32' | 'f32be' | 'f64'
  | 'recall'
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
  if (s === '{recall}') {
    return { kind: 'mem', size: 'recall', value: 0 };
  }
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

  // Float memory references: fF<hex> (32-bit LE), fH<hex> (32-bit BE), fM<hex> (64-bit LE)
  if ((s.startsWith('f') || s.startsWith('F')) && s.length >= 2) {
    const fType = s[1].toUpperCase();
    if (fType === 'F' || fType === 'H' || fType === 'M') {
      const addr = parseInt(s.slice(2).trim(), 16) || 0;
      const size: MemSize = fType === 'F' ? 'f32' : fType === 'H' ? 'f32be' : 'f64';
      return { kind, size, value: addr };
    }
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
      G: 'bitcount',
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
    return { kind: 'const', size: 'const', value: parseFloat(s.slice(1)) || 0 };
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
  const rawGroups = memAddr.split(/(?<!0[xX])S/);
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
    case 'bitcount': {
      let v = b0;
      v = v - ((v >> 1) & 0x55);
      v = (v & 0x33) + ((v >> 2) & 0x33);
      return ((v + (v >> 4)) & 0x0f);
    }
    case 'u8': return b0;
    case 'u16': return b0 | (b1 << 8);
    case 'u24': return b0 | (b1 << 8) | (b2 << 16);
    case 'u32': return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    case 'u16be': return (b0 << 8) | b1;
    case 'u32be': return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    case 'f32': {
      if (addr + 4 > buf.length) return 0;
      return new DataView(buf.buffer, buf.byteOffset + addr, 4).getFloat32(0, true);
    }
    case 'f32be': {
      if (addr + 4 > buf.length) return 0;
      return new DataView(buf.buffer, buf.byteOffset + addr, 4).getFloat32(0, false);
    }
    case 'f64': {
      if (addr + 8 > buf.length) return 0;
      return new DataView(buf.buffer, buf.byteOffset + addr, 8).getFloat64(0, true);
    }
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
  private watchedOffsets: Uint32Array = new Uint32Array(0);
  private hasIndirect = false;

  public load(items: PlayerAchievementItem[]): void {
    this.compiled.clear();
    this.unlockedIds.clear();
    this.prevRam = null;
    this.priorRam = null;
    this.hasIndirect = false;

    const offsets = new Set<number>();

    for (const item of items) {
      if (item.unlocked) {
        this.unlockedIds.add(item.id);
        continue;
      }
      if (item.memAddr) {
        const c = compileMemAddr(item.id, item.memAddr);
        if (c) {
          this.compiled.set(item.id, c);
          for (const g of c.groups) {
            for (const cond of g) {
              if (cond.flag === 'I') this.hasIndirect = true;
              for (const op of [cond.lhs, cond.rhs]) {
                if (op && (op.kind === 'delta' || op.kind === 'prior')) {
                  for (let b = 0; b < 4; b++) offsets.add((op.value + b) >>> 0);
                }
              }
            }
          }
        }
      }
    }

    this.watchedOffsets = Uint32Array.from(offsets);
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

    // Update Delta (prevRam) and Prior (priorRam) — scan only watched offsets unless indirect addressing is used
    if (this.hasIndirect) {
      if (ram.length >= 0x100000 && (ram.byteOffset & 3) === 0 && (ram.length & 3) === 0) {
        const words = ram.length >>> 2;
        const ram32 = new Uint32Array(ram.buffer, ram.byteOffset, words);
        const prev32 = new Uint32Array(this.prevRam.buffer, this.prevRam.byteOffset, words);
        const prior = this.priorRam!;
        const prev = this.prevRam;
        for (let w = 0; w < words; w++) {
          if (ram32[w] !== prev32[w]) {
            const base = w << 2;
            for (let b = 0; b < 4; b++) {
              const i = base + b;
              if (ram[i] !== prev[i]) {
                prior[i] = prev[i];
                prev[i] = ram[i];
              }
            }
          }
        }
      } else {
        for (let i = 0; i < ram.length; i++) {
          if (ram[i] !== this.prevRam[i]) {
            this.priorRam![i] = this.prevRam[i];
            this.prevRam[i] = ram[i];
          }
        }
      }
    } else {
      for (let k = 0; k < this.watchedOffsets.length; k++) {
        const i = this.watchedOffsets[k];
        if (i < ram.length && ram[i] !== this.prevRam[i]) {
          this.priorRam![i] = this.prevRam[i];
          this.prevRam[i] = ram[i];
        }
      }
    }
  }

  private evalOperand(op: ParsedOperand, ram: Uint8Array, indirectOffset: number, recallValue = 0): number {
    if (op.kind === 'const') return op.value;
    if (op.size === 'recall') return recallValue;
    let addr = (op.value + indirectOffset) >>> 0;
    const buf =
      op.kind === 'delta'
        ? this.prevRam!
        : op.kind === 'prior'
          ? this.priorRam!
          : ram;
    // PSP (32 MB RAM at 0x08000000..0x09FFFFFF): translate virtual/mirrored pointers into 0..0x01FFFFFF buffer offsets
    if (buf.length === 0x02000000 && addr >= buf.length) {
      const masked = addr & 0x1fffffff;
      if (masked >= 0x08000000 && masked < 0x0a000000) {
        addr = masked - 0x08000000;
      }
    }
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
    let recallValue = 0;
    let chainActive = false;
    let chainResult = true;
    let chainOp: 'N' | 'O' = 'N';
    let hitBonus = 0;
    let resetNext = false;

    const results: boolean[] = [];

    // First pass check for PauseIf (preserving AddAddress / AddSource / SubSource / Remember / AndNext / OrNext chains)
    {
      let pAdd = 0;
      let pInd = 0;
      let pRec = 0;
      let pChainActive = false;
      let pChainRes = true;
      let pChainOp: 'N' | 'O' = 'N';
      for (const c of group) {
        const lhs = this.evalOperand(c.lhs, ram, pInd, pRec) + pAdd;
        const rhs = c.rhs ? this.evalOperand(c.rhs, ram, pInd, pRec) : 0;
        pAdd = 0;
        pInd = 0;
        if (c.flag === 'I') {
          pInd = c.rhs ? combineArithmetic(lhs, c.op, rhs) : lhs;
          continue;
        }
        if (c.flag === 'A') {
          pAdd = c.rhs ? combineArithmetic(lhs, c.op, rhs) : lhs;
          continue;
        }
        if (c.flag === 'B') {
          pAdd = -(c.rhs ? combineArithmetic(lhs, c.op, rhs) : lhs);
          continue;
        }
        if (c.flag === 'K') {
          pRec = c.rhs ? combineArithmetic(lhs, c.op, rhs) : lhs;
          continue;
        }
        if (c.flag === 'N' || c.flag === 'O') {
          const cond = c.op ? compareValues(lhs, c.op, rhs) : lhs !== 0;
          const comb: boolean = pChainActive ? (pChainOp === 'N' ? pChainRes && cond : pChainRes || cond) : cond;
          pChainActive = true;
          pChainRes = comb;
          pChainOp = c.flag;
          continue;
        }
        if (c.flag === 'P') {
          const cond = c.op ? compareValues(lhs, c.op, rhs) : lhs !== 0;
          const comb: boolean = pChainActive ? (pChainOp === 'N' ? pChainRes && cond : pChainRes || cond) : cond;
          pChainActive = false;
          if (comb) {
            paused = true;
            break;
          }
          continue;
        }
        pChainActive = false;
      }
    }
    if (paused) return { passed: false, reset: false };

    for (const c of group) {
      if (c.flag === 'P') continue;

      if (resetNext) {
        c.hits = 0;
        resetNext = false;
      }

      const lhsVal = this.evalOperand(c.lhs, ram, indirectOffset, recallValue) + addSourceAcc;
      const rhsVal = c.rhs ? this.evalOperand(c.rhs, ram, indirectOffset, recallValue) : 0;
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
      if (c.flag === 'K') {
        recallValue = c.rhs ? combineArithmetic(lhsVal, c.op, rhsVal) : lhsVal;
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

type StandaloneAwardState = 'pending' | 'rejected';
type StandaloneAwardScope = {
  itemId: string;
  userId: string;
  username: string;
  core?: string;
  getUrl: (path: string) => string;
  getAuthHeaders: () => Record<string, string>;
  notify?: (n: any) => void;
};

export class RetroAchievementsService {
  private static volatileAwards = new Map<string, StandaloneAwardState>();
  private static evaluator = new RcheevosEvaluator();
  private static gbFlatBuf = new Uint8Array(0x10000);
  private static rafId: number | null = null;
  private static lastTickMs = 0;
  private static generation = 0;
  private static standaloneStop: (() => Promise<void>) | null = null;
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
    const generation = this.generation;
    const isStandaloneCore = !params.isLibretroCore && ['play', 'dolphin'].includes(params.core ?? '');
    const hardcoreUnavailable = isStandaloneCore && params.hardcore === true;
    const standalone = isStandaloneCore ? params.emu as StandaloneAchievementCore | undefined : undefined;
    const mediaHash = await standalone?.identifyAchievementMedia?.().catch(() => null);
    if (generation !== this.generation) return this.activeState;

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

    if (!params.hardcore) {
      void this.refreshServerLeaderboards(params.itemId, params.getUrl, params.getAuthHeaders);
    }

    try {
      const resp = await fetch(
        params.getUrl(`/jellyemu/retroachievements/list/${params.itemId}/${params.userId}${mediaHash ? `?mediaHash=${encodeURIComponent(mediaHash)}` : ''}`),
        { headers: params.getAuthHeaders() }
      );
      if (resp.ok) {
        const data = await resp.json();
        if (generation !== this.generation) return this.activeState;
        const items: PlayerAchievementItem[] = Array.isArray(data.achievements) ? data.achievements : [];
        const verifiedNative = Boolean(standalone && mediaHash && data.verifiedMediaHash === mediaHash && !params.hardcore);

        // If on a Libretro core and logged in, also fetch MemAddr via dorequest.php?r=patch
        const patchToken = params.connectToken || params.token;
        let activity: StandaloneActivity | undefined;
        const boardMeta = new Map<number, { title: string; format: string; lowerIsBetter: boolean }>();
        if ((params.isLibretroCore || verifiedNative) && data.gameId && params.username && patchToken) {
          try {
            const patchUrl = params.getUrl(
              `/jellyemu/retroachievements/dorequest.php?r=patch&g=${encodeURIComponent(data.gameId)}&u=${encodeURIComponent(params.username)}&t=${encodeURIComponent(patchToken)}`
            );
            const patchResp = await fetch(patchUrl, { headers: params.getAuthHeaders() });
            if (patchResp.ok) {
              const patchJson = await patchResp.json();
              const expectedConsole = params.core === 'play' ? 21 : 16;
              const patchData = patchJson?.PatchData;
              const patchAch = !verifiedNative || (Number(patchData?.ConsoleID) === expectedConsole && Number(patchData?.ID) === Number(data.gameId))
                ? patchData?.Achievements
                : null;
              if (verifiedNative && patchAch && patchJson?.Success !== false) {
                const leaderboards: StandaloneRule[] = [];
                const sizeLimit = 4 * 1024 * 1024;
                let size = 0;
                if (standalone?.drainLeaderboardEvents && Array.isArray(patchData?.Leaderboards)) {
                  for (const board of patchData.Leaderboards) {
                    const id = board?.ID;
                    const memAddr = board?.Mem;
                    if (!Number.isSafeInteger(id) || id <= 0 || id > 0xffffffff ||
                        board.Hidden === true || board.Hidden === 1 || boardMeta.has(id) ||
                        typeof memAddr !== 'string' || !memAddr.length ||
                        memAddr.length > 32768 || !/^[\x20-\x7e]+$/.test(memAddr)) continue;
                    size += memAddr.length + 16;
                    if (leaderboards.length >= 256 || size > sizeLimit) break;
                    leaderboards.push({ id, memAddr });
                    boardMeta.set(id, {
                      title: typeof board.Title === 'string' ? board.Title.slice(0, 160) : `Leaderboard ${id}`,
                      format: typeof board.Format === 'string' ? board.Format : 'VALUE',
                      lowerIsBetter: Boolean(board.LowerIsBetter),
                    });
                  }
                }
                const script = patchData?.RichPresencePatch;
                const richPresence = standalone?.getRichPresence && typeof script === 'string' &&
                  script.length <= 32768 && !script.includes('\0') ? script : undefined;
                if (leaderboards.length || richPresence) activity = { leaderboards, richPresence };
              }
              if (Array.isArray(patchAch)) {
                const memMap = new Map<number, string>();
                for (const pa of patchAch) {
                  if (pa?.ID && pa?.MemAddr && (!verifiedNative || Number(pa.Flags) === 3)) {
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

        if (generation !== this.generation) return this.activeState;
        this.activeState = {
          hasAchievements: Boolean(data.hasAchievements),
          requiresAuth: Boolean(data.requiresAuth),
          hardcoreUnavailable,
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
        if (this.isDebugEnabled()) {
          console.info(
            `[RetroAchievements] Loaded gameId=${data.gameId}, total=${items.length}, lockedWithMemAddr=${withMem}, isLibretro=${params.isLibretroCore}, hasConnectToken=${Boolean(params.connectToken)}`
          );
        }

        if (params.isLibretroCore && params.emu && withMem > 0) {
          this.startLoop(params);
        } else if (verifiedNative && standalone && mediaHash && params.connectToken &&
            params.username && params.itemId && params.userId && (withMem > 0 || activity)) {
          const rules = items.flatMap((item) =>
            !item.unlocked && item.memAddr ? [{ id: item.id, memAddr: item.memAddr }] : []
          );
          const session = await fetch(
            params.getUrl(`/jellyemu/retroachievements/standalone-session/${params.itemId}/${params.userId}?mediaHash=${encodeURIComponent(mediaHash)}&expectedAccount=${encodeURIComponent(params.username)}`),
            { method: 'POST', headers: params.getAuthHeaders() }
          );
          const sessionData = session.ok ? await session.json() : null;
          if (generation === this.generation && sessionData?.success === true &&
              Number(sessionData.gameId) === Number(data.gameId)) {
            let armed = await standalone.configureAchievementRules?.(rules, activity).catch(() => false);
            if (generation !== this.generation) return this.activeState;
            if (armed !== true && activity && rules.length) {
              // Bad activity data must not disable previously supported award rules.
              activity = undefined;
              armed = await standalone.configureAchievementRules?.(rules).catch(() => false);
              if (generation !== this.generation) return this.activeState;
            }
            const enabledActivity = armed === true ? activity : undefined;
            this.activeState.liveUnlocks = armed === true && rules.length > 0;
            if (enabledActivity) this.activeState.localLeaderboards = enabledActivity.leaderboards.map(({ id }) => {
              const meta = boardMeta.get(id);
              return {
                id,
                title: meta?.title ?? `Leaderboard ${id}`,
                format: meta?.format ?? 'VALUE',
                lowerIsBetter: meta?.lowerIsBetter ?? false,
              };
            });
            void this.refreshServerLeaderboards(params.itemId, params.getUrl, params.getAuthHeaders);
            this.startStandaloneLoop(standalone, mediaHash, generation, {
              ...params, itemId: params.itemId, userId: params.userId, username: params.username,
            }, items, new Set(rules.map(({ id }) => id)), armed === true, enabledActivity);
            this.emitState();
          }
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
    mediaHash?: string;
    expectedAccount?: string;
  }): Promise<{ success: boolean; error?: string; retryable?: boolean }> {
    const target = this.activeState.achievements.find((a) => a.id === params.achievementId);
    if (!target) return { success: false, error: 'Achievement not found' };
    if (target.unlocked) return { success: true };
    const generation = this.generation;

    // Prefer backend unlock endpoint (avoids CORS & works for non-libretro cores too)
    if (params.itemId && params.userId) {
      try {
        const resp = await fetch(
          params.getUrl(
            `/jellyemu/retroachievements/unlock/${params.itemId}/${params.userId}/${params.achievementId}?hardcore=${params.hardcore ? 'true' : 'false'}${params.mediaHash ? `&standalone=true&hash=${encodeURIComponent(params.mediaHash)}&expectedAccount=${encodeURIComponent(params.expectedAccount ?? '')}` : ''}`
          ),
          {
            method: 'POST',
            headers: params.getAuthHeaders(),
          }
        );
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.success === false || (params.mediaHash && data.success !== true)) {
          return {
            success: false,
            error: data.error || 'RetroAchievements rejected unlock',
            retryable: params.mediaHash ? data.retryable !== false : undefined,
          };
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

    // The remote success still counts if the player switched games while it was in flight.
    if (generation !== this.generation) return { success: true };
    this.evaluator.markUnlocked(params.achievementId);
    target.unlocked = true;
    delete target.awardSubmission;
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
    // 1. EmulatorJS v1.22+ built-in runtime method: Module.EmulatorJSGetMemoryData('RETRO_MEMORY_SYSTEM_RAM')
    if (mod && typeof mod.EmulatorJSGetMemoryData === 'function') {
      try {
        const wram: Uint8Array | undefined = mod.EmulatorJSGetMemoryData('RETRO_MEMORY_SYSTEM_RAM');
        if (wram && wram.length > 0) {
          const c = (core || '').toLowerCase();
          const isGb = ['gambatte', 'sameboy', 'tgbdual', 'gearboy'].some((k) => c.includes(k));
          if (isGb && wram.length <= 0x8000) {
            const flat = this.gbFlatBuf;
            flat.set(wram.subarray(0, Math.min(wram.length, 0x2000)), 0xc000);
            flat.set(wram.subarray(0, Math.min(wram.length, 0x1e00)), 0xe000);
            const sram: Uint8Array | undefined = mod.EmulatorJSGetMemoryData('RETRO_MEMORY_SAVE_RAM');
            if (sram && sram.length > 0) {
              flat.set(sram.subarray(0, Math.min(sram.length, 0x2000)), 0xa000);
            }
            ram = flat;
          } else {
            ram = wram;
          }
        }
      } catch (_) {}
    }

    // 2. Direct _retro_get_memory_data or cwrap('retro_get_memory_data') — zero-copy HEAPU8.subarray
    if (!ram && mod && mod.HEAPU8) {
      try {
        const getMemData =
          typeof mod._retro_get_memory_data === 'function'
            ? mod._retro_get_memory_data
            : typeof mod.cwrap === 'function'
              ? mod.cwrap('retro_get_memory_data', 'number', ['number'])
              : null;
        const getMemSize =
          typeof mod._retro_get_memory_size === 'function'
            ? mod._retro_get_memory_size
            : typeof mod.cwrap === 'function'
              ? mod.cwrap('retro_get_memory_size', 'number', ['number'])
              : null;
        if (getMemData && getMemSize) {
          const wramSize = getMemSize(2);
          const wramPtr = wramSize > 0 ? getMemData(2) : 0;
          if (wramPtr && wramSize > 0) {
            const wram = mod.HEAPU8.subarray(wramPtr, wramPtr + wramSize) as Uint8Array;
            const c = (core || '').toLowerCase();
            const isGb = ['gambatte', 'sameboy', 'tgbdual', 'gearboy'].some((k) => c.includes(k));
            if (isGb && wram.length <= 0x8000) {
              const flat = this.gbFlatBuf;
              flat.set(wram.subarray(0, Math.min(wram.length, 0x2000)), 0xc000);
              flat.set(wram.subarray(0, Math.min(wram.length, 0x1e00)), 0xe000);
              const sramSize = getMemSize(0);
              const sramPtr = sramSize > 0 ? getMemData(0) : 0;
              if (sramPtr && sramSize > 0) {
                const sram = mod.HEAPU8.subarray(sramPtr, sramPtr + Math.min(sramSize, 0x2000)) as Uint8Array;
                flat.set(sram, 0xa000);
              }
              ram = flat;
            } else {
              ram = wram;
            }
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

  private static lastRamLen = 0;
  private static ramInitialized = false;

  private static isDebugEnabled(): boolean {
    try {
      if (typeof window === 'undefined') return false;
      if ((window as any).JellyEmuDebug === true) return true;
      if (localStorage.getItem('jellyemu_debug') === '1') return true;
      return new URLSearchParams(window.location.search).get('debug') === '1';
    } catch {
      return false;
    }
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
      const minIntervalMs = this.lastRamLen >= 0x100000 ? 100 : 16;
      if (now - this.lastTickMs < minIntervalMs) return;
      this.lastTickMs = now;

      const emu = params.emu as any;
      const paused = typeof emu?.isPaused === 'function' ? emu.isPaused() : Boolean(emu?.isPaused);
      if (!emu || paused) return;
      const ram = this.readSystemRam(emu, params.core);
      if (ram) this.lastRamLen = ram.length;
      if (!loggedDiag) {
        loggedDiag = true;
        if (this.isDebugEnabled()) {
          const adapter = emu?._adapter;
          const mod = adapter?._module;
          console.info(
            '[RetroAchievements] Evaluator tick active (v2): ' +
              JSON.stringify({
                core: params.core,
                adapterName: adapter?.constructor?.name,
                hasAdapter: Boolean(adapter),
                hasModule: Boolean(mod),
                modKeys: mod ? Object.keys(mod).slice(0, 25) : [],
                hasRetroGetMem: typeof mod?._retro_get_memory_data === 'function',
                hasEjsGetMemData: typeof mod?.EmulatorJSGetMemoryData === 'function',
                hasCwrap: typeof mod?.cwrap === 'function',
                ramLength: ram?.length ?? 0
              })
          );
        }
      }
      if (!ram) return;
      // Do not evaluate achievements against uninitialized / all-zero RAM
      if (!this.ramInitialized) {
        for (let i = 0; i < ram.length; i++) {
          if (ram[i] !== 0) {
            this.ramInitialized = true;
            break;
          }
        }
        if (!this.ramInitialized) return;
      }

      this.evaluator.step(
        ram,
        (unlockedId) => {
          if (this.isDebugEnabled()) {
            console.info(`[RetroAchievements] Triggered natural unlock for achievement ${unlockedId}!`);
          }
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
          if (item && (item.progress?.current !== current || item.progress?.max !== max)) {
            item.progress = { current, max };
            this.emitState();
          }
        }
      );
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private static startStandaloneLoop(
    core: StandaloneAchievementCore,
    mediaHash: string,
    generation: number,
    params: StandaloneAwardScope,
    items: PlayerAchievementItem[],
    eligible: Set<number>,
    armed: boolean,
    activity?: StandaloneActivity
  ): void {
    const scope = JSON.stringify([params.getUrl('/jellyemu/retroachievements'), params.userId,
      params.username.toLowerCase(), params.itemId, mediaHash]);
    const keyFor = (id: number) => `jellyemu:ra-award:v1:${scope}:${id}`;
    const read = (id: number): StandaloneAwardState | undefined => {
      const key = keyFor(id);
      if (this.volatileAwards.has(key)) return this.volatileAwards.get(key);
      try {
        const state = globalThis.localStorage?.getItem(key);
        return state === 'pending' || state === 'rejected' ? state : undefined;
      } catch {
        return undefined;
      }
    };
    const write = (id: number, state?: StandaloneAwardState) => {
      const key = keyFor(id);
      try {
        if (!globalThis.localStorage) throw new Error('Storage unavailable');
        if (state) globalThis.localStorage.setItem(key, state);
        else globalThis.localStorage.removeItem(key);
        this.volatileAwards.delete(key);
      } catch {
        // Keep the in-memory retry alive even if browser storage is unavailable.
        if (state) this.volatileAwards.set(key, state);
        else this.volatileAwards.delete(key);
      }
    };
    const byId = new Map(items.map(item => [item.id, item]));
    const pending = new Map<number, { failures: number; next: number }>();
    for (const item of items) {
      const status = read(item.id);
      if (!status) continue;
      if (item.unlocked) write(item.id);
      else if (eligible.has(item.id)) {
        item.awardSubmission = status;
        if (status === 'pending') pending.set(item.id, { failures: 0, next: 0 });
      }
    }

    let timer: ReturnType<typeof setTimeout>;
    let nextActivityRead = 0;
    const poll = async () => {
      if (generation !== this.generation) return;
      try {
        const ids = armed ? await core.drainAchievementUnlocks?.() ?? [] : [];
        for (const id of ids) {
          const item = byId.get(id);
          if (eligible.has(id) && item && !item.unlocked && !pending.has(id) &&
              item.awardSubmission !== 'rejected') {
            // Persist before any HTTP request or UI update so a reload can resume the award.
            write(id, 'pending');
            pending.set(id, { failures: 0, next: 0 });
            item.awardSubmission = 'pending';
            if (generation === this.generation) this.emitState();
          }
        }
        if (generation !== this.generation) return;
        for (const [achievementId, retry] of pending) {
          if (generation !== this.generation) return;
          if (retry.next > Date.now()) continue;
          const result = await this.unlockAchievement({
            ...params, mediaHash, expectedAccount: params.username, achievementId, hardcore: false,
            onUnlocked: (achievement, hardcore) => core.emit('achievementUnlocked', { achievement, hardcore }),
          });
          if (result.success) {
            pending.delete(achievementId);
            write(achievementId);
          } else if (result.retryable === false) {
            pending.delete(achievementId);
            write(achievementId, 'rejected');
            const item = byId.get(achievementId);
            if (item) item.awardSubmission = 'rejected';
            if (generation === this.generation) this.emitState();
          } else {
            retry.failures = Math.min(retry.failures + 1, 6);
            retry.next = Date.now() + Math.min(60_000, 1000 * 2 ** retry.failures);
          }
        }
        if (activity && generation === this.generation && Date.now() >= nextActivityRead) {
          nextActivityRead = Date.now() + 1000;
          const boards = activity.leaderboards.length ? await core.drainLeaderboardEvents?.() : null;
          if (generation !== this.generation) return;
          const presence = activity.richPresence ? await core.getRichPresence?.() : null;
          if (generation !== this.generation) return;
          let changed = false;
          if (typeof presence === 'string' && presence !== (this.activeState.richPresence ?? '')) {
            this.activeState.richPresence = presence.slice(0, 256);
            changed = true;
          }
          if (boards?.overflow && !this.activeState.localLeaderboardError) {
            this.activeState.localLeaderboardError = true;
            for (const board of this.activeState.localLeaderboards ?? []) {
              delete board.status;
              delete board.value;
            }
            changed = true;
          }
          if (!this.activeState.localLeaderboardError) {
            for (const event of boards?.events ?? []) {
              const board = this.activeState.localLeaderboards?.find(({ id }) => id === event.id);
              if (!board || ![0, 1, 2].includes(event.type) || !Number.isInteger(event.value) ||
                  event.value < -2147483648 || event.value > 2147483647) continue;
              board.status = event.type === 0 ? 'running' : event.type === 1 ? 'canceled' : 'finished';
              board.value = event.type === 2 ? event.value : undefined;
              changed = true;
              if (event.type === 2 && params.itemId && params.userId) {
                void this.submitServerLeaderboardScore({
                  itemId: params.itemId,
                  userId: params.userId,
                  core: params.core,
                  board,
                  score: event.value,
                  getUrl: params.getUrl,
                  getAuthHeaders: params.getAuthHeaders,
                  notify: params.notify
                });
              }
            }
          }
          if (changed) this.emitState();
        }
      } catch (error) {
        console.warn('[RetroAchievements] Native unlock polling failed:', error);
      }
      if (generation === this.generation) timer = setTimeout(poll, 250);
    };
    this.standaloneStop = async () => {
      clearTimeout(timer);
      await core.stopAchievementTracking?.();
    };
    timer = setTimeout(poll, 250);
  }

  private static async refreshServerLeaderboards(
    itemId: string | undefined,
    getUrl: (path: string) => string,
    getAuthHeaders: () => Record<string, string>
  ): Promise<void> {
    if (!itemId) return;
    try {
      const resp = await fetch(getUrl(`/jellyemu/leaderboards/${encodeURIComponent(itemId)}`), {
        headers: getAuthHeaders()
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data?.leaderboards)) {
        this.activeState.serverLeaderboards = data.leaderboards;
        this.emitState();
      }
    } catch {
      // Ignore network errors for optional leaderboard sync
    }
  }

  private static async submitServerLeaderboardScore(params: {
    itemId: string;
    userId: string;
    core?: string;
    board: LocalBoard;
    score: number;
    getUrl: (path: string) => string;
    getAuthHeaders: () => Record<string, string>;
    notify?: (n: any) => void;
  }): Promise<void> {
    try {
      const resp = await fetch(
        params.getUrl(`/jellyemu/leaderboards/${encodeURIComponent(params.itemId)}/${encodeURIComponent(params.userId)}`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...params.getAuthHeaders()
          },
          body: JSON.stringify({
            leaderboardId: params.board.id,
            boardTitle: params.board.title,
            format: params.board.format || 'VALUE',
            lowerIsBetter: Boolean(params.board.lowerIsBetter),
            score: params.score,
            core: params.core || ''
          })
        }
      );
      if (resp.ok) {
        const res = await resp.json();
        if (res?.isNewBest) {
          params.notify?.({
            message: `New Server Best: ${params.board.title}`,
            subtext: `${res.formattedScore ?? params.score} (Rank #${res.rank ?? 1})`,
            icon: 'trophy',
            variant: 'success'
          });
        }
        await this.refreshServerLeaderboards(params.itemId, params.getUrl, params.getAuthHeaders);
      }
    } catch {
      // Ignore transient submission errors
    }
  }

  public static stopLoop(): void {
    ++this.generation;
    const stop = this.standaloneStop;
    this.standaloneStop = null;
    void stop?.().catch(() => {});
    if (this.activeState.liveUnlocks || this.activeState.localLeaderboards || this.activeState.richPresence) {
      this.activeState.liveUnlocks = false;
      delete this.activeState.localLeaderboards;
      delete this.activeState.localLeaderboardError;
      delete this.activeState.richPresence;
      this.emitState();
    }
    this.lastRamLen = 0;
    this.ramInitialized = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
