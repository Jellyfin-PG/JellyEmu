import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../node_modules/typescript/lib/typescript.js';

const code = ts.transpileModule(
  fs.readFileSync(new URL('../src/player/services/retroAchievementsService.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
).outputText;
const hash = '0123456789abcdef0123456789abcdef';
const items = [{ id: 77, title: 'Memory fixture', description: '', points: 5, unlocked: false }];

function makeFixture({ core = 'play', verified = true, hardcore = false, awardSuccess = true,
  flags = 3, storage = new Map(), nativeTrigger = true, username = 'test', retryable = true,
  activity = false, session = true, validConsole = true, rejectActivity = false, overflow = false } = {}) {
  const calls = [];
  const boardCalls = [];
  const timers = new Map();
  const configured = [];
  const configuredActivity = [];
  const toasts = [];
  let trigger = nativeTrigger;
  let now = 0;
  let succeeds = awardSuccess;
  let timerId = 0;
  let stops = 0;
  const emu = {
    identifyAchievementMedia: async () => hash,
    configureAchievementRules: async (rules, extras) => {
      configured.push(JSON.parse(JSON.stringify(rules)));
      if (extras) configuredActivity.push(JSON.parse(JSON.stringify(extras)));
      return !(extras && rejectActivity);
    },
    ...(activity ? {
      getRichPresence: async () => 'Score 42',
      drainLeaderboardEvents: async () => ({
        overflow, events: [
          { id: 91, type: 2, value: 42 },
          { id: 92, type: 2, value: 999 },
        ],
      }),
    } : {}),
    drainAchievementUnlocks: async () => {
      if (!trigger) return [];
      trigger = false;
      return [77];
    },
    stopAchievementTracking: async () => { ++stops; },
    emit: (name, payload) => toasts.push([name, payload.achievement.id]),
  };
  const fetch = async (url, options) => {
    const p = new URL(url, 'https://jellyemu.test');
    if (p.pathname.includes('/jellyemu/leaderboards/')) {
      boardCalls.push([p, options?.method ?? 'GET']);
      if ((options?.method ?? 'GET') === 'POST') {
        return Response.json({ success: true, isNewBest: true, rank: 1, formattedScore: '42' });
      }
      return Response.json({ leaderboards: [] });
    }
    calls.push([p, options?.method ?? 'GET']);
    if (p.pathname.includes('/list/')) {
      return Response.json({ hasAchievements: true, gameId: '41', verifiedMediaHash: verified ? hash : null, achievements: items });
    }
    if (p.searchParams.get('r') === 'patch') {
      return Response.json({ PatchData: {
        ID: 41, ConsoleID: validConsole ? (core === 'play' ? 21 : 16) : 1,
        Achievements: [{ ID: 77, Flags: flags, MemAddr: '0xH000000=1' }],
        ...(activity ? { RichPresencePatch: 'Display:\nScore',
          Leaderboards: [
            { ID: 91, Title: 'Fixture Board', Mem: 'STA:fixture' },
            { ID: 92, Title: 'Hidden', Mem: 'STA:hidden', Hidden: 1 },
          ],
        } : {}),
      } });
    }
    if (p.pathname.includes('/standalone-session/')) {
      assert.equal(p.searchParams.get('expectedAccount'), username);
      return session ? Response.json({ success: true, gameId: '41' }) : Response.json({}, { status: 409 });
    }
    if (p.pathname.includes('/unlock/')) return Response.json({ success: succeeds, retryable });
    throw Error('Unexpected request: ' + url);
  };
  const context = {
    exports: {}, fetch, console,
    Date: class extends Date { static now() { return now; } },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    setTimeout: (fn) => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: (id) => timers.delete(id),
  };
  vm.runInNewContext(code, context);
  const service = context.exports.RetroAchievementsService;
  const params = {
    itemId: 'item', userId: 'user', core, hardcore, isLibretroCore: false, emu,
    getUrl: (p) => p, getAuthHeaders: () => ({}), username, connectToken: 'fixture-token',
  };
  return { service, params, calls, boardCalls, configured, configuredActivity, toasts, timers, storage, getStops: () => stops,
    allowAward: () => { succeeds = true; }, poll: async (advance = 60_001) => {
    now += advance;
    const [id, run] = timers.entries().next().value;
    timers.delete(id);
    await run();
  } };
}

for (const core of ['play', 'dolphin']) {
  test(core + ': verified session submits only after native trigger and reports accepted awards', async () => {
    const f = makeFixture({ core });
    await f.service.initializeForGame(f.params);
    assert.equal(f.service.getState().liveUnlocks, true);
    assert.deepEqual(f.configured, [[{ id: 77, memAddr: '0xH000000=1' }]]);
    assert.equal(f.calls.length, 3);
    assert.equal(f.calls[0][0].searchParams.get('mediaHash'), hash);
    assert.equal(f.calls[2][1], 'POST');
    assert.equal(f.service.getState().achievements[0].unlocked, false);
    await f.poll();
    assert.equal(f.calls[3][0].searchParams.get('hash'), hash);
    assert.equal(f.calls[3][0].searchParams.get('hardcore'), 'false');
    assert.equal(f.service.getState().achievements[0].unlocked, true);
    assert.deepEqual(f.toasts, [['achievementUnlocked', 77]]);
    await f.poll();
    assert.equal(f.calls.length, 4);
    f.service.stopLoop();
    assert.equal(f.timers.size, 0);
    assert.equal(f.getStops(), 1);
  });
}
test('metadata only, Hardcore and unofficial rules never arm native tracking', async () => {
  for (const options of [{ verified: false }, { core: 'play', hardcore: true },
    { core: 'dolphin', hardcore: true }, { flags: 5 }]) {
    const f = makeFixture(options);
    await f.service.initializeForGame(f.params);
    assert.notEqual(f.service.getState().liveUnlocks, true);
    assert.equal(f.service.getState().hasAchievements, true);
    assert.equal(f.service.getState().hardcoreUnavailable, options.hardcore === true);
    if (options.hardcore) assert.equal(f.calls.length, 1); // List only; no award or session.
    assert.deepEqual(f.configured, []);
    assert.equal(f.timers.size, 0);
  }
});
test('an explicit rejection is visible and does not mark the achievement unlocked', async () => {
  const f = makeFixture({ awardSuccess: false, retryable: false });
  await f.service.initializeForGame(f.params);
  await f.poll();
  assert.deepEqual(f.toasts, []);
  assert.equal(f.service.getState().achievements[0].unlocked, false);
  assert.equal(f.service.getState().achievements[0].awardSubmission, 'rejected');
  await f.poll();
  assert.equal(f.calls.length, 4);
});

test('an earned award survives repeated failures and reload without another guest trigger', async () => {
  const outage = makeFixture({ awardSuccess: false });
  await outage.service.initializeForGame(outage.params);
  await outage.poll();
  await outage.poll(250);
  assert.equal(outage.calls.length, 4, 'short poll must respect retry backoff');
  for (let i = 0; i < 4; i++) await outage.poll();
  assert.equal(outage.calls.length, 8);
  assert.equal(outage.service.getState().achievements[0].awardSubmission, 'pending');
  assert.deepEqual([...outage.storage.values()], ['pending']);
  outage.service.stopLoop();

  const otherAccount = makeFixture({ storage: outage.storage, nativeTrigger: false, username: 'another' });
  await otherAccount.service.initializeForGame(otherAccount.params);
  await otherAccount.poll();
  assert.equal(otherAccount.calls.length, 3);

  const recovered = makeFixture({ storage: outage.storage, nativeTrigger: false });
  await recovered.service.initializeForGame(recovered.params);
  assert.equal(recovered.service.getState().achievements[0].awardSubmission, 'pending');
  await recovered.poll();
  assert.equal(recovered.calls[3][0].searchParams.get('expectedAccount'), 'test');
  assert.equal(recovered.service.getState().achievements[0].unlocked, true);
  assert.equal(recovered.storage.size, 0);
  assert.deepEqual(recovered.toasts, [['achievementUnlocked', 77]]);
});


test('late media identification cannot open a session after the game has closed', async () => {
  const f = makeFixture();
  let resolveHash;
  f.params.emu.identifyAchievementMedia = () => new Promise((resolve) => { resolveHash = resolve; });
  const initialization = f.service.initializeForGame(f.params);
  f.service.stopLoop();
  resolveHash(hash);
  await initialization;
  assert.equal(f.calls.length, 0);
  assert.equal(f.configured.length, 0);
  assert.equal(f.timers.size, 0);
});


for (const core of ['play', 'dolphin']) {
  test(core + ': publishes verified activity only in the local player', async () => {
    const f = makeFixture({ core, activity: true, nativeTrigger: false, flags: 5 });
    await f.service.initializeForGame(f.params);
    assert.deepEqual(f.configuredActivity, [{
      leaderboards: [{ id: 91, memAddr: 'STA:fixture' }], richPresence: 'Display:\nScore',
    }]);
    await f.poll();
    const state = f.service.getState();
    assert.equal(state.liveUnlocks, false, 'activity alone is not an award capability');
    assert.equal(state.richPresence, 'Score 42');
    assert.equal(state.localLeaderboards.length, 1);
    assert.equal(state.localLeaderboards[0].value, 42);
    assert.equal(f.calls.length, 3, 'a leaderboard result must not be sent to RetroAchievements');
    assert.ok(f.boardCalls.some(([p, method]) => method === 'POST' && p.pathname.includes('/jellyemu/leaderboards/')),
      'a finished leaderboard result should submit to the local Jellyfin instance');
    f.service.stopLoop();
    assert.equal(f.service.getState().localLeaderboards, undefined);
    assert.equal(f.service.getState().richPresence, undefined);
  });
}

test('activity ignores mismatched discs and consoles, account conflicts, and Hardcore', async () => {
  for (const overrides of [{ verified: false }, { validConsole: false }, { session: false }, { hardcore: true }]) {
    const f = makeFixture({ activity: true, ...overrides });
    await f.service.initializeForGame(f.params);
    assert.deepEqual(f.configuredActivity, []);
    assert.equal(f.service.getState().localLeaderboards, undefined);
    assert.equal(f.timers.size, 0);
  }
});

test('activity overflow hides results and unsupported rules preserve Casual awards', async () => {
  const overflow = makeFixture({ activity: true, overflow: true, nativeTrigger: false });
  await overflow.service.initializeForGame(overflow.params);
  await overflow.poll();
  assert.equal(overflow.service.getState().localLeaderboardError, true);
  assert.equal(overflow.service.getState().localLeaderboards[0].value, undefined);
  const fallback = makeFixture({ activity: true, rejectActivity: true });
  await fallback.service.initializeForGame(fallback.params);
  assert.equal(fallback.configured.length, 2);
  assert.equal(fallback.service.getState().localLeaderboards, undefined);
  await fallback.poll();
  assert.equal(fallback.service.getState().achievements[0].unlocked, true);
});
