/** Independent f64 equivalence check of the GPU air-hydrostatic shift.
 * This script does not compile WGSL or validate f32 convergence.
 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { projectLiquid } from './pressure.mjs';
import { artifactPath } from './artifact-path.mjs';
const cases = [];
for (const name of ['empty-air', 'water-fuel-layers', 'localized-fuel-impulse']) {
  const width = 16, height = 20, dx = 0.02, dy = 0.02, dt = 1 / 120, g = 9.81, air = 1.2;
  const water = new Float64Array(width * height), fuel = new Float64Array(width * height), solid = new Uint8Array(width * height);
  if (name === 'water-fuel-layers') for (let y = 0; y < 9; y++) for (let x = 0; x < width; x++) (y < 6 ? water : fuel)[y * width + x] = 1;
  if (name === 'localized-fuel-impulse') for (let y = 3; y < 8; y++) for (let x = 4; x < 9; x++) fuel[y * width + x] = 0.7;
  const density = i => air + (1000 - air) * water[i] + (750 - air) * fuel[i];
  const u = new Float64Array((width + 1) * height), fullV = new Float64Array(width * (height + 1)), shiftedV = new Float64Array(fullV.length);
  if (name === 'localized-fuel-impulse') u[6 * (width + 1) + 5] = 0.2;
  for (let y = 1; y <= height; y++) for (let x = 0; x < width; x++) {
    const below = (y - 1) * width + x;
    const beta = y === height ? 1 / density(below) : 2 / (density(below) + density(y * width + x));
    fullV[y * width + x] = -g * dt;
    shiftedV[y * width + x] = -g * dt * (1 - air * beta);
  }
  const options = { width, height, dx, dy, dt, water, fuel, solid, u, mode: 'mixture', tolerance: 1e-11, maxIterations: 4096 };
  const full = projectLiquid({ ...options, v: fullV }), shifted = projectLiquid({ ...options, v: shiftedV });
  let maxVelocityDifference = 0, maxPressureDifference = 0;
  for (let i = 0; i < u.length; i++) maxVelocityDifference = Math.max(maxVelocityDifference, Math.abs(full.u[i] - shifted.u[i]));
  for (let i = 0; i < fullV.length; i++) maxVelocityDifference = Math.max(maxVelocityDifference, Math.abs(full.v[i] - shifted.v[i]));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, hydrostaticAir = air * g * (height - y - 0.5) * dy;
    maxPressureDifference = Math.max(maxPressureDifference, Math.abs(full.pressure[i] - shifted.pressure[i] - hydrostaticAir));
  }
  assert.ok(maxVelocityDifference < 1e-8);
  assert.ok(maxPressureDifference < 1e-5);
  cases.push({ name, fullIterations: full.iterations, shiftedIterations: shifted.iterations,
    maxVelocityDifference, maxPressureDifference, shiftedDivergence: shifted.maxLiquidDivergence });
}
const result = { description: 'CPU f64 equivalence, not GPU or f32 qualification', cases };
await writeFile(artifactPath('gpu-pressure-shift-review.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
