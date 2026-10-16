/** CPU f32 replay of the GPU dt formula against a recorded projection overshoot.
 * This bounds the pre-projection estimate; the final GPU CFL check still rules.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';

const f = Math.fround;
const acceptance = 0.45;
const target = 0.42;
const maxDt = 1 / 120;
const dy = 1.5 / 48;
const recorded = {
  rate: 112.25302124023438,
  dt: 0.0039648390375077724,
  projectedCfl: 0.4530186057090759,
  gravity: 9.81,
};

function gpuDt(rate, acceleration, cflTarget) {
  const a = f(acceleration / dy);
  const discriminant = f(f(rate * rate) + f(f(4 * a) * f(cflTarget)));
  const dt = f(f(2 * f(cflTarget)) / f(f(rate) + f(Math.sqrt(discriminant))));
  return f(Math.min(f(maxDt), dt));
}

const oldDt = gpuDt(recorded.rate, recorded.gravity, acceptance);
const newDt = gpuDt(recorded.rate, recorded.gravity, target);
const originalBound = recorded.rate * recorded.dt
  + recorded.gravity / dy * recorded.dt ** 2;
const measuredProjectionMultiplier = recorded.projectedCfl / originalBound;
const projectedAtNewDtIfSameMultiplier = measuredProjectionMultiplier
  * (recorded.rate * newDt + recorded.gravity / dy * newDt ** 2);
assert.ok(Math.abs(oldDt - recorded.dt) < 1e-8, 'f32 old dt must reproduce recorded GPU value');
assert.ok(Math.abs(originalBound - acceptance) < 1e-6, 'recorded pre-projection bound must reach 0.45');
assert.ok(recorded.projectedCfl > acceptance, 'recorded projected CFL must reproduce failure');
assert.ok(projectedAtNewDtIfSameMultiplier < acceptance, 'measured amplification must fit explicit margin');

let maximumPreprojectionBound = 0;
for (const gravity of [9.81, 19.62]) for (let i = 0; i <= 2000; i++) {
  const rate = f(i / 2);
  const dt = gpuDt(rate, gravity, target);
  const bound = rate * dt + gravity / dy * dt * dt;
  maximumPreprojectionBound = Math.max(maximumPreprojectionBound, bound);
  assert.ok(bound <= target + 2e-6, `pre-projection dt escaped target at rate ${rate}`);
}
const report = {
  scope: 'CPU f32 dt replay; projection multiplier extrapolation is not a GPU guarantee',
  acceptance, target, dy, recorded, oldDt, newDt, originalBound,
  measuredProjectionMultiplier, projectedAtNewDtIfSameMultiplier,
  maximumPreprojectionBound,
  projectionMultiplierBudget: acceptance / target,
  observedExcess: recorded.projectedCfl - acceptance,
  reservedMargin: acceptance - target,
};
writeFileSync(artifactPath('gpu-cfl-margin-review.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
