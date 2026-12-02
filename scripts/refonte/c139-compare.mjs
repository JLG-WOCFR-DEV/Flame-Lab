// Rejudge the native and TSL exports independently against C126. Images contain
// the same HDR inputs; the signed difference isolates the displaced lookup.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { displacement, HAZED_PIXELS } from './c126-heat-haze-browser.mjs';
import { PNG } from '../recipes/analysis.mjs';
import {
  compareHaze,
  ABSOLUTE_SHARE,
  RELATIVE,
  WEIGHT_RELATIVE,
  WEIGHT_FLOOR,
  DEPTH_CELLS,
  ACTIVE_SHARE,
} from './c126-heat-haze-verdict.mjs';
import { CORRUPTIONS } from './c126-heat-haze-parity.mjs';

const root = new URL('../../artifacts/refonte/C139/', import.meta.url);
function fieldAgreement(a, b, cellSize) {
  assert.equal(a.length, b.length);
  assert.ok(a.every(Number.isFinite) && b.every(Number.isFinite));
  let peak = 0,
    weight = 0,
    moment = 0;
  for (let i = 0; i < a.length; i += 4) {
    peak = Math.max(peak, Math.hypot(a[i], a[i + 1]));
    weight = Math.max(weight, a[i + 3]);
    moment = Math.max(moment, a[i + 2]);
  }
  let active = 0,
    weighted = 0,
    devMiss = 0,
    momMiss = 0;
  const close = (x, y, max, rel) => Math.abs(x - y) <= Math.max(ABSOLUTE_SHARE * max, rel * Math.max(x, y));
  for (let i = 0; i < a.length; i += 4) {
    const mag = Math.hypot(a[i], a[i + 1]),
      other = Math.hypot(b[i], b[i + 1]);
    if (mag > ABSOLUTE_SHARE * peak) active++;
    if (
      Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]) >
      Math.max(ABSOLUTE_SHARE * peak, RELATIVE * Math.max(mag, other))
    )
      devMiss++;
    let ok =
      close(a[i + 3], b[i + 3], weight, WEIGHT_RELATIVE) &&
      close(a[i + 2], b[i + 2], moment, WEIGHT_RELATIVE);
    if (a[i + 3] > WEIGHT_FLOOR * weight) {
      weighted++;
      ok &&= Math.abs(a[i + 2] / a[i + 3] - b[i + 2] / b[i + 3]) <= DEPTH_CELLS * cellSize;
    }
    if (!ok) momMiss++;
  }
  const devBudget = Math.ceil(ACTIVE_SHARE * active),
    momBudget = Math.ceil(ACTIVE_SHARE * weighted);
  return {
    active,
    weighted,
    devMiss,
    momMiss,
    devBudget,
    momBudget,
    pass: active > 0 && weighted > 0 && devMiss <= devBudget && momMiss <= momBudget,
  };
}
const SIGNED_LIMIT = 0.25;
function signal(on, off, w, h) {
  assert.equal(on.length, w * h * 4);
  assert.equal(off.length, on.length);
  const delta = new Int16Array(w * h * 3);
  let energy = 0,
    sx = 0,
    sy = 0;
  for (let p = 0; p < w * h; p++)
    for (let c = 0; c < 3; c++) {
      const d = on[p * 4 + c] - off[p * 4 + c];
      delta[p * 3 + c] = d;
      energy += Math.abs(d);
      sx += Math.abs(d) * (p % w);
      sy += Math.abs(d) * Math.floor(p / w);
    }
  assert.ok(energy > 0);
  return { delta, energy, center: [sx / (w * energy), sy / (h * energy)] };
}
function temporalChange(previous, next) {
  let total = 0, count = 0;
  for (let j = 0; j < next.length; j += 2) {
    const magnitude = (v) => Math.hypot(v[j], v[j+1]);
    if (Math.max(magnitude(previous), magnitude(next)) <= HAZED_PIXELS) continue;
    total += Math.hypot(next[j] - previous[j], next[j+1] - previous[j+1]);
    count++;
  }
  assert.ok(count > 0 && total > 0, 'Champ de déviation temporel figé');
  return total / count;
}
const results = [];
let previous;
for (let i = 0; i < 4; i++) {
  const dir = new URL('frame-' + i + '/', root);
  const read = (name) => readFileSync(new URL(name, dir));
  const half = (name) => {
    const b = read(name);
    return Float32Array.from(new Float16Array(b.buffer, b.byteOffset, b.byteLength / 2));
  };
  const m = JSON.parse(read('meta.json')),
    [w, h] = m.size,
    size = [Math.floor(w / 4), Math.floor(h / 4)];
  const heat = half('scalars.bin').filter((_, j) => j % 4 === 1);
  const a = half('field.bin'),
    b = half('native-field.bin');
  const raw = {
    ...m,
    heat: { values: heat },
    field: { size, values: a },
    march: { size, values: half('march.bin') },
  };
  const tsl = compareHaze(raw);
  const native = compareHaze({ ...raw, field: { size, values: b } });
  const corruptions = {};
  if (i === 0)
    for (const [name, mutate] of Object.entries(CORRUPTIONS)) {
      const copy = structuredClone({ ...raw, field: { size, values: b } });
      mutate(copy);
      corruptions[name] = compareHaze(copy).failures;
      assert.ok(corruptions[name].length, name);
    }
  const png = (name) => {
    const pic = PNG.sync.read(read(name));
    assert.deepEqual([pic.width, pic.height], [w, h]);
    return pic.data;
  };
  const ref = signal(png('on.png'), png('off.png'), w, h);
  const candidate = signal(read('native-on.rgba'), read('native-off.rgba'), w, h);
  // C139 review: energy and placement are blind to the sign of the
  // distortion (swapping native on/off passed). Signed relative error
  // Σ|Δnative − ΔTSL| / Σ|ΔTSL| ≤ 0.25, threshold chosen AFTER the captures
  // (candidate 0.112–0.115). Must-fail witnesses: swapped and null pairs.
  const signedRelative = (cand) => {
    let s = 0;
    for (let j = 0; j < ref.delta.length; j++) s += Math.abs(cand[j] - ref.delta[j]);
    return s / ref.energy;
  };
  const inverted = signedRelative(candidate.delta.map((v) => -v));
  const nullPair = signedRelative(new Int16Array(ref.delta.length));
  assert.ok(inverted > SIGNED_LIMIT, 'témoin inversé non détecté');
  assert.ok(nullPair > SIGNED_LIMIT, 'témoin nul non détecté');
  const signedError = signedRelative(candidate.delta);
  let error = 0;
  for (let j = 0; j < ref.delta.length; j++) error += Math.abs(ref.delta[j] - candidate.delta[j]);
  const mae = error / ref.delta.length,
    ratio = candidate.energy / ref.energy,
    placement = ref.center.map((v, j) => candidate.center[j] - v);
  const images = {
    mae,
    ratio,
    placement,
    signalTSL: ref.energy,
    signalNative: candidate.energy,
    signedError,
    witnesses: { inverted, null: nullPair },
    pass: mae <= 2 && Math.abs(ratio - 1) <= 0.25 && placement.every((d) => Math.abs(d) <= 0.1) && signedError <= SIGNED_LIMIT,
  };
  const paired = fieldAgreement(a, b, m.cellSize);
  const cpu = read('rust-field.f32');
  const rust = fieldAgreement(
    new Float32Array(cpu.buffer, cpu.byteOffset, cpu.byteLength / 4),
    b,
    m.cellSize,
  );
  const offsets = [a,b].map(rgba => displacement({
    size, values:rgba.filter((_, n) => n % 4 < 2), gain:m.gain,
    projection:[m.camera.projection[0],m.camera.projection[5]]
  }, w, h));
  const changePx = previous ? offsets.map((v,k) => temporalChange(previous[k], v)) : null;
  previous = offsets;
  const record = {
    frame: i,
    time: m.time,
    tsl,
    native,
    paired,
    rust,
    images,
    corruptions,
    changePx,
  };
  console.log(JSON.stringify({ frame: i, tsl: tsl.failures, native: native.failures, paired, images }));
  results.push(record);
}
const pass =
  results.every((r) => r.tsl.pass && r.native.pass && r.paired.pass && r.rust.pass && r.images.pass);
writeFileSync(new URL('comparison.json', root), JSON.stringify({ results, pass }, null, 2) + '\n');
assert.ok(pass, 'Au moins une porte C139 en échec');
