import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from './first-pixel-analysis.mjs';
import { PRESETS, analyzeImages, verdict } from './browser-qualification-analysis.mjs';

const ready = (preset) => ({ preset, studio: { phase: 'ready', core: { running: true } },
  firstPixel: { valid: true }, performance: { valid: true, meetsCriterion: true }, errors: [], console: [] });
assert.equal(verdict({ runs: PRESETS.map(ready) }), 'pris en charge');
assert.equal(verdict({ runs: [ready('bois')] }), 'partiellement pris en charge');
assert.equal(verdict({ launchError: 'no Juggler', runs: [] }), 'non qualifié (automatisation indisponible)');
assert.equal(verdict({ runs: PRESETS.map((preset) => ({ preset, studio: { phase: 'error' } })) }), 'non pris en charge');
assert.equal(verdict({ runs: PRESETS.map((preset) => ({ ...ready(preset), errors: ['shader validation'] })) }), 'partiellement pris en charge');
assert.equal(verdict({ runs: PRESETS.map((preset) => ({ ...ready(preset), performance: { valid: true, meetsCriterion: false } })) }), 'partiellement pris en charge');

const dir = await mkdtemp(join(tmpdir(), 'flame-c28-detector-'));
try {
  const black = new PNG({ width: 1280, height: 900 });
  const hot = new PNG({ width: 1280, height: 900 });
  // Above the candle: exclude props, same C22 warm thresholds and >=25 pixels.
  for (let y = 200; y < 210; y++) for (let x = 635; x < 645; x++) hot.data.set([255, 180, 20, 255], (y * 1280 + x) * 4);
  await writeFile(join(dir, 'black.png'), PNG.sync.write(black));
  await writeFile(join(dir, 'hot.png'), PNG.sync.write(hot));
  const raw = { preset: 'bougie', method: 'spaced-screenshots', styleInjectedMs: 10,
    observer: { firstRafMs: 15, visibility: [{ state: 'visible' }] }, viewport: { width: 1280, height: 900, dpr: 1 },
    previews: ['hidden'], entries: [{ name: 'flame-preview:first-visible', startTime: 50 }],
    errors: [], console: [], core: { running: true }, phase: 'ready',
    frames: [
      { file: 'black.png', navigationMs: 100, beforeMs: 90, afterMs: 110 },
      { file: 'hot.png', navigationMs: 300, beforeMs: 290, afterMs: 310 },
      { file: 'hot.png', navigationMs: 400 }, { file: 'hot.png', navigationMs: 500 },
      { file: 'hot.png', navigationMs: 10000 },
    ] };
  const result = await analyzeImages(dir, structuredClone(raw));
  assert.equal(result.valid, true); assert.equal(result.maskPixels, 100);
  assert.equal(result.fromFirstRafMs, 285); assert.deepEqual(result.onsetBoundsMs, [90, 310]);
  assert.equal(result.meetsFirstPixelCriterion, true);
  const flash = structuredClone(raw); flash.frames[2].file = 'black.png'; flash.frames[3].file = 'black.png';
  assert.equal((await analyzeImages(dir, flash)).valid, false, 'one capture flash cannot qualify');
  const late = structuredClone(raw); late.styleInjectedMs = 60;
  assert.ok((await analyzeImages(dir, late)).reasons.includes('Style injecté après aperçu.'));
  const hidden = structuredClone(raw); hidden.observer.visibility.push({ state: 'hidden' });
  assert.equal((await analyzeImages(dir, hidden)).valid, false);
  const blank = structuredClone(raw); blank.frames.at(-1).file = 'black.png';
  assert.equal((await analyzeImages(dir, blank)).valid, false);
} finally { await rm(dir, { recursive: true, force: true }); }
console.log('[C28] verdicts complets, échec GPU, capture bornée, masque, flash isolé, aperçu tardif et visibilité : PASS (CPU).');
