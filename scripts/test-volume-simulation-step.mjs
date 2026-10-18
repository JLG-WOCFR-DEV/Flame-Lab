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
  const filmSteps = [];
  return {
    uDt: { value: 0 },
    uTurbulence: { value: 0 },
    uFloorFilmLift: { value: 0 },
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
    commitAdvectedDyePass: makePass('commit-dye'),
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
    advanceVisualFloorFilm(dt) { filmSteps.push(dt); },
    prepareFloorFilmGasEmission() { return false; },
    renderer: { compute(nodes) { assert.ok(filmSteps.length > 0, 'film advances before the compute submit'); computes.push(nodes); } },
    updateEmitterUniforms() {},
    computes,
    filmSteps,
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
assert.deepEqual(slHost.filmSteps, [1 / 120], 'film uses one fixed step, without multiplying simulation speed');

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
assert.deepEqual(macHost.simulationBatches.emission.map(pass => pass.name), ['commit-dye']);
assert.equal(macCount, 3 + 2 + 2 + 2 + 6 + 1 + 1, 'clear + vorticity + jacobi + maccormack + core + idle commit + occupancy');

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
assert.deepEqual(fuelHost.simulationBatches.emission.map(pass => pass.name), ['commit-dye'],
  'after clearing fuel activity, idle commit replaces reaction and keeps the gas advancing');

for (const withCapsules of [false, true]) {
  const filmHost = makeHost({
    emitters: new Map(),
    interactiveMaterialsEnabled: true,
    interactionCapsuleCount: withCapsules ? 1 : 0,
    floorFilmResolvePass: makePass('floor-film-resolve'),
    floorFilmInteractionResolvePass: makePass('floor-film-interaction-resolve'),
    prepareFloorFilmGasEmission() { return true; },
  });
  const dispatches = volumeSimulationStepOps.encodeSimulationStep.call(filmHost, {
    ...fuelControls, emissionEnabled: true,
  });
  assert.equal(dispatches, 2 + 6 + 1 + 1, 'film and capsules share one volume resolve');
  assert.deepEqual(filmHost.simulationBatches.emission.map((pass) => pass.name),
    [withCapsules ? 'floor-film-interaction-resolve' : 'floor-film-resolve']);
  assert.equal(filmHost.lastResolveDispatched, true);
  assert.equal(filmHost.uFloorFilmLift.value, 1,
    'hot film enables the bounded lower-domain lift before the shared submit');
}

// The same live host must drop a previous hot-film value when its derived
// source stops. Exercise the encoder, including what compute() actually sees.
let hotFilm = true;
const liftAtSubmit = [];
const liftHost = makeHost({ emitters: new Map(), interactiveMaterialsEnabled: true,
  floorFilmResolvePass: makePass('floor-film-resolve'),
  prepareFloorFilmGasEmission() { return hotFilm; },
  renderer: { compute(nodes) { liftAtSubmit.push({ lift: liftHost.uFloorFilmLift.value, count: nodes.length }); } },
});
for (const nextHot of [true, false, true, false]) {
  hotFilm = nextHot;
  volumeSimulationStepOps.encodeSimulationStep.call(liftHost, { ...fuelControls, emissionEnabled: true });
}
assert.deepEqual(liftAtSubmit.map(sample => sample.lift), [1, 0, 1, 0],
  'cold, stopped or spent film must not leave the lower-domain lift enabled');
assert.deepEqual(liftAtSubmit.map(sample => sample.count), [9, 9, 9, 9],
  'the lift adds no dispatch, including the idle commit path');

for (const hot of [false, true]) {
  const finiteHost = makeHost({ floorFilmResolvePass: makePass('floor-film-resolve'),
    prepareFloorFilmGasEmission() { return hot; } });
  finiteHost.emitter.settings.floorFilmSource = { method: 'finite-floor-film-source-v1' };
  volumeSimulationStepOps.encodeSimulationStep.call(finiteHost, { ...fuelControls, emissionEnabled: true });
  assert.equal(finiteHost.lastActiveEmitterSlots, 0, 'finite film cannot activate the historical whole-source seed');
  assert.equal(finiteHost.lastEmittedSampleWork, 0, 'finite film cannot dispatch historical surface atomics');
  assert.deepEqual(finiteHost.simulationBatches.emission.map((pass) => pass.name), hot ? ['floor-film-resolve'] : ['commit-dye'],
    'only the hot mask emits; the cold/spent source still publishes advected gas without injection');
}

const { createWoodVfxState, stepWoodVfx } = await vite.ssrLoadModule('/src/interactions/woodVfxSource.ts');
const { createSurfaceMaterialAuthorState } = await vite.ssrLoadModule('/src/interactions/materialPresets.ts');
const woodSource = { method: 'finite-wood-vfx-source-v1', burnSeconds: 14, staggerSeconds: 1.6, coolingSeconds: 4 };
const woodHost = makeHost({ interactiveMaterialsEnabled: true, controlsSnapshot: { emissionEnabled: true } });
Object.assign(woodHost.emitter, { lifecycle: 'burning', allocatedSampleCount: 128,
  woodVfxState: createWoodVfxState(woodSource, ['log1', 'log2', 'log3', 'log4'], createSurfaceMaterialAuthorState('wood-v1')) });
woodHost.emitter.settings.woodVfxSource = woodSource;
volumeSimulationStepOps.encodeSimulationStep.call(woodHost, { ...fuelControls, emissionEnabled: true });
assert.deepEqual(woodHost.simulationBatches.emission.map(pass => pass.name), ['emit', 'resolve']);
assert.equal(woodHost.lastEmittedSampleWork, 128);
assert.ok(woodHost.emitter.woodVfxState.gains[0] > 0);
assert.equal(woodHost.emitter.woodVfxState.gains[1], 0, 'The simulated clock stages the next log');
for (let step = 0; step < 120 * 40; step++) stepWoodVfx(woodHost.emitter.woodVfxState, woodSource, true, 1 / 120);
volumeSimulationStepOps.encodeSimulationStep.call(woodHost, { ...fuelControls, emissionEnabled: true });
assert.deepEqual(woodHost.simulationBatches.emission.map(pass => pass.name), ['commit-dye']);
assert.equal(woodHost.lastResolveDispatched, false);
assert.equal(woodHost.lastActiveEmitterSlots, 0, 'An exhausted wood cannot keep the shared resolve alive');
woodHost.emitter.woodVfxState = createWoodVfxState(woodSource, ['log1'], createSurfaceMaterialAuthorState('wood-v1'));
woodHost.interactiveMaterialsEnabled = false;
volumeSimulationStepOps.encodeSimulationStep.call(woodHost, { ...fuelControls, emissionEnabled: true });
assert.deepEqual(woodHost.simulationBatches.emission.map(pass => pass.name), ['commit-dye'], 'Rollback also disables a prepared wood source');

// Exercise the real scheduler across several source-free steps with a mock
// double buffer. Repeated reading of A without commit would freeze this sequence.
const idle = makeHost({ emitters: new Map(), downsampleCoarseDensityPass: null });
let readable = 1, advected = 0;
idle.advectDyePass.run = () => { advected = readable * .8; };
idle.commitAdvectedDyePass.run = () => { readable = advected; };
idle.renderer.compute = nodes => nodes.forEach(node => node.run?.());
for (let step=0;step<4;step++) {
  volumeSimulationStepOps.encodeSimulationStep.call(idle, fuelControls);
  assert.equal(idle.lastResolveDispatched, false, 'a transfer is not an emission resolve');
  assert.equal(idle.lastEmittedSampleWork, 0);
}
assert.ok(Math.abs(readable - .8 ** 4) < 1e-12, 'the next step reads the newly advected field');
assert.match(engineSource, /textureStore\(this\.dyeResolvedWriteNode, coord,\s*this\.dyeAdvectedNode\.sample\(uvw\)\.level\(0\)\)/,
  'the runtime commit reads B and writes A without source or reaction');

// Experimental flame: projected velocity transport, source resolve, outputs, then aging.
const flameHost = makeHost({
  flameOptions: {enabled:true, smokePerSecond:0, heatStrengthPerSecond:0},
  advectFlamePass:makePass('advect-flame'), finalizeFlamePass:makePass('finalize-flame'),
  flameOutputsPass:makePass('flame-outputs'), clearFlamePass:makePass('clear-flame'),
  flameShredPass:makePass('shred-flame'), flameShredCommitPass:makePass('shred-commit'),
  flameExpansionPass:makePass('flame-expansion'), flameExpansionCommitPass:makePass('flame-expansion-commit'),
  clearFlameBoundsPass:makePass('box-clear'), reduceFlameBoundsPass:makePass('box-reduce'), finalizeFlameBoundsPass:makePass('box-finalize'),
});
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.deepEqual(flameHost.simulationBatches.projection.map(p=>p.name), ['project','advect-dye','advect-flame']);
assert.equal(flameHost.simulationBatches.emission.at(-1).name, 'finalize-flame');
assert.ok(!flameHost.simulationBatches.emission.includes(flameHost.flameOutputsPass), 'Zero gains never touch dye');
flameHost.flameOptions.smokePerSecond=1;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.deepEqual(flameHost.simulationBatches.emission.slice(-3).map(p=>p.name), ['flame-outputs','commit-dye','finalize-flame']);
const legacyOutputDispatches = volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
flameHost.flameOutputsFinalizePass=makePass('flame-outputs-finalize');
flameHost.flamePostEmissionFusionEnabled=true;
const fusedOutputDispatches=volumeSimulationStepOps.encodeSimulationStep.call(flameHost,fuelControls);
assert.equal(fusedOutputDispatches,legacyOutputDispatches-1);
assert.deepEqual(flameHost.simulationBatches.emission.slice(-2).map(p=>p.name),['flame-outputs-finalize','commit-dye']);
assert.ok(!flameHost.simulationBatches.emission.includes(flameHost.finalizeFlamePass));
const fusionPass=flameHost.flameOutputsFinalizePass;
flameHost.flameOutputsFinalizePass=undefined;
assert.equal(volumeSimulationStepOps.encodeSimulationStep.call(flameHost,fuelControls),legacyOutputDispatches,'Missing fused node falls back');
flameHost.flameOutputsFinalizePass=fusionPass;
flameHost.flameOptions.smokePerSecond=0;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost,fuelControls);
assert.equal(flameHost.simulationBatches.emission.at(-1).name,'finalize-flame','Lifetime-only keeps its standalone finalize');
assert.ok(!flameHost.simulationBatches.emission.includes(fusionPass));
flameHost.flameOptions.smokePerSecond=1;
flameHost.flamePostEmissionFusionEnabled=false;
flameHost.timelineClearDispatchPending=true;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.equal(flameHost.simulationBatches.maintenance.at(-1).name,'clear-flame');
flameHost.flameOptions.shreddingPerSecond=20;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.deepEqual(flameHost.simulationBatches.advection.slice(0,3).map(p=>p.name),['advect-vel','shred-flame','shred-commit']);
flameHost.flameOptions.expansionPerSecond=1;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.deepEqual(flameHost.simulationBatches.advection.slice(-4).map(p=>p.name),['div-raw','div-fin','flame-expansion','flame-expansion-commit']);
assert.deepEqual(flameHost.simulationBatches.pressure.map(p=>p.name),['jacobi-ab','jacobi-ba']);
flameHost.flameOptions.activeBox=true;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost,fuelControls);
assert.deepEqual(flameHost.simulationBatches.projection.slice(-4).map(p=>p.name),['box-clear','box-reduce','box-finalize','advect-flame']);
const separateBoundsDispatches = volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
flameHost.flameBoundsFusionEnabled = true;
flameHost.advectDyeFlameBoundsPass = makePass('advect-dye-bounds');
const fusedBoundsDispatches = volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.equal(fusedBoundsDispatches, separateBoundsDispatches - 1, 'R4a replaces dye+reduction with one fused dispatch');
assert.deepEqual(flameHost.simulationBatches.projection.map(p => p.name),
  ['project','box-clear','advect-dye-bounds','box-finalize','advect-flame']);
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, {...fuelControls,advectionScheme:'maccormack'});
assert.deepEqual(flameHost.simulationBatches.projection.map(p => p.name),
  ['project','box-clear','advect-dye-bounds','mac-correct','mac-commit','box-finalize','advect-flame']);
