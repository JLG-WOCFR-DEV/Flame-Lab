import { readVolumePanelSourcesAsync } from './volume-panel-sources.mjs';
import { readAppShellSourcesAsync } from './app-shell-sources.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readVolumeEngineSourcesAsync } from './volume-engine-sources.mjs';

async function read(path) {
  return await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
}

function requireTokens(source, label, tokens) {
  for (const token of tokens) {
    assert.ok(source.includes(token), `${label} missing token: ${token}`);
  }
}

const trajectory = await read('src/volume/rigidMotionTrajectory.ts');
const campaign = await read('src/volume/rigidMotionValidationCampaign.ts');
const engine = await readVolumeEngineSourcesAsync(read);
const viewport = await read('src/components/VolumeFireViewport.tsx');
const appEntry = await read('src/App.tsx');
const appShell = await readAppShellSourcesAsync(read);
const diagnosticsController = await read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = await read('src/hooks/useFlameLabTestApi.ts');
const diagnosticsCampaignOptions = await read('src/hooks/volumeDiagnosticsCampaignOptions.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
assert.ok(appEntry.includes('useVolumeDiagnosticsController'), 'App must mount the diagnostics controller');
const panel = await readVolumePanelSourcesAsync(read);
const exportReport = await read('src/diagnostics/exportVolumeReport.ts');
const declarations = await read('src/vite-env.d.ts');
const documentation = await read('docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md');

requireTokens(trajectory, 'rigidMotionTrajectory.ts', [
  'smooth-out-and-back-rigid-trajectory-v1',
  'translation-slow',
  'rotation-fast',
  'createRigidMotionSamplePhases',
  'evaluateRigidMotionTrajectory',
  'displacementEnvelopeDerivative',
]);
requireTokens(campaign, 'rigidMotionValidationCampaign.ts', [
  'scripted-relative-wall-trajectory-campaign-v1',
  'calibrated-relative-wall-thresholds-macos-metal-v1',
  'RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS',
  'createRigidMotionCampaignSample',
  'createRigidMotionCampaignReport',
  'createRigidMotionCampaignRuntimeControls',
  'campaign-lite-safe-render-pressure-v2',
  'campaign-gate-wall-profile-v1',
  'quality-aware-safe-perf-headroom-macos-metal-v1',
  'resolveRigidMotionCampaignCheckThresholds',
  'estimateRigidMotionCampaignDispatchesPerSubstep',
  'runtimeProfile',
  'selectRigidMotionSpeedTrackingErrors',
  'createRigidMotionSpeedTrackingFloors',
  'speedTrackingAbsoluteSpeedFloor',
  'speedTrackingPeakSpeedFraction',
  'parseRigidMotionCampaignQuery',
  'createRigidMotionCampaignMatrixReport',
  'RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS',
  'conditional-go',
  'scriptedTrajectoryUsesSimulationTime: true',
  'perFrameReadback: false',
  'thresholdsAreCalibratedMacosMetal: true',
  'speedTrackingUsesPeakRelativeFloor: true',
]);
requireTokens(engine, 'VolumeFireEngine.ts', [
  'beginScriptedRigidMotion',
  'applyScriptedRigidMotionAtTime',
  'runRigidMotionTrajectoryCampaign',
  'measureRigidMotionBoundaryDiagnostics',
  'captureFrameBlob',
  'stopScriptedRigidMotion',
  'this.applyScriptedRigidMotionAtTime(this.simulationTime)',
]);
requireTokens(viewport, 'VolumeFireViewport.tsx', [
  'runRigidMotionCampaign',
  'preserveSceneFields',
  'createRigidMotionCampaignRuntimeControls',
  'rebuildCollisionField({ force: true })',
  'restoreSceneSessionSnapshot',
  'createRigidMotionCampaignReport',
]);
requireTokens(app, 'App.tsx', [
  'rigidMotionCampaignBusy',
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__',
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__',
  'flame-lab:rigid-motion-campaign-complete',
  'runRigidMotionCampaign',
  'runRigidMotionCampaignSmokeMatrix',
  'downloadEnvironmentSnapshot',
  'getEnvironmentSnapshot',
  'createEnvironmentSnapshot',
  'setQuality',
  'setFaceApertureMode',
  'prepareCollisionDiagnostics',
  'getCollisionCacheStatus',
  'rebuildCollisionForRigidReference',
  'dumpDebugSnapshot',
  'getRuntimeHealth',
  'insecureRemoteHost',
  'secureContext',
  'downloadDebugSnapshot',
  'createAgentDebugSnapshot',
  'parseRigidMotionCampaignQuery',
  'resolveRigidMotionCampaignOptions(',
  'createRigidMotionTrajectoryOptions,',
  'apiVersion: 10 as const',
]);
requireTokens(diagnosticsCampaignOptions, 'volumeDiagnosticsCampaignOptions.ts', [
  'requestedPreset',
  'createTrajectoryOptions(requestedPreset',
  'runtimeProfile: resolvedRuntimeProfile',
]);
// Guard against the regression where UI `combined` amplitudes polluted
// API campaigns that only set `{ preset: 'translation-slow' }`.
assert.ok(
  !app.includes("createRigidMotionTrajectoryOptions(rigidMotionCampaignPreset)"),
  'App must not seed campaign options from the UI preset alone',
);
requireTokens(panel, 'VolumeControlPanel.tsx', [
  'Campagne de mouvement rigide',
  'Lancer la trajectoire',
  'RIGID_MOTION_TRAJECTORY_LABELS',
  'rigidMotionCampaignReport',
  'Exporter JSON + PNG',
  'Profil runtime',
  'runtimeProfile',
  'outcome',
]);
requireTokens(exportReport, 'exportVolumeReport.ts', [
  'schemaVersion: 25',
  'rigidMotionCampaign',
  'rigidMotionCampaignPerFrameReadback: false',
  'rigidMotionCampaignUsesSimulationTimeTrajectory: true',
]);
requireTokens(declarations, 'vite-env.d.ts', [
  'apiVersion: 10',
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__',
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__',
  '__FLAME_LAB_AGENT_DEBUG__',
  'runRigidMotionCampaign',
  'runRigidMotionCampaignSmokeMatrix',
  'downloadEnvironmentSnapshot',
  'getEnvironmentSnapshot',
  'setQuality',
  'setFaceApertureMode',
  'prepareCollisionDiagnostics',
  'getCollisionCacheStatus',
  'rebuildCollisionForRigidReference',
  'dumpDebugSnapshot',
  'downloadLatestRigidMotionCampaign',
]);
const volumeDiagRunner = await read('scripts/run-volume-diagnostics-browser.mjs');
requireTokens(volumeDiagRunner, 'run-volume-diagnostics-browser.mjs', [
  'prepareCollisionDiagnostics',
  'runPressureConvergenceDiagnostic',
  'runSmallCellGpuRhsDiagnostic',
  'setFaceApertureMode',
  'macos-m4-volume-diagnostics-matrix-v2',
  'impulseOnlyOperatorConsistentRhs',
]);
requireTokens(viewport, 'VolumeFireViewport.tsx', [
  'getCollisionCacheStatus',
  'rebuildCollisionForRigidReference',
  'prepareStaticCollisionDiagnostics',
]);
const agentDebug = await read('src/diagnostics/agentDebugSnapshot.ts');
requireTokens(agentDebug, 'agentDebugSnapshot.ts', [
  'flame-lab-agent-debug-snapshot-v2',
  'createAgentDebugSnapshot',
  'buildAgentDebugHints',
  'readyForCampaign',
  'adapterVendor',
  'lastDiagnostics',
  'recentRuntimeEvents',
  'fluid-resampled',
]);
const envSnapshot = await read('src/diagnostics/environmentSnapshot.ts');
requireTokens(envSnapshot, 'environmentSnapshot.ts', [
  'flame-lab-environment-snapshot-v1',
  'createEnvironmentSnapshot',
  'qualityProfile',
  'adapter',
]);
const browserRunner = await read('scripts/run-rigid-motion-campaign-browser.mjs');
requireTokens(browserRunner, 'run-rigid-motion-campaign-browser.mjs', [
  'agent-debug.json',
  'runtimeProfile',
  'dumpDebugSnapshot',
  'getRuntimeHealth',
  'SOAK_REPORT.json',
  'soak',
  '--profile',
  'setQuality',
  'shared-browser',
  '--isolate-browser',
  "arg('quality', 'safe')",
]);
const analyzeScript = await read('scripts/analyze-rigid-motion-artifacts.mjs');
requireTokens(analyzeScript, 'analyze-rigid-motion-artifacts.mjs', [
  'flame-lab-rigid-motion-artifact-analysis-v1',
  'agent-analysis.json',
  'gpu-over-60hz',
]);
const trackingDiag = await read('src/volume/rigidMotionTrackingDiagnostics.ts');
requireTokens(trackingDiag, 'rigidMotionTrackingDiagnostics.ts', [
  'rigid-motion-speed-tracking-sample-breakdown-v1',
  'analyzeRigidMotionCampaignTracking',
  'hypothesisCompoundSafeNoise',
  'compoundHighError',
]);
const quality = await read('src/volume/quality.ts');
requireTokens(quality, 'quality.ts', [
  'VOLUME_INTERACTIVE_QUALITY',
  'VOLUME_VALIDATION_QUALITY',
  "'interactive'",
  "'validation'",
  'roleHint',
  'Performance · 60 Hz',
  'Équilibré · qualité',
]);
const baseline = await read('scripts/run-rigid-motion-local-baseline.mjs');
requireTokens(baseline, 'run-rigid-motion-local-baseline.mjs', [
  'macos-m4-local-rigid-motion-baseline-v1',
  'BASELINE.json',
  'safe',
  'balanced',
]);
requireTokens(documentation, 'RIGID_MOTION_VALIDATION_CAMPAIGN.md', [
  'smooth-out-and-back-rigid-trajectory-v1',
  'scripted-relative-wall-trajectory-campaign-v1',
  'temps simulé',
  'readbacks ponctuels',
  'campaign-lite-safe-render-pressure-v2',
  'quality-aware-safe-perf-headroom-macos-metal-v1',
]);

const animationLoopStart = engine.indexOf('this.renderer.setAnimationLoop');
const animationLoopEnd = engine.indexOf('\n  assertAlive()', animationLoopStart);
const animationLoop = engine.slice(animationLoopStart, animationLoopEnd);
for (const forbidden of [
  'runRigidMotionTrajectoryCampaign(',
  'measureRigidMotionBoundaryDiagnostics(',
  'captureFrameBlob(',
]) {
  assert.ok(!animationLoop.includes(forbidden), `per-frame loop must not contain ${forbidden}`);
}
assert.ok(
  animationLoop.includes('applyScriptedRigidMotionAtTime(this.simulationTime)'),
  'per-frame/substep loop must apply the deterministic trajectory without readback',
);

console.log('[rigid-motion-campaign:check] trajectory, engine, restoration, UI, API, report and no-per-frame-readback contracts verified.');
