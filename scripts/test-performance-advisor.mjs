/**
 * Behavior checks for flame-lab-performance-advice-v1 (no browser).
 */
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Load TS source via experimental strip-types when available, else dynamic import path.
const modPath = join(root, 'src/diagnostics/performanceAdvisor.ts');
const { analyzePerformance, PERFORMANCE_ADVICE_METHOD } = await import(
  pathToFileURL(modPath).href
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const idle = analyzePerformance({});
assert(idle.method === PERFORMANCE_ADVICE_METHOD, 'method id');
assert(idle.bottleneck === 'idle', 'idle bottleneck');

const renderBound = analyzePerformance({
  fps: 28,
  frameCpuMs: 8,
  frameCpuP95Ms: 10,
  simulationCpuMs: 3,
  renderCpuMs: 4,
  gpuTimingStatus: 'active',
  gpuComputeMs: 4,
  gpuComputeP95Ms: 5,
  gpuRenderMs: 18,
  gpuRenderP95Ms: 20,
  raySteps: 36,
  renderScale: 0.8,
});
assert(renderBound.bottleneck === 'gpu-render', `expected gpu-render got ${renderBound.bottleneck}`);
assert(renderBound.levers.some((l) => l.id === 'ray-steps'), 'ray lever');

const computeBound = analyzePerformance({
  fps: 32,
  frameCpuMs: 9,
  frameCpuP95Ms: 11,
  simulationCpuMs: 4,
  renderCpuMs: 3,
  gpuTimingStatus: 'active',
  gpuComputeMs: 16,
  gpuComputeP95Ms: 18,
  gpuRenderMs: 6,
  gpuRenderP95Ms: 7,
  pressureIterations: 8,
});
assert(computeBound.bottleneck === 'gpu-compute', `expected gpu-compute got ${computeBound.bottleneck}`);

const overload = analyzePerformance({
  fps: 20,
  frameCpuMs: 30,
  frameCpuP95Ms: 40,
  overloadFrames: 40,
  droppedSimulationSeconds: 1,
});
assert(overload.bottleneck === 'sim-overload', 'sim-overload');

const emitHint = analyzePerformance({
  fps: 55,
  frameCpuMs: 10,
  frameCpuP95Ms: 12,
  emissionEnabled: true,
  activeEmitterCount: 1,
  resolveDispatched: true,
  emittedSampleWork: 0,
});
assert(
  emitHint.recommendations.some((line) => /seed volumétrique|slot/i.test(line)),
  'emission slot hint',
);

const displayPacing = analyzePerformance({
  fps: 28,
  frameCpuMs: 6,
  frameCpuP95Ms: 8,
  frameIntervalMs: 28,
  frameIntervalP95Ms: 33,
  simulationCpuMs: 2,
  renderCpuMs: 3,
  gpuTimingStatus: 'unavailable',
});
assert(
  displayPacing.bottleneck === 'display-pacing',
  `expected display-pacing got ${displayPacing.bottleneck}`,
);
assert(displayPacing.scores.frameIntervalP95Ms === 33, 'frameInterval score');

console.log('[performance-advisor:behavior] bottleneck classification and levers verified.');