const boundsNode = flameHost.advectDyeFlameBoundsPass;
flameHost.advectDyeFlameBoundsPass = undefined;
assert.equal(volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls), separateBoundsDispatches, 'Missing R4a node falls back to the separate reduction');
flameHost.advectDyeFlameBoundsPass = boundsNode;
flameHost.flameOptions.activeBox = false;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.deepEqual(flameHost.simulationBatches.projection.map(p => p.name), ['project','advect-dye','advect-flame']);
flameHost.flameOptions.activeBox = true;
flameHost.flameOptions.enabled=false;
volumeSimulationStepOps.encodeSimulationStep.call(flameHost, fuelControls);
assert.ok(!flameHost.simulationBatches.projection.includes(flameHost.advectFlamePass));
assert.ok(!flameHost.simulationBatches.emission.includes(flameHost.finalizeFlamePass));

// Runtime experiment API has no serialized control and cannot recreate the pipeline.
const { createFlameUniforms, setTransientFlameOptions, FLAME_RUNTIME_DEFAULTS } = await vite.ssrLoadModule('/src/volume/engine/volumeFlameOps.ts');
const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
const uniforms={};createFlameUniforms(uniforms);
assert.ok(Object.isFrozen(FLAME_RUNTIME_DEFAULTS));
assert.equal(uniforms.flameOptions.enabled,false);assert.equal(uniforms.flameOptions.activeBox,false);
assert.equal(uniforms.flamePostEmissionFusionEnabled,false);
const fusionHost={assertAlive(){},flamePostEmissionFusionEnabled:false};
assert.equal(VolumeFireEngine.prototype.setFlamePostEmissionFusion.call(fusionHost,true),true);
assert.equal(VolumeFireEngine.prototype.setFlamePostEmissionFusion.call(fusionHost),false);
assert.equal(VolumeFireEngine.prototype.setFlamePostEmissionFusion.call(fusionHost,1),false);
const cleaned=setTransientFlameOptions(uniforms,{enabled:true,smokePerSecond:NaN,heatTarget:99,expansionPerSecond:-2,lifespanSeconds:0});
assert.equal(cleaned.smokePerSecond,0);assert.equal(cleaned.heatTarget,12);assert.equal(cleaned.expansionPerSecond,0);assert.equal(cleaned.lifespanSeconds,0);
let rebuilds=0;const pipeline={},viewHost={...uniforms,renderPipeline:pipeline,assertAlive(){},rebuildPostProcessing(force){assert.equal(force,true);rebuilds++;}};
VolumeFireEngine.prototype.setFlameDebugView.call(viewHost,'flame');
VolumeFireEngine.prototype.setFlameDebugView.call(viewHost,'vorticity');
VolumeFireEngine.prototype.setFlameDebugView.call(viewHost,null);
assert.equal(viewHost.renderPipeline,pipeline);assert.equal(rebuilds,3);
assert.throws(()=>VolumeFireEngine.prototype.setFlameDebugView.call(viewHost,'unknown'));
VolumeFireEngine.prototype.setFlameDiagnosticRanges.call(viewHost,{flame:-1,vorticity:NaN});
assert.equal(viewHost.uFlameViewRange.value,.0001);assert.equal(viewHost.uVorticityViewRange.value,20);

