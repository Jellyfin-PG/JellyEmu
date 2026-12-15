const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
const source = fs.readFileSync('src/player/services/loadingProgress.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsObject });
const { downloadProgress } = exportsObject;
test('uses measured progress, throughput and remaining time', () => {
  assert.match(downloadProgress(500000, 1000000, 1), /Downloading 50%\n.* @ 4.0 Mbps\nAbout 1s left/);
});
test('does not promise a time before it can be measured', () => {
  assert.doesNotMatch(downloadProgress(0, 100, 0), /left/);
  assert.match(downloadProgress(50, 0, 1), /downloaded @/);
});
test('startup estimates use only successful prior launches and never predict completion', () => {
  let now = 0;
  let tick;
  const values = new Map();
  const bar = { value: 0, max: 0, removeAttribute() { this.value = undefined; } };
  const details = { textContent: '' };
  const moduleExports = {};
  const context = {
    exports: moduleExports,
    performance: { now: () => now },
    document: { querySelector: () => bar, getElementById: () => details },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    setInterval: fn => { tick = fn; return 1; }, clearInterval: () => {}
  };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  const first = moduleExports.startStartupProgress('pcsx');
  assert.equal(details.textContent, 'Starting emulator…');
  now = 2000;
  first(true);
  const second = moduleExports.startStartupProgress('pcsx');
  now = 3000;
  tick();
  assert.equal(bar.value, 50);
  assert.match(details.textContent, /About 1s left/);
  now = 5000;
  tick();
  assert.equal(bar.value, 95);
  second(false);
  assert.equal(values.get('jellyemu-startup-ms:pcsx'), '2000');
});
