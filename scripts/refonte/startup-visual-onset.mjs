#!/usr/bin/env node
/** C32 supplemental visual boundary, separate from the unchanged C22 metric.
 * A fixed torch-only strip spans both startup and settled framings. Offline PNGs only.
 */
import assert from 'node:assert/strict';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { PNG, firstStable } from './first-pixel-analysis.mjs';
const directory = resolve(process.argv[2] ?? 'artifacts/refonte/C32/campaign-paired/1-torche-after-cold');
const raw = JSON.parse(await readFile(join(directory, 'raw.json'), 'utf8'));
assert.equal(raw.core.preset, 'torche');
assert.equal(new URL(raw.url).pathname, '/');
const roi = [610, 350, 670, 620], luminance = 60, frames = [];
for (const f of raw.frames.filter((f) => f.navigationMs >= raw.styleInjectedMs)) {
  const image = PNG.sync.read(await readFile(join(directory, f.file)));
  let pixels = 0;
  for (let y = roi[1]; y < roi[3]; y++) for (let x = roi[0]; x < roi[2]; x++) {
    const i = (y * image.width + x) * 4;
    if (0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2] >= luminance) pixels++;
  }
  frames.push({ ...f, pixels, coverage: pixels > 0 ? 1 : 0 });
  if (firstStable(frames) !== null) break;
}
const index = firstStable(frames);
assert.ok(index > 0, 'An earlier negative frame is required.');
const previous = frames[index - 1], selected = frames[index], confirmation = frames[index + 2];
assert.equal(previous.pixels, 0);
await copyFile(join(directory, previous.file), join(directory, 'onset-previous.png'));
await copyFile(join(directory, selected.file), join(directory, 'onset-selected.png'));
const hashes = {};
for (const name of ['onset-previous.png', 'onset-selected.png']) hashes[name] = createHash('sha256').update(await readFile(join(directory, name))).digest('hex');
const result = { method: 'c32-supplemental-torch-luminance-boundary-v1', roi, luminance, minimumPixels: 1, stableFrames: 3,
  note: 'Supplemental visual check, not the imposed C22 20% metric. Human inspection required; no exact single-photon/pixel claim.',
  previous, selected, confirmation, navigationMs: selected.navigationMs,
  fromFirstRafMs: selected.navigationMs - raw.observer.firstRafMs, hashes, frames };
await writeFile(join(directory, 'visual-onset.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
