const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
const source = fs.readFileSync('src/player/services/virtualButtonSequencer.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: exportsObject, setTimeout, clearTimeout, performance });
function fixture() {
  let now = 0, next = 0;
  const timers = new Map(), events = [];
  const clock = { now: () => now, setTimeout: (fn, delay) => { const id = ++next; timers.set(id, { fn, at: now + delay }); return id; }, clearTimeout: id => timers.delete(id) };
  const sequence = new exportsObject.VirtualButtonSequencer((id, pressed, held) => events.push([now, id, pressed, [...held]]), clock);
  const advance = target => { while (true) { const due = [...timers].sort((a, b) => a[1].at - b[1].at)[0]; if (!due || due[1].at > target) break; now = due[1].at; timers.delete(due[0]); due[1].fn(); } now = target; };
  return { sequence, events, advance };
}
test('quick repeated taps retain distinct press and release frames', () => {
  const { sequence, events, advance } = fixture();
  sequence.set(0, true); advance(10); sequence.set(0, false); advance(20); sequence.set(0, true); advance(30); sequence.set(0, false); advance(200);
  assert.deepEqual(events.map(e => [e[0], e[2]]), [[0, true], [48, false], [80, true], [128, false]]);
});
test('a long hold releases immediately and blur cancels queued presses', () => {
  const { sequence, events, advance } = fixture();
  sequence.set(0, true); advance(100); sequence.set(0, false); sequence.set(1, true); sequence.set(1, false); sequence.set(1, true); sequence.releaseAll(); advance(300);
  assert.deepEqual(events.map(e => [e[1], e[2]]), [[0,true],[0,false],[1,true],[1,false]]);
});
test('simultaneous buttons retain the other held input on release', () => {
  const { sequence, events, advance } = fixture();
  sequence.set(0, true); sequence.set(1, true); advance(60); sequence.set(0, false);
  assert.deepEqual(events.map(e => [e[1], e[2], e[3]]), [[0,true,[0]],[1,true,[0,1]],[0,false,[1]]]);
});
