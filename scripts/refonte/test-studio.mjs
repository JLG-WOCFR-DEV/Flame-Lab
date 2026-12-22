import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { evaluateProfileGoal, installStudioSampler, intervalStatistics, summarizeStudio } from './studio-measurement.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { spawn } from 'node:child_process';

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
// C181: slowed simulation and low forced scale fail the profile goal even at 60 fps.
assert.equal(evaluateProfileGoal(summarizeStudio(make()), { minFps: 59, maxP95Ms: 20, minSimSpeed: 0.97 }).pass, true);
const slowed = make();
slowed.coreFrames = slowed.coreFrames.map((f, i) => ({ ...f, simulationTime: i / 120 }));
const slowedSummary = summarizeStudio(slowed);
assert.ok(slowedSummary.simSpeedRatio < 0.6 && slowedSummary.meetsCriterion === true);
assert.equal(evaluateProfileGoal(slowedSummary, { minFps: 59, maxP95Ms: 20, minSimSpeed: 0.97 }).pass, false);
const lowScale = make();
lowScale.coreFrames = lowScale.coreFrames.map((f) => ({ ...f, renderScale: 0.35, detailOctaves: 0 }));
const lowScaleSummary = summarizeStudio(lowScale);
assert.equal(evaluateProfileGoal(lowScaleSummary, { minFps: 59, maxP95Ms: 20, minScale: 0.75, minScaleShare: 0.9, minOctaves: 2, minOctavesShare: 0.9 }).pass, false);
const longRun = make(16);
longRun.rafTimestampsMs = Array.from({ length: 2001 }, (_, i) => i * 16);
longRun.coreFrames = Array.from({ length: 2001 }, (_, i) => ({ rafMs: i * 16, simulationTime: i / 60, substeps: 1,
  droppedSeconds: 0, maxSubsteps: 1, pressureCycles: 1, renderScale: 0.85, raySteps: 128, detailOctaves: 2 }));
const longSummary = summarizeStudio(longRun);
assert.ok(longSummary.last20s && longSummary.last20s.statistics.elapsedMs <= 20000);
assert.equal(longSummary.statistics.p50IntervalMs, 16);
assert.equal(longSummary.statistics.over50Percent, 0);
assert.equal(evaluateProfileGoal(longSummary, { minFps: 59, maxP95Ms: 20, minScale: 0.75, minScaleShare: 0.9, minOctaves: 2, minOctavesShare: 0.9 }).pass, true);
// Competing servers are found by checkout identity, whatever the path.
const ids = { '/a/flame': { commonDir: '/a/flame/.git', packageName: 'flame-lab' },
  '/x/lot': { commonDir: '/a/flame/.git', packageName: 'flame-lab' },
  '/y/clone': { commonDir: '/y/clone/.git', packageName: 'flame-lab' },
  '/z/other': { commonDir: '/z/other/.git', packageName: 'other' } };
const run = (directory, port, state = 'running') => ({ directory, port, state });
const competing = competingFlameServers([run('/a/flame', 5241), run('/a/flame/sub', 5242), run('/a/main', 5199),
  run('/x/lot', 5250), run('/y/clone', 5251), run('/z/other', 3000), run('/x/lot', 5252, 'stopped'), { state: 'running', port: 1 }],
{ root: '/a/flame', allowedPorts: [5241, 5199], identify: (d) => ids[d] ?? ids['/a/flame'] });
// 5242 is another campaign registered against the same checkout: it competes too.
assert.deepEqual(competing.map((s) => s.port), [5242, 5250, 5251]);
// One GPU campaign per machine, even when two share the same allowed server.
const testPort = 47392 + (process.pid % 500);
const release = await acquireCampaignLock('test', testPort);
await assert.rejects(acquireCampaignLock('second', testPort), /déjà active : test \(pid/);
release(); release(); // Idempotent.
await new Promise((r) => setTimeout(r, 50));
(await acquireCampaignLock('reprise', testPort))();
// A killed holder frees the lock without any cleanup (no stale state).
const child = spawn(process.execPath, ['--input-type=module', '-e',
  `import { acquireCampaignLock } from ${JSON.stringify(new URL('./flame-server-guard.mjs', import.meta.url).href)};
   await acquireCampaignLock('enfant', ${testPort}); console.log('held'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => child.stdout.once('data', r));
await assert.rejects(acquireCampaignLock('pendant', testPort), /enfant/);
child.kill('SIGKILL'); await new Promise((r) => child.once('exit', r));
(await acquireCampaignLock('après', testPort))();
console.log('studio:check PASS (opt-in inerte, quantiles, stalls conservés, deux seuils, visibilité, progression et couverture du cœur, garde des serveurs concurrents, verrou de campagne).');
