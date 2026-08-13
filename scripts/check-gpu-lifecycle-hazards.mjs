#!/usr/bin/env node
/**
 * Static GPU lifecycle hazard guard.
 *
 * Catches classes of bugs like the Planar2D mid-zoom densify crash:
 * dual-live allocation peaks, dispose-without-drain, missing fallbacks,
 * and unbounded densify resolutions.
 *
 * No browser required — pure source contracts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const failures = [];

const requireIn = (label, source, pattern) => {
  if (!pattern.test(source)) failures.push(label);
};
const forbidIn = (label, source, pattern) => {
  if (pattern.test(source)) failures.push(label);
};

const planarViewport = read('src/components/FlameViewport.tsx');
const planarBlit = read('src/simulation/planarDisplayBlit.ts');
const planarRoi = read('src/simulation/planarViewRoi.ts');
const planarLifecycle = read('src/simulation/planarFocusLifecycle.ts');
const volumeViewport = read('src/components/VolumeFireViewport.tsx');
const macSolver = read('src/simulation/FlameMacSolver.ts');
const backendLifecycle = read('scripts/check-backend-lifecycle.mjs');

// --- Planar densify protocol (the bug class that killed 2D on zoom) ---
requireIn(
  'Planar densify: feature flag present (enabled after C4 proto + smoke)',
  planarBlit,
  /ENABLE_PLANAR_MAC_DENSIFY\s*=\s*true/,
);
requireIn(
  'Planar ROI: must not force ExternalTexture.needsUpdate (WebGPU re-init hazard)',
  read('src/simulation/planarViewRoi.ts'),
  /Do NOT set needsUpdate on ExternalTexture/,
);
requireIn(
  'Planar densify: schedule gated by feature flag',
  planarViewport,
  /if\s*\(\s*!isPlanarMacDensifyEnabled\(\)\s*\)\s*return/,
);
requireIn(
  'Planar densify: drain queue before dispose',
  planarViewport,
  /onSubmittedWorkDone\s*\(/,
);
requireIn(
  'Planar unmount: drain queue before device.destroy',
  planarViewport,
  /owned\.queue\.onSubmittedWorkDone\(\)[\s\S]{0,280}owned\.destroy\(\)/,
);
requireIn(
  'Planar densify: dispose previous solver before create',
  planarViewport,
  /previousSolver\.dispose\(\)[\s\S]{0,400}FlameMacSolver\.create/,
);
requireIn(
  'Planar densify: C4 display blit (no ExternalTexture rebind)',
  planarViewport,
  /copySolverOutputToDisplay/,
);
requireIn(
  'Planar densify: display target created once',
  planarViewport,
  /createPlanarDisplayTarget/,
);
requireIn(
  'Planar densify: ExternalTexture rebind hazard documented',
  planarViewport,
  /Texture already initialized/,
);
requireIn(
  'Planar densify: honest field reset documented',
  planarViewport,
  /PLANAR_DENSIFY_FIELD_POLICY|champs réinitialisés/,
);
const rebuildSlice = planarViewport.slice(
  planarViewport.indexOf('const rebuildSolverForPlacement'),
);
if (/new\s+THREE\.ExternalTexture/.test(rebuildSlice)) {
  failures.push('Planar densify: rebuild must not construct a new ExternalTexture');
}
if (/bindSolverTexture/.test(rebuildSlice)) {
  failures.push('Planar densify: rebuild must not rebind ExternalTexture');
}
requireIn(
  'Planar display blit: GPU copy, no readback',
  planarBlit,
  /copyTextureToTexture/,
);
if (/\.copyTextureToBuffer\s*\(|\.mapAsync\s*\(|getMappedRange\s*\(/.test(planarBlit)) {
  failures.push('Planar display blit: forbid CPU readback');
}
requireIn(
  'Planar display blit: default flag on',
  planarBlit,
  /ENABLE_PLANAR_MAC_DENSIFY\s*=\s*true/,
);
requireIn(
  'Planar display blit: proto query gate',
  planarBlit,
  /planarDensify/,
);
requireIn(
  'Planar densify: fallback recreate on create failure',
  planarViewport,
  /Densify MAC[\s\S]{0,80}refusé|reprise \$\{fallback\}/,
);
requireIn(
  'Planar densify: halt loop if no solver left',
  planarViewport,
  /setAnimationLoop\(null\)/,
);
requireIn(
  'Planar densify: focusRebuildBusy pauses stepping',
  planarViewport,
  /if\s*\(focusRebuildBusy\)\s*\{[\s\S]{0,80}return/,
);
requireIn(
  'Planar densify: pending resolution queue',
  planarViewport,
  /pendingFocusResolution/,
);
// Must not create denser solver while previous is still referenced for dual peak
// (anti-pattern we fixed: create then previousSolver.dispose).
forbidIn(
  'Planar densify: forbid create-before-dispose dual peak',
  planarViewport,
  /FlameMacSolver\.create\([\s\S]{0,500}?previousSolver\.dispose\(\)/,
);
// Resolution ceiling
requireIn(
  'ROI helper: focus max 1024',
  planarRoi,
  /PLANAR_FOCUS_RESOLUTION\s*=\s*1024/,
);
requireIn(
  'ROI helper: detail capped at 1024',
  planarRoi,
  /PLANAR_DETAIL_RESOLUTION\s*=\s*1024/,
);
forbidIn(
  'ROI helper: forbid 1536 densify return/assignment',
  planarRoi,
  /(?:return|=\s*)1536\b|PLANAR_\w+_RESOLUTION\s*=\s*1536/,
);
forbidIn(
  'ROI helper: forbid 1280 densify return/assignment',
  planarRoi,
  /(?:return|=\s*)1280\b|PLANAR_\w+_RESOLUTION\s*=\s*1280/,
);
requireIn(
  'Lifecycle helper: PLANAR_FOCUS_MAX_RESOLUTION = 1024',
  planarLifecycle,
  /PLANAR_FOCUS_MAX_RESOLUTION\s*=\s*1024/,
);

// --- Backend switch lifecycle still required ---
requireIn(
  'backend-lifecycle guard still present',
  backendLifecycle,
  /backend-lifecycle:check/,
);
requireIn(
  'Volume3D remount generation key',
  read('src/app-shell/AppViewportStage.tsx') + read('src/hooks/useVolumeSceneWorkspace.ts'),
  /runtimeGeneration|key=\{`volume-\$\{/,
);

// --- Volume viewport: dispose on cleanup, ignore disposed async ---
requireIn(
  'Volume3D: DisposableScope',
  volumeViewport,
  /new\s+DisposableScope\(\)/,
);
requireIn(
  'Volume3D: engine.dispose on cleanup path',
  volumeViewport,
  /engine\.dispose\(\)/,
);
requireIn(
  'Volume3D: disposed/scope guard',
  volumeViewport,
  /scope\.isDisposed|if\s*\(\s*!engine\s*\)/,
);

// --- MAC solver create cleans partial resources on failure ---
requireIn(
  'FlameMacSolver.create: try/catch dispose partial',
  macSolver,
  /catch\s*\(error\)\s*\{[\s\S]{0,200}cflController\?\.dispose\(\)/,
);
requireIn(
  'FlameMacSolver.create: pressure dispose on failure',
  macSolver,
  /pressureSolver\?\.dispose\(\)/,
);

// --- Obstacle updates must not clear hierarchy every slider tick ---
const planarSolver = read('src/simulation/FlameMacSolver.ts');
requireIn(
  'Obstacle update: SDF-only path documented',
  planarSolver,
  /encodeObstacleUpdateIfNeeded|Do NOT clear the pressure hierarchy|encodeClearAll/,
);
// encodeClearAll should not be called from encodeObstacleUpdateIfNeeded
const obstacleFn = /encodeObstacleUpdateIfNeeded\s*\([\s\S]*?\n  \}/.exec(planarSolver);
if (obstacleFn && /encodeClearAll/.test(obstacleFn[0])) {
  failures.push('encodeObstacleUpdateIfNeeded must not call encodeClearAll (slider thrash reset)');
}

// --- Domain / quality remount: generation key prevents stale GPU ---
const workspace = read('src/hooks/useVolumeSceneWorkspace.ts');
requireIn(
  'Quality/backend remount uses runtimeGeneration',
  workspace,
  /runtimeGeneration/,
);

// --- Volume diagnostics must drain queue before pressure readbacks (user-triggered) ---
const volumeDiagnostics = read('src/volume/engine/volumeDiagnosticOps.ts');
requireIn(
  'Pressure diagnostic: onSubmittedWorkDone before readback path',
  volumeDiagnostics,
  /onSubmittedWorkDone\s*\(/,
);
requireIn(
  'Pressure diagnostic: restore pressure in finally',
  volumeDiagnostics,
  /finally[\s\S]{0,400}pressureA|savedPressure/,
);

// --- Shared GPUDevice only from createGpuRuntime ---
const createRuntime = read('src/gpu/createGpuRuntime.ts');
requireIn(
  'createGpuRuntime is the only requestDevice owner',
  createRuntime,
  /requestDevice\s*\(/,
);
const nonRuntime = [
  planarViewport,
  volumeViewport,
  macSolver,
  read('src/volume/VolumeFireEngine.ts'),
].join('\n');
if ((nonRuntime.match(/requestDevice\s*\(/g) ?? []).length > 0) {
  failures.push('requestDevice must not appear outside createGpuRuntime (dual-device hazard)');
}

if (failures.length) {
  console.error('[gpu-lifecycle:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  '[gpu-lifecycle:check] densify dispose-first, cap 1024², fallback, backend remount et create-cleanup confirmés (statique, sans navigateur).',
);
