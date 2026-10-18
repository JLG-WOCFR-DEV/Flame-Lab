#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readAppShellSourcesAsync } from './app-shell-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [appEntry, appSource, apiSource, controllerSource, declarations] = await Promise.all([
  readFile(resolve(root, 'src/App.tsx'), 'utf8'),
  readAppShellSourcesAsync((path) => readFile(resolve(root, path), 'utf8')),
  readFile(resolve(root, 'src/hooks/useFlameLabTestApi.ts'), 'utf8'),
  readFile(resolve(root, 'src/hooks/useVolumeDiagnosticsController.ts'), 'utf8'),
  readFile(resolve(root, 'src/vite-env.d.ts'), 'utf8'),
]);

const occurrences = (source, token) => source.split(token).length - 1;
assert.equal(occurrences(appSource, 'useFlameLabTestApi(bridge)'), 1);
assert.equal(occurrences(appEntry, 'useFlameLabAppAutomation({'), 1);
assert.equal(appSource.includes('window.__FLAME_LAB_TEST_API__ ='), false);
assert.equal(appSource.includes('const api = {'), false);
assert.ok(apiSource.includes('useEffect(() => {'));
assert.ok(apiSource.includes('return installFlameLabTestApi(window, api);'));
assert.ok(apiSource.includes('}, [bridge]);'));

for (const token of [
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__',
  'flame-lab:rigid-motion-campaign-matrix-complete',
]) {
  assert.ok(apiSource.includes(token), `Contrat API matrix absent: ${token}`);
}
for (const token of [
  '__FLAME_LAB_SMALL_CELL_STUDY_RESULT__',
  '__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__',
  '__FLAME_LAB_OWNERSHIP_CSR_RESULT__',
  '__FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__',
  '__FLAME_LAB_RIGID_MOTION_RESULT__',
  '__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__',
  '__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__',
  '__FLAME_LAB_APERTURE_CALIBRATION_RESULT__',
  '__FLAME_LAB_BASELINE_RESULT__',
  'flame-lab:small-cell-study-complete',
  'flame-lab:small-cell-gpu-rhs-complete',
  'flame-lab:ownership-csr-complete',
  'flame-lab:pressure-convergence-complete',
  'flame-lab:rigid-motion-diagnostic-complete',
  'flame-lab:rigid-motion-campaign-complete',
  'flame-lab:geometric-aperture-reference-complete',
  'flame-lab:aperture-calibration-complete',
  'flame-lab:baseline-complete',
]) {
  assert.ok(controllerSource.includes(token), `Contrat diagnostic absent: ${token}`);
}

