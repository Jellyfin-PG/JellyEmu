const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const out = {};
const source = fs.readFileSync('src/player/services/streamProgress.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: out, Uint8Array, Map, Number });
test('streamed fallback reports each chunk and returns all bytes', async () => {
  const events = [];
  const stream = new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.from([1,2])); controller.enqueue(Uint8Array.from([3,4,5])); controller.close(); } });
  const result = await out.readResponseWithProgress(new Response(stream, { headers: { 'content-length': '5' } }), (a,b) => events.push([a,b]));
  assert.deepEqual([...new Uint8Array(result)], [1,2,3,4,5]);
  assert.deepEqual(events, [[2,5],[5,5],[5,5]]);
});
test('tracks all concurrent files and avoids a percentage until sizes are known', () => {
  const events = [];
  const report = out.aggregateProgress([{key:'primary',size:2},{key:'track',size:0}], (a,b) => events.push([a,b]));
  report('track', 2, 0); report('track', 4, 4); report('primary', 1, 2); report('primary', 2, 2);
  assert.deepEqual(events, [[2,0],[4,6],[5,6],[6,6]]);
});
