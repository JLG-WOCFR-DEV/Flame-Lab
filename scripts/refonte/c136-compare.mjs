// The C37 runner owns the Portly server, Chrome session and campaign lock.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { PNG } from '../recipes/analysis.mjs';
import { IDS, RECIPES, VIEWPORT } from '../recipes/config.mjs';

const root = resolve(import.meta.dirname, '../../artifacts/refonte/C136');
const tsl = join(root, 'tsl');
const json = path => JSON.parse(readFileSync(path));
function raw(name) {
  const bytes = readFileSync(join(root, name + '.rgba'));
  assert.equal(bytes.length, VIEWPORT.width * VIEWPORT.height * 4);
  return bytes;
}

function difference([xmin, ymin, xmax, ymax], a, b, baseA, baseB) {
  let error = 0, energyA = 0, energyB = 0;
  for (let y = ymin; y < ymax; y++) {
    for (let x = xmin; x < xmax; x++) {
      const offset = 4 * (x + y * VIEWPORT.width);
      for (let i = offset; i < offset + 3; i++) {
        const da = a[i] - (baseA?.[i] ?? 0);
        const db = b[i] - (baseB?.[i] ?? 0);
        error += Math.abs(da - db);
        energyA += Math.abs(da);
        energyB += Math.abs(db);
      }
    }
  }
  return { mae: error / (3 * (xmax - xmin) * (ymax - ymin)), energyA, energyB };
}

// C136 review: energy and mean error do not locate the flame (a vertically
// flipped Bougie stayed under both). Compare the signal centroid in the C37
// rectangle, as a fraction of its width and height. Threshold set after the
// first captures (observed ≤ 0.019), see the journal.
const CENTROID_LIMIT = 0.1;
function centroid([xmin, ymin, xmax, ymax], image, base, flip = false) {
  let weight = 0, sx = 0, sy = 0;
  for (let y = ymin; y < ymax; y++) {
    const row = flip ? ymax - 1 - (y - ymin) : y;
    for (let x = xmin; x < xmax; x++) {
      const offset = 4 * (x + row * VIEWPORT.width);
      let e = 0;
      for (let i = offset; i < offset + 3; i++) e += Math.abs(image[i] - base[i]);
      weight += e; sx += e * x; sy += e * y;
    }
  }
  assert.ok(weight > 0);
  return [(sx / weight - xmin) / (xmax - xmin), (sy / weight - ymin) / (ymax - ymin)];
}

function compareRecipe(native, run) {
  const { id } = native;
  const observed = json(join(tsl, '1-' + id, 'c136-observed.json'));
  assert.equal(observed.engine, 'tsl');
  assert.equal(observed.profile, 'balanced');
  for (const [key, value] of Object.entries({ ...native.params, ...native.look })) {
    assert.deepEqual(observed.params[key], value, id + '.' + key);
  }
  assert.deepEqual(native.grid.dims, run.grid.dims);
  assert.deepEqual(native.grid.worldSize, run.grid.worldSize);
  assert.deepEqual(native.size, [1280, 900]);
  assert.deepEqual(native.camera, observed.pose);
  assert.equal(native.time, 2);
  assert.ok(Math.abs(observed.time - native.time) < 1e-7);
  assert.equal(observed.quality.pressureCycles, 1);
  assert.equal(observed.quality.maxSubsteps, 1);
  function png(file) {
    const { data, width, height } = PNG.sync.read(readFileSync(join(tsl, file)));
    assert.deepEqual([width, height], native.size);
    return data;
  }
  const after = png(run.frames.find(frame => frame.time === native.time).file);
  const metric = difference(RECIPES[id].roi, raw(id + '-2'), after, raw(id + '-0'), png(run.background.file));
  const energyRatio = metric.energyA / metric.energyB;
  assert.ok(Number.isFinite(energyRatio));
  const roi = RECIPES[id].roi;
  const reference = centroid(roi, after, png(run.background.file));
  const offset = (image, flip) => centroid(roi, image, raw(id + '-0'), flip).map((v, i) => v - reference[i]);
  const centroidOffset = offset(raw(id + '-2'), false);
  // Must-fail witness: the same native pixels flipped vertically.
  const flipped = offset(raw(id + '-2'), true);
  assert.ok(Math.abs(flipped[1]) > CENTROID_LIMIT, id + ' : témoin retourné non détecté');
  const placed = centroidOffset.every(v => Math.abs(v) <= CENTROID_LIMIT);
  return { id, mae: metric.mae, energyRatio, centroidOffset, flippedOffset: flipped[1],
    pass: metric.mae <= 8 && Math.abs(energyRatio - 1) <= 0.25 && placed };
}

if (process.argv.includes('--oracle')) {
  await import('./c136-oracle.mjs');
} else if (process.argv.includes('--wasm')) {
  process.env.FLAME_LOT = 'C136';
  process.env.FLAME_HEADED = '0';
  const { compareWasm } = await import('./c136-wasm.mjs');
  await compareWasm(process.argv[process.argv.indexOf('--wasm') + 1]);
} else if (process.argv.includes('--capture')) {
  const result = spawnSync('npm', [
    'run', 'recipes:check', '--', '--out', tsl, '--port', '5336', '--recipes', 'bois,bougie,torche,brasier,lance,fumee',
  ], {
    stdio: 'inherit',
    env: { ...process.env, FLAME_LOT: 'C136', FLAME_HEADED: '0',
      NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=./scripts/refonte/c136-observe.mjs'].filter(Boolean).join(' ') },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  const capture = json(join(tsl, 'capture.json'));
  assert.ok(capture.headless && capture.complete && capture.sourceUnchanged);
  const comparisons = json(join(root, 'native.json')).map(native =>
    compareRecipe(native, capture.runs.find(run => run.id === native.id)));
  assert.deepEqual(comparisons.map(c => c.id).sort(), [...IDS].sort());
  const temporal = Array.from({ length: 7 }, (_, i) =>
    difference(RECIPES.bois.roi, raw('bois-held-' + i), raw('bois-held-' + (i + 1))).mae);
  const result = { comparisons, temporal, pass: comparisons.every(c => c.pass) && temporal.every(v => v <= 2) };
  writeFileSync(join(root, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  if (!result.pass) process.exitCode = 1;
}