const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
try {
  const [{
    createFlameLabTestApi,
    installFlameLabTestApi,
  }, { DEFAULT_PLANAR_CONTROLS }] = await Promise.all([
    vite.ssrLoadModule('/src/hooks/useFlameLabTestApi.ts'),
    vite.ssrLoadModule('/src/components/planarControlPresets.ts'),
  ]);

  const runnerCalls = [];
  const presetCalls = [];
  const liveRef = {
    current: {
      backend: 'volume3d',
      status: { phase: 'ready', message: 'Prêt' },
      quality: 'safe',
      busy: {
        sceneBusy: false,
        baselineBusy: false,
        collisionValidationBusy: false,
        apertureCalibrationBusy: false,
        geometricApertureBusy: false,
        smallCellStudyBusy: false,
        smallCellGpuRhsBusy: false,
        ownershipCsrBusy: false,
        pressureConvergenceBusy: false,
        rigidMotionCampaignBusy: false,
        rigidMotionDiagnosticBusy: false,
      },
      metrics: {},
      planarMetrics: {},
      planarControls: { ...DEFAULT_PLANAR_CONTROLS },
      emitterScene: {
        emitters: [],
        selectedEmitterId: null,
        maxEmitters: 8,
        sampleCapacity: 0,
        allocatedSamples: 0,
        requestedSamples: 0,
        activeEmitterCount: 0,
        timelineTime: 0,
        timelineClearTriggered: false,
        combinedBoundsSize: [0, 0, 0],
        combinedBoundsCenter: [0, 0, 0],
        warnings: [],
      },
      browserBaselineFixture: 'closed-cube',
      browserBaselineArtifact: null,
      apertureCalibrationArtifact: null,
      geometricApertureReport: null,
      smallCellStudyReport: null,
      smallCellGpuRhsReport: null,
      ownershipCsrReport: null,
      pressureConvergenceReport: null,
      rigidMotionCampaignPreset: 'combined',
      rigidMotionCampaignArtifact: null,
      rigidMotionCampaignReport: null,
      rigidMotionDiagnosticReport: null,
    },
  };
  const unsupportedRunner = async () => {
    throw new Error('Runner non prévu par ce test.');
  };
  const diagnosticRunnersRef = {
    current: {
      runApertureCalibration: unsupportedRunner,
      runGeometricApertureReference: unsupportedRunner,
      runSmallCellConservationStudy: unsupportedRunner,
      runSmallCellGpuRhsDiagnostic: unsupportedRunner,
      runSmallCellOwnershipCsrDiagnostic: unsupportedRunner,
      runPressureConvergenceDiagnostic: unsupportedRunner,
      runRigidMotionBoundaryDiagnostic: unsupportedRunner,
      runBrowserBaseline: unsupportedRunner,
      runRigidMotionCampaign: async (options) => {
        runnerCalls.push(options.preset);
        return {
          report: {
            finishedAt: '2026-08-11T00:00:00.000Z',
            quality: liveRef.current.quality,
            options,
            outcome: 'go',
            warnings: [],
            errors: [],
          },
          capture: null,
          captureFileName: null,
        };
      },
    },
  };
  const bridge = {
    liveRef,
    viewportRef: { current: null },
    diagnosticRunnersRef,
    changeQualityRef: { current: null },
    waitForVolumeIdleRef: { current: async () => undefined },
    setPlanarControls: (next) => {
      liveRef.current.planarControls = typeof next === 'function'
        ? next(liveRef.current.planarControls)
        : next;
    },
    setVolumeControls: () => undefined,
    volumeControlsRef: { current: { qualityPolicy: 'fixed', temporalDenoise: false, debugView: 'beauty', fireIntensity: 10 } },
    lookComparisonCoordinatorRef: { current: null },
    setRigidMotionCampaignPreset: (next) => {
      const preset = typeof next === 'function'
        ? next(liveRef.current.rigidMotionCampaignPreset)
        : next;
      liveRef.current.rigidMotionCampaignPreset = preset;
      presetCalls.push(preset);
    },
    createDebugSnapshot: () => ({ apiVersion: 10 }),
  };

  const api = createFlameLabTestApi(bridge);
  const declarationBlock = declarations.slice(
    declarations.indexOf('__FLAME_LAB_TEST_API__?: {'),
    declarations.indexOf('\n    __FLAME_LAB_BASELINE_RESULT__'),
  );
  const declaredKeys = [...declarationBlock.matchAll(/^ {6}([A-Za-z][A-Za-z0-9_]*)\??:/gm)]
    .map((match) => match[1])
    .toSorted();
  assert.deepEqual(Object.keys(api).toSorted(), declaredKeys);
  assert.equal(api.apiVersion, 10);
  assert.equal(api.getInteractionState(), null);
  assert.equal(api.getVolumeCameraPose(), null);
  assert.equal(api.getFlameRenderState(), null);
  assert.equal(api.setFlameRenderOptions({ enabled: true }), null);
  const opticalCalls = [];
  const opticalState = { options: { enabled: true, opacity: .9, brightness: 4 }, fieldAvailable: true, active: true };
  bridge.viewportRef.current = {
    setFlameRenderOptions(options) { opticalCalls.push(options); return opticalState.options; },
    getFlameRenderState() { return structuredClone(opticalState); },
  };
  assert.deepEqual(api.setFlameRenderOptions({ enabled: true, opacity: .9 }), opticalState.options);
  assert.deepEqual(opticalCalls, [{ enabled: true, opacity: .9 }]);
  assert.deepEqual(api.getFlameRenderState(), opticalState);
  bridge.viewportRef.current = null;
  assert.equal(api.getFlameRenderState(), null, 'A replaced/unmounted viewport must not expose stale optical state');

  assert.equal(api.getState().quality, 'safe');
  liveRef.current = {
    ...liveRef.current,
    backend: 'planar2d',
    quality: 'high',
    status: { phase: 'initializing', message: 'Changement live' },
  };
  assert.equal(api.getState().backend, 'planar2d');
  assert.equal(api.getState().quality, 'high');
  assert.equal(api.getState().status.message, 'Changement live');
  const planar = api.setPlanarControls({ smokeShadow: 0.37 });
  assert.equal(planar.smokeShadow, 0.37);
  assert.equal(liveRef.current.planarControls.smokeShadow, 0.37);

  // waitUntilReady must accept Planar2D once metrics prove the MAC viewport is live.
  const previousWindowForReady = globalThis.window;
  const readyWindow = {};
  globalThis.window = readyWindow;
  try {
    installFlameLabTestApi(readyWindow, api);
    liveRef.current = {
      ...liveRef.current,
      backend: 'planar2d',
      status: { phase: 'ready', message: 'Planar2D actif · scéne retenue' },
      planarMetrics: { pressureLevels: 0 },
    };
    let timedOut = false;
    try {
      await api.waitUntilReady(300);
    } catch {
      timedOut = true;
    }
    assert.equal(timedOut, true, 'must not treat workspace-only planar ready as viewport ready');
    liveRef.current = {
      ...liveRef.current,
      planarMetrics: { pressureLevels: 8, fps: 60 },
    };
    const planarReady = await api.waitUntilReady(2_000);
    assert.equal(planarReady.backend, 'planar2d');
    assert.equal(planarReady.status.phase, 'ready');
    assert.equal(planarReady.metrics.pressureLevels, 8);
  } finally {
    if (previousWindowForReady === undefined) delete globalThis.window;
    else globalThis.window = previousWindowForReady;
  }

  const target = {};
  const cleanupFirst = installFlameLabTestApi(target, api);
  assert.equal(target.__FLAME_LAB_TEST_API__, api);
  const secondApi = createFlameLabTestApi(bridge);
  const cleanupSecond = installFlameLabTestApi(target, secondApi);
  cleanupFirst();
  assert.equal(target.__FLAME_LAB_TEST_API__, secondApi);
  cleanupSecond();
  assert.equal('__FLAME_LAB_TEST_API__' in target, false);

  const previousWindow = globalThis.window;
  const fakeWindow = new EventTarget();
  let matrixEvent = null;
  fakeWindow.addEventListener('flame-lab:rigid-motion-campaign-matrix-complete', (event) => {
    matrixEvent = event.detail;
  });
  globalThis.window = fakeWindow;
  try {
    liveRef.current = {
      ...liveRef.current,
      backend: 'volume3d',
      quality: 'safe',
      status: { phase: 'ready', message: 'Prêt' },
    };
    const presets = ['translation-slow', 'rotation-slow'];
    const matrix = await api.runRigidMotionCampaignSmokeMatrix({
      presets,
      autoDownload: false,
      runtimeProfile: 'lite',
      warmupSeconds: 0,
      sampleCount: 3,
    });
    assert.deepEqual(presetCalls, presets);
    assert.deepEqual(runnerCalls, presets);
    assert.deepEqual(matrix.presets, presets);
    assert.equal(matrix.summary.goCount, 2);
    assert.equal(fakeWindow.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__, matrix);
    assert.equal(matrixEvent, matrix);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
} finally {
  await vite.close();
}

console.log(
  '[flame-lab-test-api:behavior] API v10, clés déclarées, montage unique, refs live et matrice séquentielle vérifiés.',
);
