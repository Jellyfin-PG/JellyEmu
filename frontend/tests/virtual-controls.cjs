const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function preferences() {
  const values = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  const exports = {};
  const source = fs.readFileSync('src/player/services/virtualControlsPreference.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(js, { exports, localStorage });
  return { ...exports, values };
}

test('remembers both choices per user and for launches without a user ID', () => {
  const { readVirtualControls, saveVirtualControls } = preferences();
  assert.equal(readVirtualControls('one'), null);
  saveVirtualControls('one', true, true);
  assert.equal(readVirtualControls('one').enabled, true);
  assert.equal(readVirtualControls('one').lefty, true);
  assert.equal(readVirtualControls('two'), null);
  saveVirtualControls(undefined, false, false);
  assert.equal(readVirtualControls(undefined).enabled, false);
  assert.equal(readVirtualControls('one').enabled, true);
});

test('falls back when stored data is invalid', () => {
  const { readVirtualControls, values } = preferences();
  values.set('jellyemu.virtualControls.one', '{broken');
  assert.equal(readVirtualControls('one'), null);
  values.set('jellyemu.virtualControls.one', '{"enabled":true}');
  assert.equal(readVirtualControls('one'), null);
});