// Authoring selects a separate variant only on active fixed-step intervals.
const flowHost=makeHost({simulationTime:1/120,advectVelocityForcePass:makePass('advect-forces'),
  authoredFlowForces:[{enabled:true,kind:'impulse',start:0,strength:5}],
  authoredFlowForceSlots:[{gain:{value:0}}],uFlowForceActiveCount:{value:0}});
const flowCount=volumeSimulationStepOps.encodeSimulationStep.call(flowHost,fuelControls);
assert.equal(flowHost.simulationBatches.advection[0].name,'advect-forces');
flowHost.simulationTime=2/120;
assert.equal(volumeSimulationStepOps.encodeSimulationStep.call(flowHost,fuelControls),flowCount);
assert.equal(flowHost.simulationBatches.advection[0].name,'advect-vel','after the impulse, the classic node is selected');
flowHost.simulationTime=1/120;flowHost.advectVelocityForcePass=undefined;
volumeSimulationStepOps.encodeSimulationStep.call(flowHost,fuelControls);
assert.equal(flowHost.simulationBatches.advection[0].name,'advect-vel','absent optional node preserves the rollback');

// Directional inflow shares the existing advection/resolve submit; its
// allocated surface points are reserved but never sampled by the directional path.
for (const forces of [false, true]) {
  const host = makeHost({ uDirectionalSourceActiveCount: {value: 1},
    advectVelocityDirectionalPass: makePass('advect-direction'), advectVelocityForceDirectionalPass: makePass('advect-force-direction'),
    resolveDirectionalEmissionPass: makePass('resolve-direction'),
    simulationTime: 1 / 120,
    authoredFlowForces: forces ? [{enabled:true,kind:'impulse',start:0,strength:5}] : [],
    authoredFlowForceSlots: [{gain:{value:0}}], uFlowForceActiveCount: {value:0},
  });
  host.emitter.settings.directionalSource = {method:'directional-emitter-source-v1'};
  volumeSimulationStepOps.encodeSimulationStep.call(host, {...fuelControls, emissionEnabled:true});
  assert.equal(host.simulationBatches.advection[0].name, forces ? 'advect-force-direction' : 'advect-direction');
  assert.deepEqual(host.simulationBatches.emission.map(p=>p.name), ['resolve-direction']);
  assert.equal(host.lastEmittedSampleWork, 0);
  assert.equal(host.computes.length, 1);
  host.uDirectionalSourceActiveCount.value=0; host.authoredFlowForces=[];
  volumeSimulationStepOps.encodeSimulationStep.call(host, fuelControls);
  assert.equal(host.simulationBatches.advection[0].name,'advect-vel');
  assert.deepEqual(host.simulationBatches.emission.map(p=>p.name),['commit-dye']);
}
for (const film of [false, true]) for (const capsules of [false, true]) {
  let factories=0;
  const host=makeHost({ uDirectionalSourceActiveCount:{value:1}, advectVelocityDirectionalPass:makePass('advect-direction'),
    resolveDirectionalEmissionPass:makePass('resolve-direction'),
    interactiveMaterialsEnabled:true, interactionCapsuleCount:capsules?1:0,
    floorFilmEmissionTexture:{}, floorFilmResolvePass:makePass('film'), floorFilmInteractionResolvePass:makePass('film-capsules'),
    prepareFloorFilmGasEmission(){return film;},
    createInteractionResolvePass(_storage,_count,directional){assert.equal(directional,true);factories++;return makePass('resolve-direction-capsules');},
    createFloorFilmResolvePass(_texture,storage,_count,directional){assert.equal(directional,true);factories++;return makePass(storage?'resolve-direction-film-capsules':'resolve-direction-film');},
    interactionCapsuleStorage:{}, uInteractionCapsuleCount:{value:capsules?1:0},
  });
  host.emitter.settings.directionalSource={method:'directional-emitter-source-v1'};
  for(let i=0;i<2;i++){
    volumeSimulationStepOps.encodeSimulationStep.call(host,{...fuelControls,emissionEnabled:true});
    assert.equal(host.simulationBatches.emission.length,1,'all inflows share one resolve');
  }
  assert.equal(factories,film||capsules?1:0,'a mixed variant is cached');
}
const missingSource=makeHost({uDirectionalSourceActiveCount:{value:1}});
assert.throws(()=>volumeSimulationStepOps.encodeSimulationStep.call(missingSource,fuelControls),/Advection de source directionnelle indisponible/);

console.log(
  '[volume-simulation-step:behavior] groupes, submit unique et remplacement resolve VFX borné vérifiés.',
);
} finally {
  await vite.close();
}

// Freeze the received R4a campaign and reject forged parity/timing claims.
await import('./test-flame-bounds-fusion-report.mjs');

await import('./test-authored-flow-forces.mjs');

await import('./test-directional-source.mjs');
