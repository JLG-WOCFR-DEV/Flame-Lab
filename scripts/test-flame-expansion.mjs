import assert from 'node:assert/strict';
import { stepAdvectedFlame } from '../src/volume/flameField.ts';
import { createUniformAperturePressureGeometry, jacobiAperturePressureSweep } from '../src/volume/aperturePressureOracle.ts';

// Independent existing pressure oracle: an added positive divergence target
// is subtracted from div(u*) before the existing negative-Laplacian Jacobi.
const geometry=createUniformAperturePressureGeometry([3,1,1],[1,1,1]);
const target=stepAdvectedFlame({state:{flame:.5},deltaSeconds:0,gains:{expansionPerSecond:3}}).divergence;
assert.equal(target,1.5);
const zero=new Float64Array(3);
const rolledBack=jacobiAperturePressureSweep({...geometry,divergence:zero,minimumFluidFraction:.1},zero);
assert.deepEqual(rolledBack,zero);
const pressure=jacobiAperturePressureSweep({...geometry,divergence:new Float64Array([0,-target,0]),minimumFluidFraction:.1},zero);
assert.equal(pressure[1],.75);
// u' = u* - grad(p): a pressure peak drives outward velocities.
assert.ok(-(pressure[1]-pressure[0])<0);
assert.ok(-(pressure[2]-pressure[1])>0);
assert.equal(target,stepAdvectedFlame({state:{flame:.5},deltaSeconds:1/120,gains:{expansionPerSecond:3}}).divergence);
console.log('[flame-expansion:behavior] RHS sign, upward target without dt, existing Jacobi and zero rollback; CPU only, not closed-domain convergence.');
