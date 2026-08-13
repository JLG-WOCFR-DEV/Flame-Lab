#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  VORTICITY_CONFINEMENT_DISPATCH_EPS,
  VORTICITY_CONFINEMENT_METHOD,
  vec3Cross,
  vec3Length,
  vorticityConfinementForce,
  vorticityFromCenteredPairs,
} from '../src/volume/vorticityConfinement.ts';

assert.equal(VORTICITY_CONFINEMENT_METHOD, 'vorticity-confinement-fedkiw-v1');
assert.equal(VORTICITY_CONFINEMENT_DISPATCH_EPS, 1e-4);

const invCell = { x: 1, y: 1, z: 1 };

// Rigid rotation about +Y: u = (z, 0, -x) sampled on a 2h=2 stencil (h = 1).
// Continuum ω = (0, 2, 0); the discrete 2h curl recovers the same.
const omega = vorticityFromCenteredPairs(
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  invCell,
);
assert.ok(Math.abs(omega.x) < 1e-12, 'ω.x of a Y-rotation is 0');
assert.ok(Math.abs(omega.y - 2) < 1e-12, 'discrete curl recovers ω.y = 2');
assert.ok(Math.abs(omega.z) < 1e-12, 'ω.z of a Y-rotation is 0');

const inactive = vorticityConfinementForce(omega, { x: 1, y: 0, z: 0 }, 0, 0.5);
assert.deepEqual(inactive, { x: 0, y: 0, z: 0 }, 'ε = 0 is a no-op (rollback)');

const belowEps = vorticityConfinementForce(
  omega,
  { x: 1, y: 0, z: 0 },
  VORTICITY_CONFINEMENT_DISPATCH_EPS,
  0.5,
);
assert.deepEqual(belowEps, { x: 0, y: 0, z: 0 }, 'ε ≤ 1e-4 dispatches nothing');

const degenerate = vorticityConfinementForce(omega, { x: 0, y: 0, z: 0 }, 0.5, 0.5);
assert.deepEqual(degenerate, { x: 0, y: 0, z: 0 }, 'vanishing ∇|ω| yields no force');

const force = vorticityConfinementForce(omega, { x: 4, y: 0, z: 0 }, 0.5, 0.25);
assert.ok(Number.isFinite(force.x) && Number.isFinite(force.y) && Number.isFinite(force.z));
assert.ok(Math.abs(force.x) < 1e-12, 'N along +X and ω along +Y → force along +Z');
assert.ok(Math.abs(force.y) < 1e-12);
assert.ok(force.z > 0, 'N × ω points toward +Z for this stencil');

const expected = vec3Cross({ x: 1, y: 0, z: 0 }, omega);
assert.ok(Math.abs(force.z - expected.z * 0.5 * 0.25) < 1e-12, 'force = ε · h · (N × ω)');
assert.ok(Math.abs(vec3Length({ x: 1, y: 0, z: 0 }) - 1) < 1e-12);

console.log('[vorticity:behavior] Fedkiw curl, ε=0 no-op, degenerate gradient and ε·h·(N×ω) verified (CPU mirror, not a TSL compilation proof).');
