/**
 * Planar2D simulation-clock contract checks (CPU/static only).
 *
 * The CFL-limited delta lives on the GPU. Until a shader-side accumulator can
 * be compiled and validated, the CPU clock must be labelled as requested time
 * and must never pretend that it is the exact integrated CFL time.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const viewport = read('src/components/FlameViewport.tsx');
const solver = read('src/simulation/FlameMacSolver.ts');
const types = read('src/types.ts');
const panel = read('src/components/PlanarControlPanel.tsx');
const commonShader = read('shaders/common.slang');

const requestedDt = 1 / 60;
const maximumVelocity = 180;
const targetCfl = 0.2;
const integratedDt = requestedDt * Math.min(
  1,
  targetCfl / Math.max(maximumVelocity * requestedDt, 1e-6),
);
assert(
  integratedDt < requestedDt,
  'fixture: le clamp CFL doit distinguer temps demandé et temps intégré',
);

for (const token of [
  'let requestedSimulationSeconds = 0',
  'requestedSimulationSeconds += FIXED_TIME_STEP',
  'requestedSimulationSeconds = 0',
  'requestedSimulationSeconds,',
  'integratedSimulationSeconds: null',
  "simulationTimeMethod: 'cpu-requested-fixed-step-v1'",
]) {
  assert(viewport.includes(token), `FlameViewport: contrat manquant: ${token}`);
}
assert(
  !viewport.includes('simulatedSeconds += FIXED_TIME_STEP'),
  'l’alias legacy ne doit plus masquer l’accumulateur demandé',
);
assert(
  viewport.indexOf('if (currentControls.paused)')
    < viewport.indexOf('requestedSimulationSeconds += FIXED_TIME_STEP'),
  'pause: aucun avancement demandé avant la branche pause',
);

for (const token of [
  'requestedSimulationSeconds?: number;',
  'integratedSimulationSeconds?: number | null;',
  "simulationTimeMethod?: 'cpu-requested-fixed-step-v1';",
  'Legacy Planar2D compatibility alias for requested fixed-step time',
]) {
  assert(types.includes(token), `types.ts: contrat manquant: ${token}`);
}

assert(panel.includes('<dt>Temps demandé</dt>'), 'UI: libellé temps demandé absent');
assert(panel.includes('<dt>Temps intégré CFL</dt>'), 'UI: statut CFL intégré absent');
assert(panel.includes('Non mesuré'), 'UI: limite de mesure CFL non annoncée');
assert(commonShader.includes('float effectiveDt('), 'shader: clamp CFL effectif absent');

for (const [label, source] of [
  ['FlameViewport', viewport],
  ['FlameMacSolver', solver],
]) {
  for (const forbidden of ['mapAsync(', 'copyTextureToBuffer(', 'copyBufferToBuffer(']) {
    assert(!source.includes(forbidden), `${label}: readback automatique interdit: ${forbidden}`);
  }
}

console.log(
  '[planar-clock:behavior] temps demandé explicite, intégration CFL non mesurée, pause/reset et absence de readback automatique confirmés.',
);
