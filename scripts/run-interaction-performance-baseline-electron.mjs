#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import {
  INTERACTION_BASELINE_QUALITIES,
  INTERACTION_BASELINE_REPETITIONS,
  INTERACTION_BASELINE_RUN_METHOD,
  INTERACTION_BASELINE_SCENARIOS,
  INTERACTION_BASELINE_ARTIFACT_VERSION,
  INTERACTION_BASELINE_SCHEMA_VERSION,
  INTERACTION_BASELINE_STAGE,
  EXACT_RAF_INTERVALS_METHOD,
  aggregateInteractionBaselineMatrix,
  aggregateInteractionBaselineRuns,
  captureGitReference,
  evaluateInteractionPerformanceBudget,
  exactFrameIntervalIssues,
  statisticsFromPerformanceSession,
} from './interaction-performance-baseline.mjs';

import {
  finishCampaignBuildVerification, verifyCurrentDesktopBuild, verifyRendererForCampaign,
} from './build-provenance/preflight.mjs';

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

function numberArg(name, fallback, minimum, maximum) {
  const parsed = Number(arg(name, String(fallback)));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, parsed));
}

function jsonObjectArg(name) {
  const raw = arg(name);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`--${name} doit contenir un objet JSON.`);
  }
  return parsed;
}

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactRoot = resolve(rootDir, 'validation-artifacts', 'interaction-performance-baseline');
const matrixOnly = process.argv.includes('--matrix');
const aggregateOnly = process.argv.includes('--aggregate');
const scenarioId = arg('scenario', 'stationary-emission');
const quality = arg('quality', 'safe');
const repetition = Math.round(numberArg('repetition', 1, 1, INTERACTION_BASELINE_REPETITIONS));
const warmupSeconds = numberArg('warmup-seconds', 5, 1, 30);
const measureSeconds = numberArg('measure-seconds', 20, 5, 120);
const residualBurnInSeconds = numberArg('residual-burn-in-seconds', 8, 2, 30);
const controlsOverride = jsonObjectArg('controls');
const diagnosticVariant = arg('variant').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80);
const assertInteractive = process.argv.includes('--assert-interactive');

assert.ok(scenarioId in INTERACTION_BASELINE_SCENARIOS, `Scénario inconnu : ${scenarioId}`);
assert.ok(INTERACTION_BASELINE_QUALITIES.includes(quality), `Qualité invalide : ${quality}`);

const verifiedBuild = await verifyCurrentDesktopBuild(rootDir);
const runtimeFingerprint = verifiedBuild.source;
const buildDirectoryName = `${verifiedBuild.identity.buildId.slice(0, 16)}-${verifiedBuild.outputs.value.slice(0, 16)}`;
if (process.argv.includes('--verify-build-only')) {
  console.log(JSON.stringify({ ok: true, buildId: verifiedBuild.identity.buildId, outputsSha256: verifiedBuild.outputs.value }));
  process.exit(0);
}
const fingerprintDirectory = resolve(artifactRoot, INTERACTION_BASELINE_ARTIFACT_VERSION, buildDirectoryName);
const runDirectory = resolve(fingerprintDirectory, scenarioId, quality);
await mkdir(runDirectory, { recursive: true });

