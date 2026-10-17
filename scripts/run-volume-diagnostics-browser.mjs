#!/usr/bin/env node
/**
 * User-triggered WebGPU diagnostics (static collision frame):
 * - pressure convergence Jacobi sweep
 * - small-cell GPU RHS dual-mode diagnostic
 * - optional quality × face-aperture matrix
 *
 * Usage:
 *   node scripts/run-volume-diagnostics-browser.mjs --url http://127.0.0.1:4180
 *   node scripts/run-volume-diagnostics-browser.mjs --qualities safe,balanced,reference
 *   node scripts/run-volume-diagnostics-browser.mjs \
 *     --qualities safe,balanced \
 *     --apertures sdf,geometric-supersampled,geometric-contour,geometric-cutcell
 *
 * Does not claim Windows/NVIDIA gate completion.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const ALLOWED_APERTURES = new Set([
  'sdf',
  'geometric-supersampled',
  'geometric-contour',
  'geometric-cutcell',
]);

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const qualities = String(arg('qualities', 'safe,balanced'))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const apertures = String(arg('apertures', 'sdf'))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
for (const mode of apertures) {
  if (!ALLOWED_APERTURES.has(mode)) {
    throw new Error(`Mode d’aperture inconnu: ${mode}`);
  }
}
const warmupSeconds = Math.max(0, Number(arg('warmup', '3')) || 0);
const headless = process.argv.includes('--headless');
const outDir = resolve(
  arg('out', `validation-artifacts/macos-m4-volume-diagnostics-${new Date().toISOString().slice(0, 10)}`),
);

await mkdir(outDir, { recursive: true });
const runStamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const consoleLines = [];
const items = [];
let hardFailure = false;

function cellKey(quality, aperture) {
  return `${quality}__${aperture}`;
}

function sanitizeToken(value) {
  return String(value).replaceAll(/[^a-zA-Z0-9._-]+/g, '-');
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (consoleLines.length < 200) {
      consoleLines.push(`[${message.type()}] ${message.text().slice(0, 400)}`);
    }
  });
  page.on('pageerror', (error) => {
    consoleLines.push(`[pageerror] ${error.message}`);
  });

  console.log(`[volume-diag] open ${baseUrl}`);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });

  const readiness = await page.evaluate(async () => {
    const started = performance.now();
    while (performance.now() - started < 120_000) {
      const api = window.__FLAME_LAB_TEST_API__;
      if (api) {
        try {
          const state = await api.waitUntilReady(4_000);
          if (state?.status?.phase === 'ready' && state.backend === 'volume3d') {
            return { ok: true, quality: state.quality };
          }
        } catch {
          // keep polling
        }
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    return { ok: false };
  });
  if (!readiness.ok) {
    throw new Error('Flame Lab n’est pas devenu ready.');
  }
  console.log('[volume-diag] ready', readiness);
  console.log(`[volume-diag] matrix qualities=${qualities.join(',')} apertures=${apertures.join(',')}`);

  for (const quality of qualities) {
    for (const aperture of apertures) {
      const key = cellKey(quality, aperture);
      console.log(`[volume-diag] cell=${key}`);
      let result;
      try {
        result = await page.evaluate(async ({ requestedQuality, requestedAperture, warmup }) => {
          const api = window.__FLAME_LAB_TEST_API__;
          try {
            if (typeof api.setQuality === 'function') {
              await api.setQuality(requestedQuality);
            }
            // Quality remount tears down the viewport; wait until the new engine is ready.
            await api.waitUntilReady(120_000);
            await new Promise((resolveWait) => setTimeout(resolveWait, 150));
            await api.waitUntilReady(120_000);

            let apertureInfo = null;
            if (typeof api.setFaceApertureMode === 'function') {
              apertureInfo = await api.setFaceApertureMode(requestedAperture);
            } else if (requestedAperture !== 'sdf') {
              throw new Error('setFaceApertureMode manquant (rebuild requis).');
            }
            await api.waitUntilReady(120_000);

            if (typeof api.prepareCollisionDiagnostics !== 'function') {
              throw new Error('prepareCollisionDiagnostics manquant (rebuild requis).');
            }
            const prepared = await api.prepareCollisionDiagnostics({
              warmupSeconds: warmup,
              enableEmission: true,
            });
            const collisionStatus = prepared?.preparedCollision?.collisionStatus
              ?? prepared?.collisionStatus
              ?? prepared?.metrics?.collisionStatus;
            if (collisionStatus && collisionStatus !== 'ready') {
              throw new Error(`Collision status after prepare: ${collisionStatus}`);
            }

            const cacheBefore = typeof api.getCollisionCacheStatus === 'function'
              ? api.getCollisionCacheStatus()
              : null;
            // Smoke rebuild once per quality on the default aperture cell only —
            // avoids thrashing geometric rebuilds on every aperture cell.
            let rigidRebuild = null;
            if (
              requestedAperture === 'sdf'
              && typeof api.rebuildCollisionForRigidReference === 'function'
            ) {
              rigidRebuild = await api.rebuildCollisionForRigidReference({
                reason: 'volume-diagnostics rigid-reference smoke',
              });
            }
            const cache = typeof api.getCollisionCacheStatus === 'function'
              ? api.getCollisionCacheStatus()
              : null;
            const env = typeof api.getEnvironmentSnapshot === 'function'
              ? api.getEnvironmentSnapshot()
              : null;

            await new Promise((resolveWait) => setTimeout(resolveWait, 100));
            const pressure = await api.runPressureConvergenceDiagnostic([2, 4, 6, 8, 12, 16]);
            const rhs = await api.runSmallCellGpuRhsDiagnostic();
            const debug = typeof api.dumpDebugSnapshot === 'function' ? api.dumpDebugSnapshot() : null;
            const pressureRawL2 = pressure?.rawRhs?.l2 ?? pressure?.rawRhs?.l1 ?? 0;
            const rhsRawL2 = rhs?.rawRhs?.l2 ?? rhs?.rawRhs?.l1 ?? 0;
            const fixtureExercised = Number(pressureRawL2) > 1e-6 || Number(rhsRawL2) > 1e-6;
            const first = pressure.samples?.[0]?.residual?.allFluidCells?.l2 ?? null;
            const last = pressure.samples?.at(-1)?.residual?.allFluidCells?.l2 ?? null;
            const residualReduction = Number.isFinite(first) && Number.isFinite(last) && first > 1e-12
              ? (first - last) / first
              : null;

            return {
              ok: true,
              prepared: prepared?.preparedCollision ?? prepared ?? null,
              apertureInfo,
              cacheBefore,
              cache,
              rigidRebuild,
              fixtureExercised,
              residualReduction,
              env,
              debug,
              pressure: {
                method: pressure.method,
                recommendationMethod: pressure.recommendationMethod,
                quality: pressure.quality,
                recommendedIterations: pressure.recommendedIterations,
                residualFloor: pressure.residualFloor,
                rawRhsL2: pressure?.rawRhs?.l2 ?? null,
                rawRhsLInf: pressure?.rawRhs?.lInf ?? null,
                faceApertureRequestedMode: pressure.faceApertureRequestedMode ?? null,
                faceApertureActiveMode: pressure.faceApertureActiveMode ?? null,
                faceApertureMethod: pressure.faceApertureMethod ?? null,
                samples: (pressure.samples ?? []).map((sample) => ({
                  iterations: sample.iterations,
                  residualL2: sample.residual?.allFluidCells?.l2,
                  residualLInf: sample.residual?.allFluidCells?.lInf,
                  residualL2RatioFromFirst: sample.residualL2RatioFromFirst,
                  cpuMilliseconds: sample.cpuMilliseconds,
                })),
                warnings: pressure.warnings ?? [],
                timings: pressure.timings ?? null,
                readback: pressure.readback ?? null,
                interpretation: pressure.interpretation ?? null,
                full: pressure,
              },
              rhs: {
                method: rhs.method,
                quality: rhs.quality,
                smallCellCount: rhs.smallCellCount,
                clampConservation: rhs.clamp?.gpuRelativeConservationError,
                redistributedConservation: rhs.redistributed?.gpuRelativeConservationError,
                clampMirrorL1: rhs.clamp?.gpuVsCpuMirror?.relativeL1Error,
                redistributedMirrorL1: rhs.redistributed?.gpuVsCpuMirror?.relativeL1Error,
                residualL2Ratio: rhs.redistributedVsClamp?.pressureResidualL2Ratio,
                residualLInfRatio: rhs.redistributedVsClamp?.pressureResidualLInfRatio,
                rawRhsL2: rhs?.rawRhs?.l2 ?? null,
                rawRhsLInf: rhs?.rawRhs?.lInf ?? null,
                faceApertureRequestedMode: rhs.faceApertureRequestedMode ?? null,
                faceApertureActiveMode: rhs.faceApertureActiveMode ?? null,
                faceApertureMethod: rhs.faceApertureMethod ?? null,
                warnings: rhs.warnings ?? [],
                timings: rhs.timings ?? null,
                readback: rhs.readback ?? null,
                interpretation: rhs.interpretation ?? null,
                full: rhs,
              },
            };
          } catch (error) {
            return {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
              state: api?.getState?.() ?? null,
            };
          }
        }, {
          requestedQuality: quality,
          requestedAperture: aperture,
          warmup: warmupSeconds,
        });
      } catch (error) {
        result = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }

      const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      const fileToken = sanitizeToken(key);
      if (!result.ok) {
        hardFailure = true;
        await writeFile(
          join(outDir, `failure-${fileToken}-${stamp}.json`),
          `${JSON.stringify(result, null, 2)}\n`,
        );
        items.push({ quality, aperture, ok: false, error: result.error });
        console.error(`[volume-diag] failed ${key}:`, result.error);
        continue;
      }

      await writeFile(
        join(outDir, `pressure-${fileToken}-${stamp}.json`),
        `${JSON.stringify(result.pressure.full, null, 2)}\n`,
      );
      await writeFile(
        join(outDir, `rhs-${fileToken}-${stamp}.json`),
        `${JSON.stringify(result.rhs.full, null, 2)}\n`,
      );
      if (result.env) {
        await writeFile(
          join(outDir, `env-${fileToken}.json`),
          `${JSON.stringify(result.env, null, 2)}\n`,
        );
      }
      if (result.debug) {
        await writeFile(
          join(outDir, `agent-debug-${fileToken}-${stamp}.json`),
          `${JSON.stringify(result.debug, null, 2)}\n`,
        );
      }

      const firstPressure = result.pressure.samples?.[0];
      const lastPressure = result.pressure.samples?.[result.pressure.samples.length - 1];
      const fixtureExercised = Boolean(result.fixtureExercised);
      if (!fixtureExercised) {
        hardFailure = true;
        console.error(
          `[volume-diag] ${key}: aggressive fixture failed — raw RHS still near zero `
          + `(pressure L2=${result.pressure.rawRhsL2}, rhs L2=${result.rhs.rawRhsL2}).`,
        );
      }

      const activeMode = result.pressure.faceApertureActiveMode
        ?? result.rhs.faceApertureActiveMode
        ?? result.apertureInfo?.faceApertureActiveMode
        ?? null;
      const requestedMode = result.pressure.faceApertureRequestedMode
        ?? result.rhs.faceApertureRequestedMode
        ?? aperture;
      const fallbackApplied = Boolean(
        result.apertureInfo?.faceApertureFallbackApplied
        || (activeMode && requestedMode && activeMode !== requestedMode),
      );

      const summary = {
        quality,
        aperture,
        ok: fixtureExercised,
        fixtureExercised,
        residualReduction: result.residualReduction,
        apertureRequested: requestedMode,
        apertureActive: activeMode,
        apertureMethod: result.pressure.faceApertureMethod
          ?? result.rhs.faceApertureMethod
          ?? result.apertureInfo?.faceApertureMethod
          ?? null,
        apertureFallbackApplied: fallbackApplied,
        apertureFallbackReason: result.apertureInfo?.faceApertureFallbackReason ?? null,
        prepared: result.prepared,
        cacheBefore: result.cacheBefore ?? null,
        cache: result.cache,
        rigidRebuild: result.rigidRebuild
          ? {
            method: result.rigidRebuild.method ?? null,
            reason: result.rigidRebuild.reason ?? null,
            referenceCaptured: result.rigidRebuild.referenceCaptured ?? null,
            collisionStatus: result.rigidRebuild.cache?.collisionStatus
              ?? result.cache?.collisionStatus
              ?? null,
            signatureIgnoresRigidPose: result.rigidRebuild.cache?.rigid?.signatureIgnoresRigidPose
              ?? result.cache?.rigid?.signatureIgnoresRigidPose
              ?? null,
          }
          : null,
        pressure: {
          recommendedIterations: result.pressure.recommendedIterations,
          residualFloorL2: result.pressure.residualFloor?.l2 ?? null,
          residualFloorLInf: result.pressure.residualFloor?.lInf ?? null,
          firstResidualL2: firstPressure?.residualL2 ?? null,
          lastResidualL2: lastPressure?.residualL2 ?? null,
          rawRhsL2: result.pressure.rawRhsL2 ?? result.pressure.full?.rawRhs?.l2 ?? null,
          rawRhsLInf: result.pressure.rawRhsLInf ?? result.pressure.full?.rawRhs?.lInf ?? null,
          samples: result.pressure.samples,
          warnings: result.pressure.warnings,
          nearZeroRhs: (result.pressure.warnings ?? []).some((w) => /presque nul/i.test(w)),
          totalCpuMilliseconds: result.pressure.timings?.totalCpuMilliseconds ?? null,
          cost: result.pressure.timings
            ? {
              seedCpuMilliseconds: result.pressure.timings.seedCpuMilliseconds ?? null,
              setupCpuMilliseconds: result.pressure.timings.setupCpuMilliseconds ?? null,
              pressurePathCpuMilliseconds: result.pressure.timings.pressurePathCpuMilliseconds ?? null,
              saveRestoreCpuMilliseconds: result.pressure.timings.saveRestoreCpuMilliseconds ?? null,
              readbackCpuMilliseconds: result.pressure.timings.readbackCpuMilliseconds ?? null,
              computeDispatchCount: result.pressure.timings.computeDispatchCount ?? null,
              jacobiDispatchCount: result.pressure.timings.jacobiDispatchCount ?? null,
              readbackCount: result.pressure.timings.readbackCount ?? null,
              readbackByteLength: result.pressure.full?.readback?.byteLength ?? null,
              divergenceSplitDispatchCount:
                result.pressure.timings.divergenceSplitDispatchCount ?? 2,
            }
            : null,
        },
        rhs: {
          smallCellCount: result.rhs.smallCellCount,
          clampConservation: result.rhs.clampConservation,
          redistributedConservation: result.rhs.redistributedConservation,
          clampMirrorL1: result.rhs.clampMirrorL1,
          redistributedMirrorL1: result.rhs.redistributedMirrorL1,
          residualL2Ratio: result.rhs.residualL2Ratio,
          residualLInfRatio: result.rhs.residualLInfRatio,
          rawRhsL2: result.rhs.rawRhsL2 ?? result.rhs.full?.rawRhs?.l2 ?? null,
          rawRhsLInf: result.rhs.rawRhsLInf ?? result.rhs.full?.rawRhs?.lInf ?? null,
          warnings: result.rhs.warnings,
          nearZeroRhs: (result.rhs.warnings ?? []).some((w) => /presque nul/i.test(w)),
          totalCpuMilliseconds: result.rhs.timings?.totalCpuMilliseconds ?? null,
          cost: result.rhs.timings
            ? {
              seedCpuMilliseconds: result.rhs.timings.seedCpuMilliseconds ?? null,
              clampPathCpuMilliseconds: result.rhs.timings.clampPathCpuMilliseconds ?? null,
              redistributedPathCpuMilliseconds:
                result.rhs.timings.redistributedPathCpuMilliseconds ?? null,
              saveRestoreCpuMilliseconds: result.rhs.timings.saveRestoreCpuMilliseconds ?? null,
              readbackCpuMilliseconds: result.rhs.timings.readbackCpuMilliseconds ?? null,
              clampComputeDispatchCount: result.rhs.timings.clampComputeDispatchCount ?? null,
              redistributedComputeDispatchCount:
                result.rhs.timings.redistributedComputeDispatchCount ?? null,
              readbackCount: result.rhs.timings.readbackCount ?? null,
              readbackByteLength: result.rhs.full?.readback?.byteLength ?? null,
              redistributeVsClampExtraPathCpuMilliseconds:
                result.rhs.timings.redistributeVsClampExtraPathCpuMilliseconds ?? null,
              productionDivergenceDispatchCount:
                result.rhs.timings.productionDivergenceDispatchCount ?? 2,
            }
            : null,
        },
      };
      items.push(summary);
      await writeFile(
        join(outDir, `summary-${fileToken}-${stamp}.json`),
        `${JSON.stringify(summary, null, 2)}\n`,
      );

      console.log(
        `[volume-diag] ${key} fixture=${fixtureExercised ? 'ok' : 'FAIL'}`
        + ` aperture=${requestedMode}→${activeMode ?? '?'}${fallbackApplied ? ' (fallback)' : ''}`
        + ` rec=${summary.pressure.recommendedIterations}`
        + ` firstL2=${Number(summary.pressure.firstResidualL2).toExponential?.(3)}`
        + ` lastL2=${Number(summary.pressure.lastResidualL2).toExponential?.(3)}`
        + ` reduce=${summary.residualReduction == null ? 'n/a' : `${(summary.residualReduction * 100).toFixed(1)}%`}`
        + ` rawL2=${Number(summary.rhs.rawRhsL2).toExponential?.(3)}`
        + ` cells=${summary.rhs.smallCellCount}`
        + ` consR=${Number(summary.rhs.redistributedConservation).toExponential?.(3)}`
        + ` mirrorR=${Number(summary.rhs.redistributedMirrorL1).toExponential?.(3)}`
        + ` pCost=${Number(summary.pressure.totalCpuMilliseconds).toFixed?.(0)}ms`
        + `(rb ${Number(summary.pressure.cost?.readbackCpuMilliseconds ?? 0).toFixed?.(0)}ms)`
        + ` rhsCost=${Number(summary.rhs.totalCpuMilliseconds).toFixed?.(0)}ms`
        + `(Δredis ${Number(summary.rhs.cost?.redistributeVsClampExtraPathCpuMilliseconds ?? 0).toFixed?.(1)}ms)`,
      );
    }
  }
} finally {
  await browser.close().catch(() => undefined);
}

await writeFile(join(outDir, `console-${runStamp}.json`), `${JSON.stringify(consoleLines, null, 2)}\n`);

const matrix = {
  schemaVersion: 1,
  method: 'macos-m4-volume-diagnostics-matrix-v2',
  generatedAt: new Date().toISOString(),
  qualities,
  apertures,
  hardFailure,
  items: items.map((item) => {
    if (!item.ok && !item.fixtureExercised) {
      return {
        quality: item.quality,
        aperture: item.aperture ?? null,
        ok: false,
        error: item.error ?? 'aggressive diagnostic fixture left raw RHS near zero',
        fixtureExercised: false,
      };
    }
    if (!item.ok) return item;
    const { pressure, rhs, quality, aperture, fixtureExercised, residualReduction } = item;
    return {
      quality,
      aperture,
      ok: true,
      fixtureExercised: Boolean(fixtureExercised),
      residualReduction,
      apertureRequested: item.apertureRequested ?? aperture,
      apertureActive: item.apertureActive ?? null,
      apertureMethod: item.apertureMethod ?? null,
      apertureFallbackApplied: item.apertureFallbackApplied ?? false,
      rigidRebuildMethod: item.rigidRebuild?.method ?? null,
      pressure: {
        recommendedIterations: pressure.recommendedIterations,
        residualFloorL2: pressure.residualFloorL2,
        residualFloorLInf: pressure.residualFloorLInf,
        firstResidualL2: pressure.firstResidualL2,
        lastResidualL2: pressure.lastResidualL2,
        rawRhsL2: pressure.rawRhsL2 ?? null,
        sampleCount: pressure.samples?.length ?? 0,
        totalCpuMilliseconds: pressure.totalCpuMilliseconds ?? null,
        cost: pressure.cost ?? null,
        warnings: pressure.warnings,
      },
      rhs: {
        smallCellCount: rhs.smallCellCount,
        clampConservation: rhs.clampConservation,
        redistributedConservation: rhs.redistributedConservation,
        clampMirrorL1: rhs.clampMirrorL1,
        redistributedMirrorL1: rhs.redistributedMirrorL1,
        residualL2Ratio: rhs.residualL2Ratio,
        residualLInfRatio: rhs.residualLInfRatio,
        rawRhsL2: rhs.rawRhsL2,
        totalCpuMilliseconds: rhs.totalCpuMilliseconds ?? null,
        cost: rhs.cost ?? null,
        warnings: rhs.warnings,
      },
    };
  }),
  interpretation: {
    userTriggeredReadbacksOnly: true,
    perFrameReadback: false,
    staticCollisionFrameRequired: true,
    aggressiveManufacturedFixture: true,
    impulseOnlyOperatorConsistentRhs: true,
    pureWriteDiagnosticPasses: true,
    singleSelectedRigidOnly: true,
    multiEmitterRigid: false,
    costBreakdownInstrumented: true,
    windowsNvidiaGate: false,
    provesTslMatchesCpuExactly: false,
  },
};

await writeFile(
  join(outDir, `matrix-diagnostics-${runStamp}.json`),
  `${JSON.stringify(matrix, null, 2)}\n`,
);

const md = [
  '# Volume diagnostics (macOS local)',
  '',
  `Generated: ${matrix.generatedAt}`,
  '',
  `- Pressure: \`same-rhs-same-warm-start-jacobi-iteration-sweep-v1\``,
  `- RHS: \`dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1\``,
  `- Qualities: ${qualities.join(', ')}`,
  `- Apertures: ${apertures.join(', ')}`,
  `- Fixture: pure-write divergent velocity impulse (operator-consistent RHS; no post-raw boost overwrite)`,
  `- Static collision frame only; no per-frame readback`,
  `- Not a Windows/NVIDIA claim`,
  '',
  '## Results',
  '',
];
for (const item of items) {
  if (!item.ok) {
    md.push(`- **${item.quality}/${item.aperture ?? '?'}**: FAIL — ${item.error ?? 'unknown'}`);
    continue;
  }
  md.push(
    `- **${item.quality}/${item.aperture}**: aperture ${item.apertureRequested}→${item.apertureActive}`
    + `${item.apertureFallbackApplied ? ' (fallback)' : ''}`
    + `, rec=${item.pressure.recommendedIterations}`
    + `, firstL2=${item.pressure.firstResidualL2}`
    + `, lastL2=${item.pressure.lastResidualL2}`
    + `, reduce=${item.residualReduction == null ? 'n/a' : `${(item.residualReduction * 100).toFixed(1)}%`}`
    + `, rhs cells=${item.rhs.smallCellCount}`
    + `, rawL2=${item.rhs.rawRhsL2}`
    + `, consR=${item.rhs.redistributedConservation}`
    + `, mirrorR=${item.rhs.redistributedMirrorL1}`,
  );
}
md.push('');
await writeFile(join(outDir, 'DIAGNOSTICS.md'), `${md.join('\n')}\n`);

console.log(`[volume-diag] wrote ${outDir}`);
if (hardFailure) process.exitCode = 1;
