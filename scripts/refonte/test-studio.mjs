import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { installStudioSampler, intervalStatistics, summarizeStudio } from './studio-measurement.mjs';

// No opt-in: do not even inspect the product core or register anything.
assert.equal(runInNewContext(`(${installStudioSampler})()`, {
  URLSearchParams, location: { search: '?preset=bois&tier=M' },
  get window() { throw new Error('Chemin normal touché.'); },
}), false);
assert.throws(() => intervalStatistics([0, 0]));
assert.throws(() => intervalStatistics([0, NaN]));
const s = intervalStatistics([0, 10, 30, 60, 100]);
assert.equal(s.medianFps, (50 + 1000 / 30) / 2);
assert.equal(s.p95IntervalMs, 40); assert.equal(s.p99IntervalMs, 40);
const times = Array.from({ length: 101 }, (_, i) => i * 16);
times[100] += 1000;
assert.equal(intervalStatistics(times).p99IntervalMs, 16);
assert.equal(intervalStatistics(times).maxIntervalMs, 1016); // Keep stalls.
const make = (dt = 16) => ({ rafTimestampsMs: Array.from({ length: 1001 }, (_, i) => i * dt),
  coreFrames: Array.from({ length: 1001 }, (_, i) => ({ rafMs: i * dt, simulationTime: i / 60, substeps: 1,
    droppedSeconds: 0, maxSubsteps: 1, pressureCycles: 1, renderScale: 0.5, raySteps: 96 })),
  visibilityAtStart: 'visible', visibilityAtEnd: 'visible', events: [],
  start: { running: true, paused: false }, end: { running: true, paused: false } });
assert.equal(summarizeStudio(make()).meetsCriterion, true);
assert.equal(summarizeStudio(make(20)).meetsCriterion, false); // Median gate.
const tails = make(); tails.rafTimestampsMs = tails.rafTimestampsMs.map((t, i) => t + Math.floor(i / 10) * 17);
assert.equal(summarizeStudio(tails).meetsCriterion, false); // p95 gate.
const hidden = make(); hidden.events.push({ type: 'visibilitychange', state: 'hidden' });
assert.equal(summarizeStudio(hidden).valid, false);
const stopped = make(); stopped.end.running = false;
assert.equal(summarizeStudio(stopped).valid, false);
const missing = make(); missing.coreFrames = missing.coreFrames.slice(0, 100);
assert.equal(summarizeStudio(missing).valid, false);
const frozen = make(); frozen.coreFrames = frozen.coreFrames.map((f) => ({ ...f, simulationTime: 0 }));
assert.equal(summarizeStudio(frozen).valid, false);
assert.equal(summarizeStudio(make(), 2000, 7000).statistics.elapsedMs, 4992);
console.log('studio:check PASS (opt-in inerte, quantiles, stalls conservés, deux seuils, visibilité, progression et couverture du cœur).');
