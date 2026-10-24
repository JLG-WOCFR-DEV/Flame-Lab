import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureStill } from '../src/core/persistence/captureStill.ts';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(r => setImmediate(r));
const target = (renderFrame = () => {}) => ({ canvas: { width: 16, height: 16, toBlob: cb => cb(new Blob(['pixels'])) }, renderFrame });

test('photo cancellation before lazy load renders nothing', async () => {
 const controller = new AbortController(); let renders = 0; const t = target(() => { renders++; });
 const pending = captureStill(t, { signal: controller.signal }); controller.abort();
 await assert.rejects(pending, { name: 'AbortError' }); assert.equal(renders, 0);
});
test('sync draw and encoding share one stack after the lazy import', async () => {
 const events = []; const t = target(() => { events.push('render'); queueMicrotask(() => events.push('microtask')); });
 t.canvas.toBlob = cb => { events.push('encode'); cb(new Blob(['pixels'])); };
 await captureStill(t); assert.deepEqual(events, ['render', 'encode', 'microtask']);
});
test('cancellation drains an asynchronous draw before settling and never encodes it', async () => {
 for (const rejects of [false, true]) {
  const controller = new AbortController(), started = deferred(), draw = deferred(); let encoded = 0, settled = false;
  const t = target(() => { started.resolve(); return draw.promise.then(() => { if (rejects) throw Error('late draw failure'); }); });
  t.canvas.toBlob = () => { encoded++; };
  const pending = captureStill(t, { signal: controller.signal }).finally(() => { settled = true; });
  const result = assert.rejects(pending, { name: 'AbortError' }); await started.promise; controller.abort();
  await tick(); assert.equal(settled, false); draw.resolve(); await result; assert.equal(encoded, 0);
 }
});
test('abort during draw prevents encode; late and duplicate callbacks cannot resettle', async () => {
 const controller = new AbortController(); let encoded = 0;
 const t = target(() => controller.abort()); t.canvas.toBlob = () => { encoded++; };
 await assert.rejects(captureStill(t, { signal: controller.signal }), { name: 'AbortError' }); assert.equal(encoded, 0);
 for (const cancel of [false, true]) {
  const controller = new AbortController(), started = deferred(); let reply;
  const t = target(); t.canvas.toBlob = cb => { reply = cb; started.resolve(); };
  const pending = captureStill(t, { signal: controller.signal }); await started.promise;
  if (cancel) { controller.abort(); await assert.rejects(pending, { name: 'AbortError' }); }
  else { reply(new Blob(['first'])); assert.equal((await pending).size, 5); }
  reply(new Blob(['late'])); reply(null); await tick();
 }
});
test('render and encoding errors retain their domain stage and original cause', async () => {
 const cause = Error('denied');
 for (const stage of ['render', 'encode']) {
  const t = target(() => { if (stage === 'render') throw cause; });
  if (stage === 'encode') t.canvas.toBlob = () => { throw cause; };
  await assert.rejects(captureStill(t), error => error._tag === 'StillCaptureError' && error.stage === stage && error.cause === cause);
 }
});

