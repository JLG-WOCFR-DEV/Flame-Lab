/** Pure C44 pairing and admission. Ratios are formed INSIDE each pair first. */
import assert from 'node:assert/strict';
import { stats } from './trace-analysis.mjs';
export const ENGINES = ['tsl', 'wasm'];
export const SECTIONS = ['simulation', 'light', 'scene', 'raymarch', 'temporal', 'bloom', 'composition'];
export const pairOrder = pair => pair % 2 ? ['tsl', 'wasm'] : ['wasm', 'tsl'];
export function studioCell(pair) {
  // Both orders in every build/dev × cold/warm cell in the first eight pairs.
  const cell = Math.floor((pair - 1) / 2) % 4;
  return { environment: cell < 2 ? 'build' : 'dev', cache: cell % 2 ? 'warm' : 'cold' };
}
export function pairedSummary(passes, presets, rounds, kind, surfaces = ['studio']) {
  return presets.flatMap(preset => (kind === 'startup' ? surfaces : [null]).flatMap(surface => (kind === 'startup' ? ['cold', 'warm'] : [null]).map(cache => {
    const pairs = [];
    for (let pair = 1; pair <= rounds; pair++) {
      const selected = passes.filter(p => p.preset === preset && p.pair === pair && (cache === null || p.cache === cache) && (surface === null || (p.surface ?? 'studio') === surface));
      const a = selected.filter(p => p.engine === 'tsl'), b = selected.filter(p => p.engine === 'wasm');
      if (a.length !== 1 || b.length !== 1 || !a[0].valid || !b[0].valid) continue;
      const value = p => kind === 'trace' ? p.summary.gpu.total.median : kind === 'startup' ? p.summary.fromFirstRafMs : p.summary.statistics.p95IntervalMs;
      assert.equal(a[0].environment,b[0].environment,'Environnement différent dans la paire.');
      assert.equal(a[0].cache,b[0].cache,'Cache différent dans la paire.');
      const tsl = value(a[0]), wasm = value(b[0]);
      assert.ok(Number.isFinite(tsl) && tsl > 0 && Number.isFinite(wasm) && wasm > 0);
      pairs.push({ pair, tsl, wasm, ratio: wasm / tsl, delta: wasm - tsl, order: selected.map(p => p.engine),
        environment: a[0].environment, cache: a[0].cache });
    }
    const ratio = pairs.length ? stats(pairs.map(p => p.ratio)) : null;
    const deltaValues = pairs.map(p => p.delta).sort((a,b) => a-b);
    const deltaMedian = !pairs.length ? null : pairs.length % 2 ? deltaValues[pairs.length >> 1] : (deltaValues[pairs.length/2-1] + deltaValues[pairs.length/2])/2;
    return { preset, ...(surface === null ? {} : {surface}), cache, pairs, complete: pairs.length === rounds, ratio, deltaMedian,
      qualifies: pairs.length === rounds && (kind === 'trace' ? ratio.median <= 1.03 : kind === 'startup' ? deltaMedian <= 0 : passes.filter(p => p.preset === preset).every(p => p.summary.meetsCriterion)) };
  })));
}
export function admitTrace(raw, conditions, engine, count) {
  assert.equal(conditions.method, 'flame-core-window-gpu-trace-v2');
  assert.equal(conditions.engine, engine); assert.equal(raw.engine, engine);
  assert.equal(conditions.gpuSupported, true); assert.equal(conditions.gpuRequested, true);
  assert.equal(conditions.bloomPasses, 'complete');
  assert.equal(raw.frames.length, count); assert.equal(raw.gpu.length, count);
  assert.equal(raw.droppedRecords, 0); assert.deepEqual(raw.errors, []);
  assert.equal(raw.readbacks.outsideSnapshot, 0); assert.ok(raw.readbacks.snapshot > 0);
  assert.ok(raw.frames.every(f => f.substeps === 1 && Number.isFinite(f.simulationTime)));
  for (const sample of raw.gpu) {
    assert.ok(Number.isFinite(sample.totalMs) && sample.totalMs > 0);
    for (const section of SECTIONS) {
      assert.equal(sample.sections[section].status, 'present', section);
      assert.ok(Number.isFinite(sample.sections[section].ms) && sample.sections[section].ms >= 0,section);
    }
  }
}
