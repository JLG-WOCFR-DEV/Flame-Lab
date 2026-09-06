/**
 * CPU contracts for hitch-aware simulation catch-up.
 * A missed vsync must not run the full 4-substep budget (V3 idle-after spiral).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  CATCH_UP_HITCH_SECONDS,
  CATCH_UP_HITCH_SUBSTEPS,
  MAX_SIMULATION_STEPS,
  SIMULATION_STEP,
  catchUpAccumulatorSeconds,
  catchUpSubstepLimit,
} = await import('../src/volume/volumeEngineConstants.ts');

assert.equal(SIMULATION_STEP, 1 / 120);
assert.equal(MAX_SIMULATION_STEPS, 4);
assert.equal(CATCH_UP_HITCH_SUBSTEPS, 2);
assert.ok(CATCH_UP_HITCH_SECONDS > 0.02, 'hitch threshold sits just above the Safe 20 ms p95');
assert.ok(CATCH_UP_HITCH_SECONDS < 1 / 30, 'hitch threshold is below the 33 ms delta clamp');

assert.equal(catchUpSubstepLimit(0, 4), 4, 'first frame / zero delta keeps the authored cap');
assert.equal(catchUpSubstepLimit(1 / 60, 4), 4, '16.7 ms vsync keeps 4');
assert.equal(catchUpSubstepLimit(0.0185, 4), 4, 'passing V3 p95 ~18.5 ms keeps 4');
assert.equal(catchUpSubstepLimit(0.02, 4), 4, 'exact 20 ms budget keeps 4');
assert.equal(catchUpSubstepLimit(CATCH_UP_HITCH_SECONDS, 4), 4, 'threshold itself is not a hitch');
assert.equal(catchUpSubstepLimit(CATCH_UP_HITCH_SECONDS + 1e-6, 4), 2, 'just past vsync miss caps at 2');
assert.equal(catchUpSubstepLimit(0.03396, 4), 2, 'RV6 run-4 idle-after p95 caps at 2');
assert.equal(catchUpSubstepLimit(1 / 30, 4), 2, 'delta clamp 33 ms caps at 2');
assert.equal(catchUpSubstepLimit(0.03396, 1), 1, 'hybrid cap of 1 still wins');
assert.equal(catchUpSubstepLimit(0.0167, 3), 3, 'healthy frame keeps a reduced hybrid cap');
assert.equal(catchUpSubstepLimit(Number.NaN, 4), 4, 'non-finite delta does not force a hitch');
assert.equal(catchUpSubstepLimit(0.04, 8), 2, 'authored values above MAX_SIMULATION_STEPS still hitch-cap at 2');

assert.equal(catchUpAccumulatorSeconds(4), SIMULATION_STEP * 4);
assert.equal(catchUpAccumulatorSeconds(2), SIMULATION_STEP * 2);
assert.ok(
  catchUpAccumulatorSeconds(2) < 0.02,
  'hitch accumulator stays under one 20 ms vsync of sim',
);

const hitchBudget = catchUpAccumulatorSeconds(catchUpSubstepLimit(0.03396, 4));
const requested = 0.03396;
assert.ok(requested > hitchBudget, 'a 33 ms frame must drop sim time rather than run 4 ticks');
assert.equal(Math.round(hitchBudget / SIMULATION_STEP), 2);

const engine = await readFile(join(root, 'src/volume/VolumeFireEngine.ts'), 'utf8');
assert.match(engine, /catchUpSubstepLimit\(\s*rawDelta/);
assert.match(engine, /catchUpAccumulatorSeconds\(maxSubsteps\)/);
assert.doesNotMatch(
  engine,
  /const maxAccumulator = SIMULATION_STEP \* MAX_SIMULATION_STEPS/,
  'healthy-frame 4-step accumulator must not ignore the hitch cap',
);

console.log('[volume-catch-up:behavior] hitch cap 2 substeps above 1/48 s, leftover dropped, 20 ms budget unchanged.');
