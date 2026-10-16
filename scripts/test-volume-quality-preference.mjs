import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { loadLastVolumeQuality, saveLastVolumeQuality } from '../src/workbench/volumeQualityPreference.ts';

const qualityKey = 'flame-lab-volume-quality-v1';
const sourceKey = 'flame-lab-volume-quality-source-v1';
const store = new Map();
globalThis.window = { localStorage: {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
} };

// Execute the real App callbacks/effects with CPU state setters. This reaches
// the automatic-fallback -> persistence chain without creating a GPU device.
const { code } = await transformWithOxc(await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'), 'App.tsx');
const app = parseAst(code).body.map(node => node.declaration ?? node)
  .find(node => node.type === 'FunctionDeclaration' && node.id?.name === 'App');
assert(app);
const callbacks = new Map();
const preferenceEffects = [];
for (const statement of app.body.body) {
  if (statement.type === 'VariableDeclaration') {
    for (const declaration of statement.declarations) {
      if (declaration.init?.type === 'CallExpression' && declaration.init.callee.name === 'useCallback') {
        callbacks.set(declaration.id.name, declaration.init.arguments[0]);
      }
    }
  }
  const call = statement.type === 'ExpressionStatement' ? statement.expression : null;
  if (call?.type === 'CallExpression' && call.callee.name === 'useEffect'
    && code.slice(call.arguments[0].start, call.arguments[0].end).includes('saveLastVolumeQuality')) {
    preferenceEffects.push(call.arguments[0]);
  }
}
function invoke(node, context, ...args) {
  assert(node, 'real App callback must exist');
  return runInNewContext(`(${code.slice(node.start, node.end)})`, context)(...args);
}
function session(pinned = false) {
  const context = {
    volumeQuality: 'safe', QUALITY_PINNED_BY_QUERY: pinned,
    setVolumeQuality: quality => { context.volumeQuality = quality; },
    setVolumeControls() {}, setAutoQualityFallback: active => { context.autoFallback = active; },
    setAllowQualityFallback: allowed => { context.allowFallback = allowed; },
    saveLastVolumeQuality,
  };
  return context;
}

test('legacy Économe without user provenance cannot lock the next startup', () => {
  store.clear(); store.set(qualityKey, 'low');
  assert.equal(loadLastVolumeQuality(), null);
  assert.equal(store.get(sourceKey), undefined, 'reading cannot claim a user choice');
  for (const quality of ['safe', 'balanced', 'reference', 'high']) {
    store.set(qualityKey, quality); assert.equal(loadLastVolumeQuality(), quality);
  }
});

test('automatic fallback preserves an existing explicit preference', () => {
  store.clear(); saveLastVolumeQuality('balanced');
  const before = [...store]; const context = session();
  invoke(callbacks.get('preferLowQuality'), context);
  preferenceEffects.forEach(effect => invoke(effect, context));
  assert.equal(context.volumeQuality, 'low');
  assert.deepEqual([...store], before, 'automatic fallback must not write user preferences');
});

test('explicit quality choices are persisted, including Économe', () => {
  store.clear(); const context = session();
  for (const quality of ['low', 'safe', 'balanced']) {
    invoke(callbacks.get('rememberVolumeQuality'), context, quality);
    assert.equal(loadLastVolumeQuality(), quality);
    assert.equal(store.get(sourceKey), 'user');
    assert.equal(context.autoFallback, false);
    assert.equal(context.allowFallback, false, 'an explicit retry bypasses the automatic heuristic');
  }
});

test('query-pinned visits and unavailable storage do not write preferences', () => {
  store.clear(); invoke(callbacks.get('rememberVolumeQuality'), session(true), 'low');
  assert.equal(store.size, 0);
  store.set(qualityKey, 'corrupt'); assert.equal(loadLastVolumeQuality(), null);
  const previous = globalThis.window;
  globalThis.window = { get localStorage() { throw Error('unavailable'); } };
  assert.equal(loadLastVolumeQuality(), null);
  assert.doesNotThrow(() => saveLastVolumeQuality('low'));
  globalThis.window = previous;
});

test('all explicit quality actions use the shared workspace callback', async () => {
  const source = await readFile(new URL('../src/hooks/useVolumeSceneWorkspace.ts', import.meta.url), 'utf8');
  const change = source.slice(source.indexOf('  const changeQuality ='), source.indexOf('  const changeRealism ='));
  assert.match(change, /onQualityPreferenceChange\?\.\(nextQuality\)/);
  assert.match(change, /if \(!operationIsCurrent\(operationId\)\) return;\s+onQualityPreferenceChange/,
    'cancelled and stale operations cannot persist a preference');
  const entry = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(entry, /onQualityPreferenceChange: rememberVolumeQuality/);
});