if (matrixOnly) {
  const summaries = await Promise.all(Object.keys(INTERACTION_BASELINE_SCENARIOS).flatMap(
    (matrixScenarioId) => INTERACTION_BASELINE_QUALITIES.map(
      async (matrixQuality) => JSON.parse(await readFile(resolve(
        fingerprintDirectory,
        matrixScenarioId,
        matrixQuality,
        'summary.json',
      ), 'utf8')),
    ),
  ));
  const matrix = aggregateInteractionBaselineMatrix(summaries);
  const outputPath = resolve(fingerprintDirectory, 'matrix.json');
  await writeFile(outputPath, `${JSON.stringify(matrix, null, 2)}\n`);
  console.log(`[interaction-baseline] matrice complète → ${outputPath}`);
  console.table(matrix.cells.map((cell) => ({
    scenario: cell.scenario,
    quality: cell.quality,
    fpsP50: cell.fpsP50.toFixed(2),
    frameP95Ms: cell.frameIntervalP95Ms.toFixed(2),
    gpuComputeP95Ms: cell.gpuComputeP95Ms.toFixed(2),
    gpuRenderP95Ms: cell.gpuRenderP95Ms.toFixed(2),
  })));
  console.log(JSON.stringify({
    ok: matrix.outcome.status === 'pass',
    issues: matrix.outcome.issues,
    measuredWindows: matrix.protocol.totalMeasuredWindows,
  }, null, 2));
  process.exitCode = matrix.outcome.status === 'pass' ? 0 : 1;
} else if (aggregateOnly) {
  const runs = await Promise.all(Array.from(
    { length: INTERACTION_BASELINE_REPETITIONS },
    async (_, index) => JSON.parse(await readFile(resolve(runDirectory, `run-${index + 1}.json`), 'utf8')),
  ));
  const summary = aggregateInteractionBaselineRuns(runs);
  const outputPath = resolve(runDirectory, 'summary.json');
  await writeFile(outputPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`[interaction-baseline] résumé ${scenarioId}/${quality} → ${outputPath}`);
  console.log(JSON.stringify({
    ok: summary.outcome.status === 'pass',
    scenario: scenarioId,
    quality,
    repetitions: summary.protocol.repetitions,
    fpsP50: summary.statistics.fps.p50,
    frameIntervalP95Ms: summary.statistics.frameIntervalMs.p95,
    frameIntervalP99Ms: summary.statistics.frameIntervalMs.p99,
    gpuComputeP95Ms: summary.statistics.gpuComputeMs.p95,
    gpuRenderP95Ms: summary.statistics.gpuRenderMs.p95,
  }, null, 2));
  process.exitCode = summary.outcome.status === 'pass' ? 0 : 1;
} else {
  let electronApp;
  let finalExitCode = 1;
  const rendererErrors = [];
  const validationUserDataDirectory = await mkdtemp(
    join(tmpdir(), 'flame-lab-interaction-baseline-'),
  );

  async function waitForReady(window, timeoutMs = 45_000) {
    await window.waitForFunction(() => Boolean(window.__FLAME_LAB_TEST_API__), null, {
      timeout: Math.min(timeoutMs, 15_000),
    });
    await window.evaluate(
      (timeout) => window.__FLAME_LAB_TEST_API__?.waitUntilReady(timeout),
      timeoutMs,
    );
    await window.waitForFunction(
      () => window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().ready === true,
      null,
      { timeout: timeoutMs },
    );
  }

  async function setFixedControls(window, patch = {}) {
    await window.evaluate((nextPatch) => {
      const api = window.__FLAME_LAB_TEST_API__;
      if (!api) throw new Error('API de test Flame Lab absente.');
      api.setVolumeControls({
        paused: false,
        qualityPolicy: 'fixed',
        adaptiveSimulationQuality: false,
        simulationQuality: 1,
        simulationSpeed: 1,
        ...nextPatch,
      });
    }, patch);
    await window.waitForTimeout(250);
    await waitForReady(window);
  }

  async function addCube(window) {
    const more = window.locator('.volume-layers__more');
    await more.evaluate((node) => { node.open = true; });
    const before = await window.evaluate(
      () => window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().activeEmitterSlots ?? 0,
    );
    await more.getByRole('button', { name: 'Cube', exact: true }).click();
    await window.waitForFunction(
      (expected) => (
        window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().activeEmitterSlots ?? 0
      ) >= expected,
      before + 1,
      { timeout: 15_000 },
    );
    await waitForReady(window);
  }

  async function prepareScenario(window) {
    await setFixedControls(window, {
      emissionEnabled: true,
      collisionsEnabled: false,
      autoRotateEmitter: false,
      turbulence: 3.2,
      vorticityConfinement: 0,
    });
    await window.getByRole('button', { name: 'Cadrage par défaut' }).click();
    await window.getByRole('button', { name: 'Réinitialiser la simulation' }).click();
    await waitForReady(window);

    if (scenarioId === 'empty-volume') {
      // The selected emitter can be rendered in more than one mounted panel,
      // so the number of matching buttons is not the engine emitter count.
      // Drive the single visible action and wait for the visible UI projection
      // to shrink instead of comparing it with active simulation slots.
      const visibleRemoveButtons = window.locator('button[aria-label="Retirer"]:visible');
      while (await visibleRemoveButtons.count() > 0) {
        const visibleCount = await visibleRemoveButtons.count();
        await visibleRemoveButtons.first().click();
        await window.waitForFunction(
          (expectedMaximum) => (
            document.querySelectorAll('button[aria-label="Retirer"]:not([hidden])').length
          ) <= expectedMaximum,
          visibleCount - 1,
          { timeout: 15_000 },
        );
      }
      await setFixedControls(window, { emissionEnabled: false });
    }

    if (scenarioId === 'strong-turbulence') {
      await setFixedControls(window, {
        simulationSpeed: 1.35,
        turbulence: 8,
        turbulenceFrequency: 11,
        vorticityConfinement: 2.5,
      });
    }

    if (scenarioId === 'residual-smoke') {
      await setFixedControls(window, { emissionEnabled: true });
      await window.waitForTimeout(residualBurnInSeconds * 1_000);
      await setFixedControls(window, { emissionEnabled: false });
    }

    if (scenarioId === 'closed-obstacle' || scenarioId === 'selected-rigid') {
      await addCube(window);
      const patch = scenarioId === 'selected-rigid'
        ? {
          collisionsEnabled: true,
          collisionSourceMode: 'selected-emitter',
          collisionMotionMode: 'selected-rigid',
          autoRotateEmitter: true,
        }
        : {
          collisionsEnabled: true,
          collisionSourceMode: 'all',
          collisionMotionMode: 'static',
        };
      await setFixedControls(window, patch);
      await window.waitForFunction(
        (requiresRigidMotion) => {
          const health = window.__FLAME_LAB_TEST_API__?.getRuntimeHealth();
          return health?.collisionEnabled === true
            && health?.collisionStatus === 'ready'
            && (!requiresRigidMotion || health?.collisionMotionActive === true);
        },
        scenarioId === 'selected-rigid',
        { timeout: 45_000 },
      );
    }

    if (scenarioId === 'eight-emitters') {
      for (let expected = 2; expected <= 8; expected += 1) {
        await window.getByRole('button', { name: 'Dupliquer' }).last().click();
        await window.waitForFunction(
          (count) => (
            window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().activeEmitterSlots ?? 0
          ) === count,
          expected,
          { timeout: 20_000 },
        );
        await waitForReady(window);
      }
    }

    if (scenarioId === 'reset-backend-switch') {
      await window.getByRole('radio', { name: 'Atelier Flamme 2D' }).click();
      await window.waitForFunction(
        () => window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().backend === 'planar2d',
        null,
        { timeout: 45_000 },
      );
      await waitForReady(window);
      await window.getByRole('radio', { name: 'Atelier Volume 3D' }).click();
      await window.waitForFunction(
        () => window.__FLAME_LAB_TEST_API__?.getRuntimeHealth().backend === 'volume3d',
        null,
        { timeout: 45_000 },
      );
      await waitForReady(window);
      await window.getByRole('button', { name: 'Réinitialiser la simulation' }).click();
      await waitForReady(window);
      await setFixedControls(window);
    }
  }

  try {
    electronApp = await electron.launch({
      args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'],
      cwd: rootDir,
      env: {
        ...process.env,
        FLAME_LAB_VALIDATION_USER_DATA_DIR: validationUserDataDirectory,
      },
      timeout: 30_000,
    });
    const window = await electronApp.firstWindow({ timeout: 30_000 });
    window.on('console', (message) => {
      if (message.type() === 'error') rendererErrors.push(`console: ${message.text().slice(0, 600)}`);
    });
    window.on('pageerror', (error) => rendererErrors.push(`pageerror: ${error.message.slice(0, 600)}`));
    await window.waitForURL((url) => url.protocol === 'flame-lab:', { timeout: 15_000 });
    await window.waitForLoadState('domcontentloaded', { timeout: 15_000 });
    await verifyRendererForCampaign(window, verifiedBuild);
    await electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000, false);
    });
    await waitForReady(window);
    await window.evaluate(async (nextQuality) => {
      const api = window.__FLAME_LAB_TEST_API__;
      if (!api) throw new Error('API de test Flame Lab absente.');
      await api.setQuality(nextQuality);
    }, quality);
    await waitForReady(window);
    await prepareScenario(window);
    if (controlsOverride) await setFixedControls(window, controlsOverride);

    const preWarmup = await window.evaluate(() => ({
      health: window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),
      snapshot: window.__FLAME_LAB_TEST_API__?.getPerformanceSnapshot(),
      desktop: window.flameLabDesktop ?? null,
      userAgent: navigator.userAgent,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      },
    }));
    assert.equal(preWarmup.health?.backend, 'volume3d');
    assert.equal(preWarmup.health?.quality, quality);
    assert.equal(preWarmup.health?.ready, true);
    assert.equal(preWarmup.health?.deviceLost, false);

    await window.waitForTimeout(warmupSeconds * 1_000);
    const openProfiler = window.getByRole('button', { name: 'Ouvrir le profiler (P)' });
    if (await openProfiler.count() > 0) await openProfiler.click();
    const profilerPanel = window.locator('.workbench-drawer[data-open="true"] .perf-session');
    await profilerPanel.waitFor({ state: 'visible', timeout: 10_000 });
    await profilerPanel.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await window.waitForTimeout(measureSeconds * 1_000);
    await profilerPanel.getByRole('button', { name: 'Arrêter', exact: true }).click();
    await window.waitForFunction(
      () => Boolean(window.__FLAME_LAB_PERFORMANCE_SESSION__),
      null,
      { timeout: 5_000 },
    );

    const result = await window.evaluate(() => ({
      profiler: window.__FLAME_LAB_PERFORMANCE_SESSION__,
      health: window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),
      snapshot: window.__FLAME_LAB_TEST_API__?.getPerformanceSnapshot(),
      state: window.__FLAME_LAB_TEST_API__?.getState(),
    }));
    const profiler = result.profiler;
    assert.ok(profiler, 'La session de profilage doit être disponible.');
    const minimumDurationMs = measureSeconds * 1_000 * 0.9;
    const minimumSamples = Math.max(5, Math.floor(measureSeconds * 0.5));
    const minimumExactIntervals = Math.max(30, Math.floor(measureSeconds * 30));
    const issues = [];
    if (Number(profiler.durationMs ?? 0) < minimumDurationMs) issues.push('profiling-duration-too-short');
    if (Number(profiler.retainedSampleCount ?? 0) < minimumSamples) issues.push('insufficient-profiler-samples');
    if (result.health?.ready !== true) issues.push('runtime-not-ready');
    if (result.health?.deviceLost !== false) issues.push('gpu-device-lost');
    if (result.health?.gpuTimingStatus !== 'active') issues.push('gpu-timing-unavailable');
    if (rendererErrors.length > 0) issues.push('renderer-errors');
    const statistics = statisticsFromPerformanceSession(profiler);
    issues.push(...exactFrameIntervalIssues(profiler.frameIntervals, {
      minRecordedCount: minimumExactIntervals,
    }));
    const performanceEvaluation = evaluateInteractionPerformanceBudget(
      statistics,
      quality,
      scenarioId,
    );
    if (assertInteractive) issues.push(...performanceEvaluation.issues);

    const report = {
      method: INTERACTION_BASELINE_RUN_METHOD,
      schemaVersion: INTERACTION_BASELINE_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      stage: INTERACTION_BASELINE_STAGE,
      source: {
        runtime: runtimeFingerprint,
        build: await finishCampaignBuildVerification(rootDir, window, verifiedBuild),
        git: captureGitReference(rootDir),
      },
      protocol: {
        scenario: scenarioId,
        quality,
        repetition,
        warmupSeconds,
        measureSeconds,
        residualBurnInSeconds: scenarioId === 'residual-smoke' ? residualBurnInSeconds : 0,
        qualityPolicy: 'fixed',
        adaptiveSimulationQuality: false,
        targetRefreshHz: 60,
        electronVisible: true,
        foregroundRequested: true,
        diagnosticVariant: diagnosticVariant || null,
        assertInteractive,
        performanceBudget: performanceEvaluation.budget,
        frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
        controlsOverride,
      },
      scenario: {
        id: scenarioId,
        ...INTERACTION_BASELINE_SCENARIOS[scenarioId],
      },
      environment: {
        platform: process.platform,
        arch: process.arch,
        desktop: preWarmup.desktop,
        userAgent: preWarmup.userAgent,
        viewport: preWarmup.viewport,
        adapter: result.health?.adapter ?? null,
        grid: result.health?.grid ?? null,
      },
      outcome: {
        status: issues.length === 0 ? 'pass' : 'fail',
        issues,
      },
      statistics,
      counters: {
        overloadFramesDelta: Number(profiler.incidents?.overloadFramesDelta ?? 0),
        droppedSimulationSecondsDelta: Number(profiler.incidents?.droppedSimulationSecondsDelta ?? 0),
        deviceLost: Boolean(result.health?.deviceLost),
        rendererErrorCount: rendererErrors.length,
      },
      memory: {
        estimatedWorkingSetMiB: Number(result.snapshot?.estimatedWorkingSetMiB ?? 0),
        gpuResources: result.snapshot?.gpuResources ?? null,
      },
      runtime: {
        health: result.health,
        performanceSnapshot: result.snapshot,
        emitterCount: result.state?.emitterScene?.emitters?.length ?? null,
      },
      profiler,
      rendererErrors,
      notes: [
        'Aucun readback GPU additionnel et aucune timestamp-query par frame.',
        'frameIntervalMs est la série rAF exacte de la session ; ce n’est pas un timestamp de présentation écran.',
        'Les fenêtres HUD ~2 Hz restent dans sampledHudWindows et ne certifient pas les saccades.',
        'Build vérifié avant et après la fenêtre ; référence courante, pas une reconstitution pré-V0.',
      ],
    };
    const outputPath = resolve(
      runDirectory,
      diagnosticVariant
        ? `diagnostic-${diagnosticVariant}-run-${repetition}.json`
        : `run-${repetition}.json`,
    );
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`[interaction-baseline] ${scenarioId}/${quality} répétition ${repetition} → ${outputPath}`);
    console.log(JSON.stringify({
      ok: report.outcome.status === 'pass',
      issues,
      samples: profiler.retainedSampleCount,
      fpsP50: report.statistics.fps.p50,
      frameIntervalP95Ms: report.statistics.frameIntervalMs.p95,
      frameIntervalP99Ms: report.statistics.frameIntervalMs.p99,
      gpuComputeP95Ms: report.statistics.gpuComputeMs.p95,
      gpuRenderP95Ms: report.statistics.gpuRenderMs.p95,
      estimatedWorkingSetMiB: report.memory.estimatedWorkingSetMiB,
    }, null, 2));
    finalExitCode = report.outcome.status === 'pass' ? 0 : 1;
  } catch (error) {
    console.error(`[interaction-baseline] ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    await electronApp?.close().catch(() => {});
    await rm(validationUserDataDirectory, { recursive: true, force: true }).catch(() => {});
    process.exitCode = finalExitCode;
  }
}
