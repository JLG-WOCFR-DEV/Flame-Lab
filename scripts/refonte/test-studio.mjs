import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { installStudioSampler, intervalStatistics, summarizeStudio } from './studio-measurement.mjs';
import { acquireCampaignLock, competingFlameServers, reclaimStaleLock } from './flame-server-guard.mjs';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const lock = join(tmpdir(), `flame-lab-test-lock-${process.pid}.lock`);
const release = acquireCampaignLock('test', lock);
assert.throws(() => acquireCampaignLock('second', lock), /déjà active/);
release(); assert.equal(existsSync(lock), false);
writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 12345, label: 'mort', at: 'x' })); // Dead holder is reclaimed.
acquireCampaignLock('reprise', lock)(); assert.equal(existsSync(lock), false);
// Reclaiming never deletes a lock that a new owner took after the stale read.
writeFileSync(lock, 'nouveau');
assert.equal(reclaimStaleLock(lock, 'ancien'), false);
assert.equal(readFileSync(lock, 'utf8'), 'nouveau');
writeFileSync(`${lock}.reclaim`, '1'); // Another reclaimer is active: back off.
assert.equal(reclaimStaleLock(lock, 'nouveau'), false); assert.equal(existsSync(lock), true);
unlinkSync(`${lock}.reclaim`);
assert.equal(reclaimStaleLock(lock, 'nouveau'), true); assert.equal(existsSync(lock), false);
assert.equal(existsSync(`${lock}.reclaim`), false);
writeFileSync(lock, ''); // Being written by a new owner: not stale yet.
assert.throws(() => acquireCampaignLock('pendant', lock), /en cours d’écriture/); unlinkSync(lock);
console.log('studio:check PASS (opt-in inerte, quantiles, stalls conservés, deux seuils, visibilité, progression et couverture du cœur, garde des serveurs concurrents, verrou de campagne).');
