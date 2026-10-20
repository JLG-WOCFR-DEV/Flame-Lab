#!/usr/bin/env node
/** Offline audit of the retained C28 evidence; never launches a browser. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PNG } from './first-pixel-analysis.mjs';
import { summarizeStudio } from './studio-measurement.mjs';
import { PRESETS, VIEWPORT } from './browser-qualification-analysis.mjs';
const root = resolve(process.argv[2] ?? 'artifacts/refonte/C28');
const read = async (p) => JSON.parse(await readFile(join(root, p), 'utf8'));
const main = await read('production/campaign.json'), cold = await read('cold/campaign.json');
for (const campaign of [main, cold]) {
  assert.deepEqual(campaign.source, campaign.sourceAfter);
  assert.deepEqual(campaign.build, campaign.buildAfter);
}
let measured = 0;
for (const id of ['edge', 'webkit']) {
  const browser = main.browsers.find((b) => b.id === id);
  assert.equal(browser.runs.length, 3);
  assert.equal(browser.version, cold.browsers.find((b) => b.id === id).version);
  for (const preset of PRESETS) {
    const run = browser.runs.find((r) => r.preset === preset);
    const raw = await read(`production/${id}/${preset}/performance-raw.json`);
    const checked = summarizeStudio(raw);
    assert.deepEqual(checked, run.performance);
    assert.equal(checked.meetsCriterion, true);
    assert.ok(checked.statistics.count > 0 && checked.statistics.elapsedMs >= 15000);
    assert.ok(raw.warmupElapsedMs >= 5000);
    assert.equal(run.studio.core.tier, 'M'); assert.equal(run.studio.phase, 'ready');
    assert.deepEqual(run.studio.viewport, { ...VIEWPORT, dpr: 1 });
    assert.equal(run.errors.length, 0); assert.equal(run.console.length, 0);
    const shot = PNG.sync.read(await readFile(join(root, 'production', id, preset, 'studio-8s.png')));
    assert.equal(shot.width, 1280); assert.equal(shot.height, 900);
    assert.ok(run.screenshot8s.beforeMs >= 8000 && run.screenshot8s.afterMs < 8500);
    const pixel = cold.browsers.find((b) => b.id === id).runs.find((r) => r.preset === preset).firstPixel;
    assert.equal(pixel.valid, true); assert.ok(pixel.maskPixels >= 25);
    const capture = await read(`cold/${id}/${preset}/first-pixel/raw.json`);
    assert.equal(capture.core.preset, preset); assert.equal(capture.core.tier, 'M');
    assert.ok(capture.styleInjectedMs < capture.entries.find((e) => e.name === 'flame-preview:first-visible').startTime);
    assert.equal(capture.errors.length, 0);
    console.log(id, preset, JSON.stringify({ count: checked.statistics.count, fps: checked.statistics.medianFps,
      p95: checked.statistics.p95IntervalMs, coldPixelMs: pixel.fromFirstRafMs, firstPixelUnder2s: pixel.meetsFirstPixelCriterion }));
    measured++;
  }
}
assert.equal(measured, 6);
assert.ok(cold.browsers.find((b) => b.id === 'firefox').launchError.includes('60000ms'));
const negative = await read('without-gpu-origin/without-webgpu.json');
assert.equal(negative.pass, true); assert.equal(negative.gpu.present, false);
assert.equal(negative.secureContext, false); assert.equal(negative.errors.length, 0);
const safari = await read('safari-session.json');
assert.equal(safari.value.error, 'session not created');
const portly = await read('logs/portly-final.json');
assert.ok(portly.projects.find((p) => p.name === 'Flame Core C28').servers.every((s) => s.state === 'stopped'));
assert.ok(portly.projects.find((p) => p.name === 'Flame Lab Volume').servers.some((s) => s.port === 5199 && s.healthy));
console.log('PASS: six fenêtres et détections, blocages séparés, absence réelle de WebGPU, hashes inchangés, serveurs C28 arrêtés / 5199 sain.');
