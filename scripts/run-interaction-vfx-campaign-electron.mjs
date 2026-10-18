#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import {
  EXACT_RAF_INTERVALS_METHOD,
  captureGitReference,
  evaluateInteractionPerformanceBudget,
  statisticsFromPerformanceSession,
} from './interaction-performance-baseline.mjs';
import {
  INTERACTION_VFX_CAMPAIGN_ARTIFACT_VERSION,
  INTERACTION_VFX_CAMPAIGN_REPETITIONS,
  INTERACTION_VFX_CAMPAIGN_RUN_METHOD,
  INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION,
  INTERACTION_VFX_CAMPAIGN_STAGE,
  aggregateInteractionVfxCampaignRuns,
  diagnoseInteractionVfxIdleAfter,
  evaluateInteractionVfxCampaignRun,
  relativeDeltaPercent,
} from './interaction-vfx-campaign.mjs';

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

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactRoot = resolve(rootDir, 'validation-artifacts', 'interaction-vfx-campaign');
const aggregateOnly = process.argv.includes('--aggregate');
const quality = arg('quality', 'safe');
const repetition = Math.round(numberArg('repetition', 1, 1, INTERACTION_VFX_CAMPAIGN_REPETITIONS));
const idleSeconds = numberArg('idle-seconds', 5, 5, 60);
const burstSeconds = numberArg('burst-seconds', 5, 5, 60);
const strokesPerSecond = numberArg('strokes-per-second', 10, 1, 30);
const decayTimeoutSeconds = numberArg('decay-timeout-seconds', 6, 2, 20);
const profilerSettleSeconds = numberArg('profiler-settle-seconds', 2, 1, 10);

assert.ok(quality === 'safe' || quality === 'balanced', `Qualité V3 invalide : ${quality}`);

const verifiedBuild = await verifyCurrentDesktopBuild(rootDir);
const runtimeFingerprint = verifiedBuild.source;
const buildDirectoryName = `${verifiedBuild.identity.buildId.slice(0, 16)}-${verifiedBuild.outputs.value.slice(0, 16)}`;
if (process.argv.includes('--verify-build-only')) {
  console.log(JSON.stringify({ ok: true, buildId: verifiedBuild.identity.buildId, outputsSha256: verifiedBuild.outputs.value }));
  process.exit(0);
}
const runDirectory = resolve(
  artifactRoot,
  INTERACTION_VFX_CAMPAIGN_ARTIFACT_VERSION,
  buildDirectoryName,
  quality,
);
await mkdir(runDirectory, { recursive: true });

