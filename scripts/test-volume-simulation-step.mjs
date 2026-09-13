/**
 * Source + behavioral contracts for the extracted Volume3D encodeSimulationStep mixin.
 * No WebGPU — verifies dispatch grouping, order, and single compute() on the flat batch.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
try {
const { volumeSimulationStepOps } = await vite.ssrLoadModule(
  '/src/volume/engine/volumeSimulationStepOps.ts',
);

const engineSource = await readFile(join(root, 'src/volume/VolumeFireEngine.ts'), 'utf8');
const mixinSource = await readFile(
  join(root, 'src/volume/engine/volumeSimulationStepOps.ts'),
  'utf8',
);
const sourcesList = await readFile(join(root, 'scripts/volume-engine-sources.mjs'), 'utf8');

assert.match(engineSource, /attachVolumeSimulationStepOps\(VolumeFireEngineImpl\)/);
assert.doesNotMatch(
  engineSource,
  /encodeSimulationStep\(controls\) \{/,
  'encodeSimulationStep must live on the mixin, not the nocheck class',
);
assert.match(sourcesList, /volumeSimulationStepOps\.ts/);
assert.match(mixinSource, /encodeSimulationStep\(this: VolumeEngineCoreHost/);
assert.match(mixinSource, /advectionBatch\.push\(this\.advectVelocityPass\)/);
assert.match(mixinSource, /advectionBatch\.push\(this\.divergenceRawPass, this\.divergenceFinalizePass\)/);
assert.match(mixinSource, /projectionBatch\.push\(this\.projectPass, this\.advectDyePass\)/);
assert.match(mixinSource, /this\.renderer\.compute\(computeBatch\)/);
assert.match(mixinSource, /this\.renderer\.compute\(group\.nodes\)/);
assert.match(mixinSource, /interactionPending \? this\.interactionResolvePass : this\.resolveEmissionPass/);
assert.match(mixinSource, /if \(interactionPending\) this\.consumeInteractionCapsules\(\)/);

function makePass(name) {
  return { name, count: 0 };
}

function makeHost(overrides = {}) {
  const batches = {
    maintenance: [],
    advection: [],
    pressure: [],
    projection: [],
    emission: [],
    occupancy: [],
    flat: [],
  };
  const emitter = {
    envelope: 1,
    allocatedSampleCount: 8,
    settings: { surfaceEmissionRate: 1, smokeDensity: 1, temperature: 1 },
    emitPass: makePass('emit'),
  };
  const computes = [];
  return {
    uDt: { value: 0 },
    uTurbulence: { value: 0 },
    simulationBatches: batches,
    simulationLogicalGroups: [
      { id: 'maintenance', label: 'Maintenance', nodes: batches.maintenance },
      { id: 'advection', label: 'Advection', nodes: batches.advection },
      { id: 'pressure', label: 'Pression', nodes: batches.pressure },
      { id: 'projection', label: 'Projection', nodes: batches.projection },
      { id: 'emission', label: 'Émission', nodes: batches.emission },
      { id: 'occupancy', label: 'Occupancy', nodes: batches.occupancy },
    ],
    timelineClearDispatchPending: false,
    domainPressureDirty: false,
    clearPrimaryPass: makePass('clear-primary'),
    clearPressurePass: makePass('clear-pressure'),
    clearEmissionPass: makePass('clear-emission'),
    advectVelocityPass: makePass('advect-vel'),
    vorticityConfinePass: makePass('vort-confine'),
    vorticityCommitPass: makePass('vort-commit'),
    divergenceRawPass: makePass('div-raw'),
    divergenceFinalizePass: makePass('div-fin'),
    jacobiAB: makePass('jacobi-ab'),
    jacobiBA: makePass('jacobi-ba'),
    projectPass: makePass('project'),
    advectDyePass: makePass('advect-dye'),
    maccormackCorrectDyePass: makePass('mac-correct'),
    maccormackCommitDyePass: makePass('mac-commit'),
    resolveEmissionPass: makePass('resolve'),
    interactionResolvePass: makePass('interaction-resolve'),
    interactiveMaterialsEnabled: false,
    interactionCapsuleCount: 0,
    consumeInteractionCapsules() {},
    downsampleCoarseDensityPass: makePass('occupancy'),
    hybridBudget: { effectivePressureIterations: 2 },
    emitters: new Map([['e0', emitter]]),
    pendingGpuPassCapture: null,
    activeGpuPassCapture: null,
    simulationTime: 1.25,
    lastEmittedSampleWork: 0,
    lastActiveEmitterSlots: 0,
    lastResolveDispatched: false,
    renderer: { compute(nodes) { computes.push(nodes); } },
    updateEmitterUniforms() {},
    computes,
    emitter,
    ...overrides,
  };
}

const slHost = makeHost();
const slCount = volumeSimulationStepOps.encodeSimulationStep.call(slHost, {
  simulationSpeed: 1,
  turbulence: 0,
  vorticityConfinement: 0,
  pressureIterations: 2,
  advectionScheme: 'semi-lagrangian',
  emissionEnabled: true,
});
assert.equal(slCount, 2 + 6 + 1 + 1 + 1, '2 jacobi + 6 core + emit + resolve + occupancy');
assert.deepEqual(
  slHost.simulationBatches.advection.map((pass) => pass.name),
  ['advect-vel', 'div-raw', 'div-fin'],
);
assert.deepEqual(
  slHost.simulationBatches.pressure.map((pass) => pass.name),
  ['jacobi-ab', 'jacobi-ba'],
);
assert.deepEqual(
  slHost.simulationBatches.projection.map((pass) => pass.name),
  ['project', 'advect-dye'],
);
assert.equal(slHost.computes.length, 1, 'non-capture path submits one compute array');
assert.equal(slHost.computes[0], slHost.simulationBatches.flat);
assert.equal(slHost.lastResolveDispatched, true);
assert.equal(slHost.lastActiveEmitterSlots, 1);
assert.equal(slHost.lastEmittedSampleWork, 8);
assert.equal(slHost.emitter.emitPass.count, 8);

const macHost = makeHost({
  timelineClearDispatchPending: true,
});
const macCount = volumeSimulationStepOps.encodeSimulationStep.call(macHost, {
  simulationSpeed: 1,
  turbulence: 4,
  vorticityConfinement: 1,
  pressureIterations: 2,
  advectionScheme: 'maccormack',
  emissionEnabled: false,
});
assert.equal(macHost.uTurbulence.value, 4);
assert.equal(macHost.timelineClearDispatchPending, false);
assert.deepEqual(
  macHost.simulationBatches.maintenance.map((pass) => pass.name),
  ['clear-primary', 'clear-pressure', 'clear-emission'],
);
assert.deepEqual(
  macHost.simulationBatches.advection.map((pass) => pass.name),
  ['advect-vel', 'vort-confine', 'vort-commit', 'div-raw', 'div-fin'],
);
assert.deepEqual(
  macHost.simulationBatches.projection.map((pass) => pass.name),
  ['project', 'advect-dye', 'mac-correct', 'mac-commit'],
);
assert.equal(macHost.simulationBatches.emission.length, 0);
assert.equal(macCount, 3 + 2 + 2 + 2 + 6 + 1, 'clear + vorticity + jacobi + maccormack + core + occupancy');

let consumedInteractions = 0;
const interactionHost = makeHost({
  emitters: new Map(),
  interactiveMaterialsEnabled: true,
  interactionCapsuleCount: 3,
  consumeInteractionCapsules() {
    consumedInteractions += 1;
  },
});
const interactionCount = volumeSimulationStepOps.encodeSimulationStep.call(interactionHost, {
  simulationSpeed: 1,
  turbulence: 0,
  vorticityConfinement: 0,
  pressureIterations: 2,
  advectionScheme: 'semi-lagrangian',
  emissionEnabled: false,
});
assert.deepEqual(
  interactionHost.simulationBatches.emission.map((pass) => pass.name),
  ['interaction-resolve'],
  'pending capsules replace the historical resolve even without an active emitter',
);
assert.equal(interactionCount, 2 + 6 + 1 + 1, 'core + local resolve + occupancy');
assert.equal(consumedInteractions, 1);
assert.equal(interactionHost.lastResolveDispatched, true);

const fuelHost = makeHost({
  emitters: new Map(),
  interactiveMaterialsEnabled: false,
  fuelReactionActive: true,
  combustFuelPass: makePass('fuel-reaction'),
});
const fuelControls = {
  simulationSpeed: 1, turbulence: 0, vorticityConfinement: 0,
  pressureIterations: 2, advectionScheme: 'semi-lagrangian', emissionEnabled: false,
};
volumeSimulationStepOps.encodeSimulationStep.call(fuelHost, fuelControls);
assert.deepEqual(fuelHost.simulationBatches.emission.map((pass) => pass.name), ['fuel-reaction'],
  'previously deposited/restored fuel continues with tools disabled and no emitter');
fuelHost.fuelReactionActive = false;
volumeSimulationStepOps.encodeSimulationStep.call(fuelHost, fuelControls);
assert.equal(fuelHost.simulationBatches.emission.length, 0,
  'after clearing fuel activity no optional fuel pass remains at idle');

console.log(
  '[volume-simulation-step:behavior] groupes, submit unique et remplacement resolve VFX borné vérifiés.',
);
} finally {
  await vite.close();
}