// Execute the real ActionBar handlers with hook/DOM doubles, including unmount
// while a native callback is pending. No GPU or React resource state is needed.
async function actionBarHarness({ delayedChunk = false, refusedClick = false } = {}) {
 const { readFile } = await import('node:fs/promises');
 const { runInNewContext } = await import('node:vm');
 const { transformWithOxc } = await import('vite');
 const { parseAst } = await import('rolldown/parseAst');
 const { code } = await transformWithOxc(await readFile(new URL('../src/app/ActionBar.tsx', import.meta.url), 'utf8'), 'ActionBar.tsx');
 const ast = parseAst(code), node = ast.body.map(n => n.declaration ?? n).find(n => n.id?.name === 'ActionBar');
 const source = code.slice(node.start, node.end).replace(/import\((['"])\.\/sceneActions\.ts\1\)/g, 'loadActions()');
 assert.ok(source.includes('loadActions()'));
 const cleanup = [], messages = [], states = [], callbacks = [], urls = [], revoked = [], chunk = deferred();
 let commands, renders = 0, clicks = 0, removed = 0, imports = 0;
 const coreRef = { current: { renderFrame: () => { renders++; } } };
 const canvasRef = { current: { width: 16, height: 16, toBlob: cb => callbacks.push(cb) } };
 const context = { AbortController, Error, Date, setTimeout, clearTimeout,
  useRef: value => ({ current: value }), useState(value) { const index = states.length; states.push([]); return [value, update => { states[index].push(update); if (index === 0) messages.push(update); }]; },
  useEffect(effect) { const release = effect(); if (release) cleanup.push(release); },
  useDesktopCommands: value => { commands = value; },
  loadActions() { imports++; return delayedChunk ? chunk.promise : Promise.resolve({ captureStill }); },
  URL: { createObjectURL() { const url = `blob:fixture-${urls.length}`; urls.push(url); return url; }, revokeObjectURL: url => revoked.push(url) },
  document: { body: { append() {} }, createElement: () => ({ click() { clicks++; if (refusedClick) throw Error('click refused'); }, remove() { removed++; } }) },
  Icon: () => null,
 };
 for (const entry of ast.body.filter(n => n.type === 'ImportDeclaration' && n.source.value.includes('jsx-runtime'))) {
  for (const spec of entry.specifiers) context[spec.local.name] = () => null;
 }
 const ActionBar = runInNewContext(`(${source})`, context);
 ActionBar({ ready: true, canvasRef, coreRef, snapshotDocument: () => ({ preset: 'bougie' }), onReset: async () => {}, notice: '', paused: true, onTogglePause() {} });
 return { coreRef, callbacks, urls, revoked, messages, states, chunk,
  capture: () => commands.capture(), unmount: () => cleanup.forEach(release => release()),
  stats: () => ({ renders, clicks, removed, imports }),
 };
}
const until = async predicate => { for (let i = 0; i < 100 && !predicate(); i++) await tick(); assert.ok(predicate(), 'handler did not reach the expected lifecycle boundary'); };
test('ActionBar cancels on unmount during chunk loading and while an encoder callback is pending', async () => {
 for (const delayedChunk of [true, false]) {
  const bar = await actionBarHarness({ delayedChunk }); bar.capture();
  if (!delayedChunk) await until(() => bar.callbacks.length === 1);
  bar.unmount(); const updates = bar.states.map(values => values.length);
  if (delayedChunk) bar.chunk.resolve({ captureStill }); else bar.callbacks[0](new Blob(['late']));
  await tick(); await tick(); assert.equal(bar.urls.length, 0); assert.deepEqual(bar.states.map(values => values.length), updates);
  assert.equal(bar.stats().renders, delayedChunk ? 0 : 1);
 }
});
test('ActionBar rejects duplicate requests and a stale scene after encoding, then permits a new request', async () => {
 const bar = await actionBarHarness();
 try {
  bar.capture(); bar.capture(); await until(() => bar.callbacks.length === 1); assert.equal(bar.stats().imports, 1);
  bar.coreRef.current = { renderFrame() {} }; bar.callbacks[0](new Blob(['stale']));
  await until(() => bar.messages.some(message => message.includes('Photo annulée'))); assert.equal(bar.urls.length, 0);
  bar.capture(); await until(() => bar.callbacks.length === 2); bar.callbacks[1](new Blob(['current']));
  await until(() => bar.messages.includes('Photo PNG téléchargée.')); assert.equal(bar.urls.length, 1); assert.equal(bar.stats().clicks, 1);
 } finally { bar.unmount(); }
 assert.deepEqual(bar.revoked, bar.urls);
});
test('ActionBar releases the temporary anchor and object URL when the download click throws', async () => {
 const bar = await actionBarHarness({ refusedClick: true });
 try {
  bar.capture(); await until(() => bar.callbacks.length === 1); bar.callbacks[0](new Blob(['pixels']));
  await until(() => bar.messages.includes('click refused')); assert.equal(bar.stats().removed, 1); assert.deepEqual(bar.revoked, bar.urls);
 } finally { bar.unmount(); }
 assert.equal(bar.revoked.length, 1);
});
test('the lazy entry preserves renderFrame method receivers', async () => {
 const t = { canvas: target().canvas, renders: 0, renderFrame() { this.renders++; } };
 await captureStill(t); assert.equal(t.renders, 1);
});