if (aggregateOnly) {
  const runs = await Promise.all(Array.from(
    { length: INTERACTION_VFX_CAMPAIGN_REPETITIONS },
    async (_, index) => JSON.parse(await readFile(resolve(runDirectory, `run-${index + 1}.json`), 'utf8')),
  ));
  const summary = aggregateInteractionVfxCampaignRuns(runs);
  const outputPath = resolve(runDirectory, 'summary.json');
  await writeFile(outputPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`[interaction-vfx] résumé 5× ${quality} → ${outputPath}`);
  console.log(JSON.stringify({
    ok: summary.outcome.status === 'pass',
    issues: summary.outcome.issues,
    firstGestureLatencyP50Ms: summary.statistics.firstGestureLatencyMs.p50,
    fpsP50: summary.statistics.burst.fps.p50,
    frameIntervalP95Ms: summary.statistics.burst.frameIntervalMs.p95,
    frameP95OverheadPercent: summary.statistics.frameP95OverheadPercent,
    maximumPeakParticles: summary.counters.maximumPeakParticles,
  }, null, 2));
  process.exitCode = summary.outcome.status === 'pass' ? 0 : 1;
} else {
  let electronApp;
  let finalExitCode = 1;
  const rendererErrors = [];
  const validationUserDataDirectory = await mkdtemp(join(tmpdir(), 'flame-lab-vfx-v3-'));

  const getInteractionState = (window) => window.evaluate(
    () => window.__FLAME_LAB_TEST_API__?.getInteractionState() ?? null,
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

  async function recordProfilerPhase(window, profilerPanel, durationSeconds, action) {
    await window.evaluate(() => { delete window.__FLAME_LAB_PERFORMANCE_SESSION__; });
    const fresh = profilerPanel.getByRole('button', { name: 'Nouvelle', exact: true });
    if (await fresh.count()) await fresh.click();
    else await profilerPanel.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await profilerPanel.locator('[data-state="recording"]').waitFor({ state: 'visible' });
    if (action) await action(durationSeconds);
    else await window.waitForTimeout(durationSeconds * 1_000);
    await profilerPanel.getByRole('button', { name: 'Arrêter', exact: true }).click();
    await profilerPanel.locator('[data-state="complete"]').waitFor({ state: 'visible' });
    const profiler = await window.evaluate(() => window.__FLAME_LAB_PERFORMANCE_SESSION__ ?? null);
    assert.ok(profiler, 'La phase VFX doit produire une session de profilage.');
    return {
      profiler,
      statistics: statisticsFromPerformanceSession(profiler),
      state: await getInteractionState(window),
    };
  }

  async function waitForParticleDecay(window, timeoutSeconds) {
    const startedAt = Date.now();
    await window.waitForFunction(
      () => {
        const state = window.__FLAME_LAB_TEST_API__?.getInteractionState();
        return state?.activeParticles === 0 && state?.particleDrawEnabled === false;
      },
      null,
      { timeout: timeoutSeconds * 1_000 },
    );
    return {
      latencyMs: Date.now() - startedAt,
      state: await getInteractionState(window),
    };
  }

  async function findVisibleInteractionHit(window, interactionSurface) {
    const bounds = await interactionSurface.boundingBox();
    assert.ok(bounds, 'La surface d’interaction V3 doit exposer ses dimensions.');
    const candidates = [
      [0.5, 0.535], [0.44, 0.535], [0.56, 0.535],
      [0.5, 0.47], [0.44, 0.47], [0.56, 0.47],
      [0.38, 0.535], [0.62, 0.535], [0.5, 0.41],
    ];
    const preview = interactionSurface.locator('.viewport-interaction-preview');
    for (const [xRatio, yRatio] of candidates) {
      const clientX = bounds.x + bounds.width * xRatio;
      const clientY = bounds.y + bounds.height * yRatio;
      const surfaceIsFrontmost = await window.evaluate(({ x, y }) => (
        document.elementFromPoint(x, y)?.closest('.viewport-interaction-surface') !== null
      ), { x: clientX, y: clientY });
      if (!surfaceIsFrontmost) continue;
      await window.mouse.move(clientX, clientY);
      await window.waitForTimeout(34);
      if (await preview.getAttribute('data-valid') === 'true' && await preview.isVisible()) {
        return { x: bounds.width * xRatio, y: bounds.height * yRatio };
      }
    }
    throw new Error('Aucun point visible et valide trouvé sur l’objet pour la campagne VFX.');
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
      api.setVolumeControls({
        paused: false,
        qualityPolicy: 'fixed',
        adaptiveSimulationQuality: false,
        simulationQuality: 1,
        simulationSpeed: 1,
        emissionEnabled: true,
        collisionsEnabled: false,
        autoRotateEmitter: false,
        turbulence: 3.2,
        vorticityConfinement: 0,
      });
    }, quality);
    await waitForReady(window);
    await window.getByRole('button', { name: 'Cadrage par défaut' }).click();
    await window.getByRole('button', { name: 'Réinitialiser la simulation' }).click();
    await waitForReady(window);

    const realismSelect = window.getByRole('combobox', { name: 'Degré de réalisme physique' });
    await realismSelect.selectOption('visual-vfx-v1');
    const interactionPalette = window.locator('.viewport-interaction-palette');
    await interactionPalette.waitFor({ state: 'visible' });
    const activationStartedAt = Date.now();
    await interactionPalette.locator('[data-tool="ignition"]').click();
    await window.locator('.viewport-interaction-palette[data-preparing="false"]').waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    const activation = {
      latencyMs: Date.now() - activationStartedAt,
      state: await getInteractionState(window),
    };
    const interactionSurface = window.locator('.viewport-interaction-surface[data-tool="ignition"]');
    await interactionSurface.waitFor({ state: 'visible' });

    const openProfiler = window.getByRole('button', { name: 'Ouvrir le profiler (P)' });
    if (await openProfiler.count()) await openProfiler.click();
    const profilerPanel = window.locator('.workbench-drawer[data-open="true"] .perf-session');
    await profilerPanel.waitFor({ state: 'visible', timeout: 10_000 });
    await window.waitForTimeout(profilerSettleSeconds * 1_000);
    const idleBefore = await recordProfilerPhase(window, profilerPanel, idleSeconds);
    const hitPosition = await findVisibleInteractionHit(window, interactionSurface);

    const appliedBeforeFirst = Number(activation.state?.appliedPointCount ?? 0);
    const firstGestureStartedAt = Date.now();
    await interactionSurface.click({ position: hitPosition });
    // The notice now lives in the collapsed settings popover. Observe the
    // applied engine counter, not visibility of that optional explanatory UI.
    await window.waitForFunction(
      (minimum) => Number(
        window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0,
      ) > minimum,
      appliedBeforeFirst,
      { timeout: 5_000 },
    );
    const firstGesture = {
      latencyMs: Date.now() - firstGestureStartedAt,
      state: await getInteractionState(window),
    };
    await waitForParticleDecay(window, decayTimeoutSeconds);

    let attemptedStrokes = 0;
    let completedStrokes = 0;
    let peakActiveParticles = 0;
    let maximumCapsuleAllocationCount = Number(activation.state?.allocationCount ?? 0);
    let maximumParticleAllocationCount = Number(activation.state?.particleAllocationCount ?? 0);
    const burstPhase = await recordProfilerPhase(
      window,
      profilerPanel,
      burstSeconds,
      async (durationSeconds) => {
        const deadline = Date.now() + durationSeconds * 1_000;
        const cadenceMs = 1_000 / strokesPerSecond;
        while (Date.now() < deadline) {
          const strokeStartedAt = Date.now();
          attemptedStrokes += 1;
          await interactionSurface.click({ position: hitPosition, timeout: 2_000 });
          completedStrokes += 1;
          const state = await getInteractionState(window);
          peakActiveParticles = Math.max(peakActiveParticles, Number(state?.activeParticles ?? 0));
          maximumCapsuleAllocationCount = Math.max(
            maximumCapsuleAllocationCount,
            Number(state?.allocationCount ?? 0),
          );
          maximumParticleAllocationCount = Math.max(
            maximumParticleAllocationCount,
            Number(state?.particleAllocationCount ?? 0),
          );
          const remainingCadenceMs = cadenceMs - (Date.now() - strokeStartedAt);
          if (remainingCadenceMs > 0) await window.waitForTimeout(remainingCadenceMs);
        }
      },
    );
    await window.waitForFunction(
      (minimum) => Number(
        window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0,
      ) >= minimum,
      Number(firstGesture.state?.appliedPointCount ?? 0) + completedStrokes,
      { timeout: 5_000 },
    );
    const burst = {
      ...burstPhase,
      attemptedStrokes,
      completedStrokes,
      peakActiveParticles,
      maximumCapsuleAllocationCount,
      maximumParticleAllocationCount,
      endState: await getInteractionState(window),
    };
    const decay = await waitForParticleDecay(window, decayTimeoutSeconds);
    const idleAfter = await recordProfilerPhase(window, profilerPanel, idleSeconds);

    const result = await window.evaluate(() => ({
      health: window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),
      performanceSnapshot: window.__FLAME_LAB_TEST_API__?.getPerformanceSnapshot(),
      desktop: window.flameLabDesktop ?? null,
      userAgent: navigator.userAgent,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      },
    }));
    const burstPerformanceBudget = evaluateInteractionPerformanceBudget(
      burst.statistics,
      quality,
      'stationary-emission',
    ).budget;
    const report = {
      method: INTERACTION_VFX_CAMPAIGN_RUN_METHOD,
      schemaVersion: INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      stage: INTERACTION_VFX_CAMPAIGN_STAGE,
      source: {
        runtime: runtimeFingerprint,
        build: await finishCampaignBuildVerification(rootDir, window, verifiedBuild),
        git: captureGitReference(rootDir),
      },
      protocol: {
        quality,
        repetition,
        idleSeconds,
        burstSeconds,
        strokesPerSecond,
        firstGestureObservation: 'applied-point-count-after-pointer-click',
        decayTimeoutSeconds,
        profilerSettleSeconds,
        tool: 'ignition',
        realism: 'visual-vfx-v1',
        qualityPolicy: 'fixed',
        adaptiveSimulationQuality: false,
        targetRefreshHz: 60,
        performanceBudget: burstPerformanceBudget,
        frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
      },
      environment: {
        platform: process.platform,
        arch: process.arch,
        desktop: result.desktop,
        userAgent: result.userAgent,
        viewport: result.viewport,
        adapter: result.health?.adapter ?? null,
        grid: result.health?.grid ?? null,
      },
      phases: {
        activation,
        idleBefore,
        firstGesture,
        burst,
        decay,
        idleAfter,
      },
      deltas: {
        burstFrameP95VsIdleBeforePercent: relativeDeltaPercent(
          burst.statistics.frameIntervalMs.p95,
          idleBefore.statistics.frameIntervalMs.p95,
        ),
        idleAfterFrameP95VsIdleBeforePercent: relativeDeltaPercent(
          idleAfter.statistics.frameIntervalMs.p95,
          idleBefore.statistics.frameIntervalMs.p95,
        ),
      },
      counters: {
        rendererErrorCount: rendererErrors.length,
        deviceLost: Boolean(result.health?.deviceLost),
      },
      memory: {
        estimatedWorkingSetMiB: Number(result.performanceSnapshot?.estimatedWorkingSetMiB ?? 0),
        gpuResources: result.performanceSnapshot?.gpuResources ?? null,
      },
      runtime: result.health,
      rendererErrors,
      notes: [
        'Les intervalles rAF de chaque phase sont collectés pendant la session explicite ; ce n’est pas un timestamp de présentation.',
        'Aucun readback GPU de champ ni timestamp-query par frame n’est ajouté.',
        'Le préchauffage est déclenché par l’activation de l’outil avant la mesure idle et avant le premier geste.',
        'La rafale Allumer conserve l’émission stationnaire ; Eau arrêterait progressivement la source entière dans le niveau Visuel.',
        'Une répétition est un smoke ; seule l’agrégation de cinq répétitions comparables applique le budget relatif de +10 %.',
      ],
    };
    report.outcome = evaluateInteractionVfxCampaignRun(report);
    report.diagnosis = report.outcome.diagnosis
      ?? diagnoseInteractionVfxIdleAfter(report);
    const outputPath = resolve(runDirectory, `run-${repetition}.json`);
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`[interaction-vfx] ${quality} répétition ${repetition} → ${outputPath}`);
    console.log(JSON.stringify({
      ok: report.outcome.status === 'pass',
      issues: report.outcome.issues,
      diagnosis: report.diagnosis?.causes ?? [],
      activationLatencyMs: activation.latencyMs,
      firstGestureLatencyMs: firstGesture.latencyMs,
      attemptedStrokes,
      completedStrokes,
      peakActiveParticles,
      fpsP50: burst.statistics.fps.p50,
      frameIntervalP95Ms: burst.statistics.frameIntervalMs.p95,
      frameP95OverheadPercent: report.deltas.burstFrameP95VsIdleBeforePercent,
      gpuComputeP95Ms: burst.statistics.gpuComputeMs.p95,
      gpuRenderP95Ms: burst.statistics.gpuRenderMs.p95,
    }, null, 2));
    finalExitCode = report.outcome.status === 'pass' ? 0 : 1;
  } catch (error) {
    console.error(`[interaction-vfx] ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    await electronApp?.close().catch(() => {});
    await rm(validationUserDataDirectory, { recursive: true, force: true }).catch(() => {});
    process.exitCode = finalExitCode;
  }
}
