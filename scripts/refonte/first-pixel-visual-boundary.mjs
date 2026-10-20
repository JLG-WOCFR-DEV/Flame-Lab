#!/usr/bin/env node
/** Supplemental C22 visual onset check for the candle, NOT the imposed 20% metric.
 * Includes its blue/white base in a fixed flame-only ROI above the wax.
 * Reads existing compositor PNGs only. Never contacts the product/browser.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PNG, firstStable } from './first-pixel-analysis.mjs';
const dir = resolve(process.argv[2] ?? 'artifacts/refonte/C22/production/01-bougie-bench-cold');
const raw = JSON.parse(await readFile(join(dir, 'raw.json'), 'utf8'));
assert.equal(raw.core.preset, 'bougie');
assert.equal(new URL(raw.url).pathname, '/core.html');
const roi = [600, 340, 680, 516], luminance = 60;
const frames = [];
for (const f of raw.frames.filter((f) => f.navigationMs >= raw.styleInjectedMs)) {
  const image = PNG.sync.read(await readFile(join(dir, f.file)));
  let pixels = 0;
  for (let y = roi[1]; y < roi[3]; y++) for (let x = roi[0]; x < roi[2]; x++) {
    const i = (y * image.width + x) * 4;
    if (0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2] >= luminance) pixels++;
  }
  frames.push({ ...f, pixels, coverage: pixels > 0 ? 1 : 0 });
  if (firstStable(frames) !== null) break;
}
const index = firstStable(frames);
assert.ok(index > 0, 'Transition depuis une image négative requise.');
const selected = frames[index], previous = frames[index - 1], confirmation = frames[index + 2];
assert.equal(previous.pixels, 0);
await copyFile(join(dir, previous.file), join(dir, 'onset-previous.png'));
await copyFile(join(dir, selected.file), join(dir, 'onset-selected.png'));
const result = { method: 'supplemental-candle-luminance-onset-v1', note: 'Diagnostic bleu/blanc complémentaire, distinct de la règle imposée du masque chaud 20%. Inspection visuelle humaine des PNG requise.',
  roi, luminance, minimumPixels: 1, stableFrames: 3, previous, selected, confirmation,
  navigationMs: selected.navigationMs, fromFirstRafMs: selected.navigationMs - raw.observer.firstRafMs,
  sha256: { previous: createHash('sha256').update(await readFile(join(dir, previous.file))).digest('hex'), selected: createHash('sha256').update(await readFile(join(dir, selected.file))).digest('hex') }, frames };
await writeFile(join(dir, 'visual-onset.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ previousMs: previous.navigationMs, previousPixels: previous.pixels, selectedMs: selected.navigationMs, selectedPixels: selected.pixels, fromFirstRafMs: result.fromFirstRafMs, confirmationMs: confirmation.navigationMs }));
