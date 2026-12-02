// Compare the native snapshots to the TSL capture and the independent b32fd1c witness.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { indicators, PNG } from '../recipes/analysis.mjs';
import { RECIPES, VIEWPORT } from '../recipes/config.mjs';
import { PARITY_FRAME_KEYS, parityReference } from '../recipes/parity.mjs';

const root = 'artifacts/refonte/C140';
const native = join(root, 'native-images');
const tsl = join(root, 'tsl-c37');
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const witness = json(new URL('../fixtures/c140-images-b32fd1c.json', import.meta.url));
const looks = json(new URL('../../crates/flame-core/assets/native-look.json', import.meta.url));
const capture = json(join(tsl, 'capture.json'));
assert.equal(capture.complete, true);
assert.deepEqual(capture.viewport, VIEWPORT);
assert.equal(capture.dpr, 1);

function loadNative(id, step) {
  const image = new PNG(VIEWPORT);
  image.data = readFileSync(join(native, `${id}-${step}.rgba`));
  assert.equal(image.data.length, VIEWPORT.width * VIEWPORT.height * 4);
  writeFileSync(join(native, `${id}-${step}.png`), PNG.sync.write(image));
  return image;
}
function loadTSL(frame) {
  const image = PNG.sync.read(readFileSync(join(tsl, frame.file)));
  assert.deepEqual([image.width, image.height], [VIEWPORT.width, VIEWPORT.height]);
  return image;
}
function outside(values, reference) {
  return PARITY_FRAME_KEYS.filter((key) => {
    const a = values[key], b = reference[key];
    if (a === null || b === null || typeof a === 'boolean') return a !== b;
    assert.ok(Number.isFinite(a) && Number.isFinite(b), key);
    return Math.abs(a - b) > parityReference({ centre: b }, key).allowance;
  });
}
const rows = [];
for (const [id, calibration] of Object.entries(RECIPES)) {
  const run = capture.runs.find((r) => r.id === id && r.round === 1);
  assert.equal(run.engine, 'tsl');
  assert.equal(run.profile, 'balanced');
  assert.equal(run.framingOffset, 0);
  const settings = json(join(native, `${id}-settings.json`));
  const baseline = witness.recipes[id];
  assert.deepEqual(run.camera, baseline.camera, id + ' caméra du témoin');
  assert.deepEqual(settings.camera, run.camera, id + ' caméra native');
  assert.deepEqual(settings.look, looks[id], id + ' rendu C136');
  assert.deepEqual(settings.size, [VIEWPORT.width, VIEWPORT.height]);
  assert.equal(settings.grid.tier, 'M');
  assert.equal(run.grid.tier, 'M');
  assert.deepEqual(settings.grid.dims, run.grid.dims);
  assert.deepEqual(settings.grid.worldSize, run.grid.worldSize);
  const backNative = loadNative(id, 0), backTSL = loadTSL(run.background);
  for (const step of id === 'brasier' ? [30, 120, 480] : [30, 120]) {
    const time = step / 60;
    const frame = run.frames.find((f) => f.steps === step && f.time === time);
    assert.ok(frame, `${id} : capture manquante au pas ${step}`);
    const rust = indicators(loadNative(id, step), backNative, id, calibration);
    const reference = indicators(loadTSL(frame), backTSL, id, calibration);
    const before = baseline.frames[step];
    const previous = outside(before, reference);
    const current = outside(rust, reference);
    const regressions = current.filter((key) => !previous.includes(key));
    rows.push({ id, time, before, rust, reference, previous, outside: current, regressions });
  }
}
writeFileSync(join(root, 'native-tsl-images.json'), JSON.stringify(rows, null, 2) + '\n');
const passed = (key) => rows.filter((r) => r[key].length === 0).length;
console.log(`C44 sur ${rows.length} images : ${passed('previous')} conformes avant C140, ${passed('outside')} après.`);
const regressions = rows.filter((r) => r.regressions.length);
for (const row of regressions) console.error(`${row.id} à ${row.time} s : nouveau dépassement ${row.regressions.join(', ')}`);
if (regressions.length) process.exitCode = 1;
