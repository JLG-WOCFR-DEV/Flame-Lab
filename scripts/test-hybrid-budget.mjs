/**
 * Hybrid CPU/GPU budget controller behavior tests.
 */
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  updateHybridBudget,
  quantizeHybridRenderScale,
  shouldApplyHybridRenderScale,
  clampSimulationQuality,
  simulationQualityPressure,
  simulationQualitySubsteps,
  selectHybridGpuTimingSignal,
  HYBRID_BUDGET_METHOD,
  HYBRID_GPU_TIMING_MIN_SAMPLES,
  HYBRID_RENDER_SCALE_STEP,
  HYBRID_RENDER_SCALE_MIN_APPLY_INTERVAL_MS,
} = await import(
  pathToFileURL(join(root, 'src/volume/hybridBudget.ts')).href
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const base = {
  raySteps: 32,
  pressureIterations: 6,
  renderScale: 0.8,
  maxSubstepsCap: 4,
};

const coldGpuSignal = selectHybridGpuTimingSignal({
  status: 'active',
  sampleCount: HYBRID_GPU_TIMING_MIN_SAMPLES - 1,
  computeP95Ms: 40,
  renderP95Ms: 80,
});
assert(coldGpuSignal.status === 'warming', 'cold GPU timing window ignored');
assert(coldGpuSignal.computeMs === 0 && coldGpuSignal.renderMs === 0, 'cold GPU spike ignored');

const stableGpuSignal = selectHybridGpuTimingSignal({
  status: 'active',
  sampleCount: HYBRID_GPU_TIMING_MIN_SAMPLES,
  computeP95Ms: 12,
  renderP95Ms: 21,
  computeLatestMs: 3,
  renderLatestMs: 4,
});
assert(stableGpuSignal.status === 'active', 'stable GPU timing window accepted');
assert(stableGpuSignal.computeMs === 12, 'compute p95 drives hybrid signal');
assert(stableGpuSignal.renderMs === 21, 'render p95 drives hybrid signal');

let state = updateHybridBudget(null, {
  ...base,
  gpuTimingStatus: 'active',
  gpuRenderMs: 22,
  gpuComputeMs: 6,
  frameCpuMs: 8,
});
assert(state.method === HYBRID_BUDGET_METHOD, 'method');
assert(state.mode === 'gpu-render', `mode ${state.mode}`);
assert(state.effectiveRaySteps < base.raySteps, 'ray throttled');
assert(state.adaptiveRayActive, 'ray adaptive flag');

state = updateHybridBudget(state, {
  ...base,
  allowSimulationAdaptation: true,
  gpuTimingStatus: 'active',
  gpuRenderMs: 5,
  gpuComputeMs: 18,
  frameCpuMs: 9,
  pressureIterations: 8,
});
// After a few steps pressure should trend down under gpu-compute
for (let i = 0; i < 6; i += 1) {
  state = updateHybridBudget(state, {
    ...base,
    allowSimulationAdaptation: true,
    pressureIterations: 8,
    gpuTimingStatus: 'active',
    gpuRenderMs: 5,
    gpuComputeMs: 18,
    frameCpuMs: 9,
  });
}
assert(state.mode === 'gpu-compute', `compute mode ${state.mode}`);
assert(state.effectivePressureIterations < 8, 'pressure throttled');
assert(state.effectivePressureIterations % 2 === 0, 'pressure even');

state = updateHybridBudget(null, {
  ...base,
  allowSimulationAdaptation: true,
  overloadFrames: 20,
  droppedSimulationSeconds: 0.5,
  gpuTimingStatus: 'active',
  gpuRenderMs: 25,
  gpuComputeMs: 20,
});
assert(state.mode === 'overload', 'overload');
// Eased drop: after a few overload samples, substep cap approaches 1.
for (let i = 0; i < 8; i += 1) {
  state = updateHybridBudget(state, {
    ...base,
    allowSimulationAdaptation: true,
    overloadFrames: 21 + i,
    droppedSimulationSeconds: 0.51 + i * 0.01,
    gpuTimingStatus: 'active',
    gpuRenderMs: 25,
    gpuComputeMs: 20,
  });
}
assert(state.maxSubsteps <= 2, `substeps cut got ${state.maxSubsteps}`);

// Recovery: after balanced samples, quality returns toward request.
let recover = state;
for (let i = 0; i < 80; i += 1) {
  recover = updateHybridBudget(recover, {
    ...base,
    allowSimulationAdaptation: true,
    gpuTimingStatus: 'active',
    gpuRenderMs: 4,
    gpuComputeMs: 4,
    frameCpuMs: 6,
    overloadFrames: 28,
    droppedSimulationSeconds: 0.58,
  });
}
assert(recover.mode === 'balanced', `recovered mode ${recover.mode}`);
assert(
  recover.effectiveRaySteps >= base.raySteps - 4,
  `ray recovered got ${recover.effectiveRaySteps}`,
);
assert(
  recover.qualityRetention > 0.75,
  `retention ${recover.qualityRetention}`,
);

const fixed = updateHybridBudget(state, {
  ...base,
  policy: 'fixed',
  allowSimulationAdaptation: true,
  overloadFrames: 100,
  droppedSimulationSeconds: 2,
  gpuTimingStatus: 'active',
  gpuRenderMs: 30,
  gpuComputeMs: 30,
});
assert(fixed.policy === 'fixed', 'fixed policy retained');
assert(fixed.mode === 'balanced', 'fixed controller disabled');
assert(fixed.effectiveRaySteps === base.raySteps, 'fixed ray exact');
assert(fixed.effectivePressureIterations === base.pressureIterations, 'fixed pressure exact');
assert(fixed.effectiveRenderScale === base.renderScale, 'fixed scale exact');
assert(fixed.maxSubsteps === base.maxSubstepsCap, 'fixed substeps exact');
assert(fixed.qualityRetention === 1, 'fixed quality exact');

const fixedRay256 = updateHybridBudget(null, {
  ...base,
  policy: 'fixed',
  raySteps: 256,
});
assert(fixedRay256.effectiveRaySteps === 256, 'fixed ray 256 exact');

const adaptiveRay256 = updateHybridBudget(null, {
  ...base,
  raySteps: 256,
  gpuTimingStatus: 'active',
  gpuRenderMs: 24,
  gpuComputeMs: 5,
});
assert(
  adaptiveRay256.effectiveRaySteps >= 8 && adaptiveRay256.effectiveRaySteps <= 256,
  `adaptive ray 256 bounded got ${adaptiveRay256.effectiveRaySteps}`,
);

let renderOnly = updateHybridBudget(null, {
  ...base,
  gpuTimingStatus: 'active',
  gpuRenderMs: 5,
  gpuComputeMs: 20,
});
for (let index = 0; index < 12; index += 1) {
  renderOnly = updateHybridBudget(renderOnly, {
    ...base,
    gpuTimingStatus: 'active',
    gpuRenderMs: 5,
    gpuComputeMs: 20,
  });
}
assert(renderOnly.mode === 'gpu-compute', 'compute bottleneck still reported');
assert(renderOnly.effectivePressureIterations === base.pressureIterations, 'physics opt-in');
assert(renderOnly.maxSubsteps === base.maxSubstepsCap, 'substeps opt-in');

const pressure32 = updateHybridBudget(null, {
  ...base,
  policy: 'fixed',
  pressureIterations: 32,
});
assert(pressure32.effectivePressureIterations === 32, 'pressure ceiling 32');

assert(
  quantizeHybridRenderScale(0.52, 0.52) === 0.52,
  'authored scale preserved at full quality',
);
assert(
  quantizeHybridRenderScale(0.39, 0.52) === 0.375,
  'adaptive scale quantized to 1/16 grid',
);
assert(HYBRID_RENDER_SCALE_STEP === 0.0625, 'render scale step');

assert(clampSimulationQuality(2) === 1, 'sim quality clamp high');
assert(clampSimulationQuality(0) === 0.25, 'sim quality clamp low');
assert(simulationQualityPressure(8, 1) === 8, 'full fidelity pressure');
assert(simulationQualityPressure(8, 0.5) === 6, `half fidelity pressure ${simulationQualityPressure(8, 0.5)}`);
assert(simulationQualityPressure(8, 0.25) === 4, 'low fidelity pressure');
assert(simulationQualitySubsteps(4, 1) === 4, 'full fidelity substeps');
assert(simulationQualitySubsteps(4, 0.5) === 3, `half fidelity substeps ${simulationQualitySubsteps(4, 0.5)}`);
assert(simulationQualitySubsteps(4, 0.25) === 2, 'low fidelity substeps');

// Manual simulation fidelity always caps the fluid budget (even under fixed policy).
const manualApprox = updateHybridBudget(null, {
  ...base,
  policy: 'fixed',
  simulationQuality: 0.5,
  pressureIterations: 8,
  maxSubstepsCap: 4,
});
assert(manualApprox.effectivePressureIterations === 6, `manual approx pressure ${manualApprox.effectivePressureIterations}`);
assert(manualApprox.maxSubsteps === 3, `manual approx substeps ${manualApprox.maxSubsteps}`);
assert(manualApprox.effectiveRaySteps === base.raySteps, 'manual approx keeps authored ray under fixed');

// Lower sim fidelity softens render throttle under gpu-render load.
const fullSimRender = updateHybridBudget(null, {
  ...base,
  simulationQuality: 1,
  gpuTimingStatus: 'active',
  gpuRenderMs: 24,
  gpuComputeMs: 6,
});
const lightSimRender = updateHybridBudget(null, {
  ...base,
  simulationQuality: 0.4,
  gpuTimingStatus: 'active',
  gpuRenderMs: 24,
  gpuComputeMs: 6,
});
assert(lightSimRender.mode === 'gpu-render', 'light sim still classifies render');
assert(
  lightSimRender.effectiveRaySteps >= fullSimRender.effectiveRaySteps,
  `render protect ${lightSimRender.effectiveRaySteps} vs ${fullSimRender.effectiveRaySteps}`,
);

const appliedScales = new Set();
let scaleState = updateHybridBudget(null, {
  ...base,
  gpuTimingStatus: 'active',
  gpuRenderMs: 24,
  gpuComputeMs: 5,
});
for (let index = 0; index < 24; index += 1) {
  scaleState = updateHybridBudget(scaleState, {
    ...base,
    gpuTimingStatus: 'active',
    gpuRenderMs: 24,
    gpuComputeMs: 5,
  });
  appliedScales.add(quantizeHybridRenderScale(scaleState.effectiveRenderScale, base.renderScale));
}
assert(appliedScales.size <= 3, `bounded render target scales got ${appliedScales.size}`);

// Render-scale apply hysteresis: adjacent 1/16-step oscillation must not
// resize the render target on every frame.
assert(
  HYBRID_RENDER_SCALE_MIN_APPLY_INTERVAL_MS >= 250,
  'apply interval is a real debounce',
);
assert(
  shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: null,
    forced: false,
    requestedScaleChanged: false,
    nowMs: 0,
    lastAppliedAtMs: -Infinity,
  }),
  'first apply always allowed',
);
assert(
  shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: 0.5625,
    forced: true,
    requestedScaleChanged: false,
    nowMs: 10,
    lastAppliedAtMs: 5,
  }),
  'forced rebuild always applies',
);
assert(
  !shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: 0.5,
    forced: false,
    requestedScaleChanged: false,
    nowMs: 10_000,
    lastAppliedAtMs: 0,
  }),
  'identical scale never reapplies',
);
assert(
  !shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: 0.5625,
    forced: false,
    requestedScaleChanged: false,
    nowMs: 100,
    lastAppliedAtMs: 0,
    minIntervalMs: 500,
  }),
  'oscillation within debounce window is held back',
);
assert(
  shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: 0.5625,
    forced: false,
    requestedScaleChanged: false,
    nowMs: 600,
    lastAppliedAtMs: 0,
    minIntervalMs: 500,
  }),
  'change applies once debounce elapsed',
);
assert(
  shouldApplyHybridRenderScale({
    nextScale: 0.5,
    appliedScale: 0.5625,
    forced: false,
    requestedScaleChanged: true,
    nowMs: 100,
    lastAppliedAtMs: 0,
    minIntervalMs: 500,
  }),
  'explicit user scale change bypasses debounce',
);

console.log('[hybrid-budget:behavior] stable GPU p95 signal, policies, ray 256, recent-load recovery, pressure 32, scale quantization and apply hysteresis verified.');
