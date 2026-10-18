#!/usr/bin/env node
/**
 * Compare three small-cell stabilization paths on a static collision frame:
 *   1. GPU clamp (default)
 *   2. GPU one-ring RHS gather (redistribute-rhs) + one-ring CPU mirror
 *   3. CPU Weighted State Redistribution oracle (overlapping neighborhoods)
 *
 * Honesty:
 * - (1)+(2) share the same live velocityB / manufactured impulse RHS fixture
 * - (3) uses a manufactured zero-sum RHS on the same packed aperture geometry
 * - methods are intentionally distinct; this is NOT field-parity proof
 * - user-triggered readbacks only; no Windows/NVIDIA claim
 *
 * Usage:
 *   node scripts/run-small-cell-tri-compare-browser.mjs --url http://127.0.0.1:4180
 *   node scripts/run-small-cell-tri-compare-browser.mjs --qualities safe,balanced
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const qualities = String(arg('qualities', 'safe,balanced'))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const warmupSeconds = Math.max(0, Number(arg('warmup', '2')) || 0);
const headless = process.argv.includes('--headless');
const outDir = resolve(
  arg('out', `validation-artifacts/macos-m4-small-cell-tri-compare-${new Date().toISOString().slice(0, 10)}`),
);

await mkdir(outDir, { recursive: true });
const runStamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const consoleLines = [];
const items = [];
let hardFailure = false;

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

  console.log(`[tri-compare] open ${baseUrl}`);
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
  if (!readiness.ok) throw new Error('Flame Lab n’est pas devenu ready.');
  console.log('[tri-compare] ready', readiness);

  for (const quality of qualities) {
    console.log(`[tri-compare] quality=${quality}`);
    let result;
    try {
      result = await page.evaluate(async ({ requestedQuality, warmup }) => {
        const api = window.__FLAME_LAB_TEST_API__;
        try {
          if (typeof api.setQuality === 'function') {
            await api.setQuality(requestedQuality);
          }
          await api.waitUntilReady(120_000);
          await new Promise((resolveWait) => setTimeout(resolveWait, 150));
          await api.waitUntilReady(120_000);

          if (typeof api.setFaceApertureMode === 'function') {
            await api.setFaceApertureMode('sdf');
          }
          await api.waitUntilReady(120_000);

          if (typeof api.prepareCollisionDiagnostics !== 'function') {
            throw new Error('prepareCollisionDiagnostics manquant.');
          }
          const prepared = await api.prepareCollisionDiagnostics({
            warmupSeconds: warmup,
            enableEmission: true,
          });
          await api.waitUntilReady(120_000);

          if (typeof api.runSmallCellGpuRhsDiagnostic !== 'function') {
            throw new Error('runSmallCellGpuRhsDiagnostic manquant.');
          }
          const gpu = await api.runSmallCellGpuRhsDiagnostic();
          // React busy flags clear on the next paint; poll waitUntilReady + short settle.
          await api.waitUntilReady(120_000);
          await new Promise((resolveWait) => setTimeout(resolveWait, 100));
          await api.waitUntilReady(120_000);

          if (typeof api.runSmallCellConservationStudy !== 'function') {
            throw new Error('runSmallCellConservationStudy manquant.');
          }
          // Fluid-resampled grid matches GPU RHS small-cell counts (linear RGBA8 upsample).
          const oracle = await api.runSmallCellConservationStudy({ grid: 'fluid-resampled' });
          await api.waitUntilReady(120_000);
          await new Promise((resolveWait) => setTimeout(resolveWait, 100));
          await api.waitUntilReady(120_000);
          // Optional collision-native baseline for structural comparison.
          const oracleCollision = await api.runSmallCellConservationStudy({ grid: 'collision' });
          await api.waitUntilReady(120_000);
          const debug = typeof api.dumpDebugSnapshot === 'function'
            ? api.dumpDebugSnapshot()
            : null;

          const env = typeof api.getEnvironmentSnapshot === 'function'
            ? api.getEnvironmentSnapshot()
            : null;

          return {
            ok: true,
            prepared: prepared?.preparedCollision ?? prepared ?? null,
            env,
            debug,
            gpu,
            oracle,
            oracleCollision,
          };
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            state: api?.getState?.() ?? null,
          };
        }
      }, { requestedQuality: quality, warmup: warmupSeconds });
    } catch (error) {
      result = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
    if (!result.ok) {
      hardFailure = true;
      await writeFile(
        join(outDir, `failure-${quality}-${stamp}.json`),
        `${JSON.stringify(result, null, 2)}\n`,
      );
      items.push({ quality, ok: false, error: result.error });
      console.error(`[tri-compare] failed ${quality}:`, result.error);
      continue;
    }

    await writeFile(
      join(outDir, `gpu-rhs-${quality}-${stamp}.json`),
      `${JSON.stringify(result.gpu, null, 2)}\n`,
    );
    await writeFile(
      join(outDir, `oracle-wsr-fluid-${quality}-${stamp}.json`),
      `${JSON.stringify(result.oracle, null, 2)}\n`,
    );
    if (result.oracleCollision) {
      await writeFile(
        join(outDir, `oracle-wsr-collision-${quality}-${stamp}.json`),
        `${JSON.stringify(result.oracleCollision, null, 2)}\n`,
      );
    }
    if (result.env) {
      await writeFile(join(outDir, `env-${quality}.json`), `${JSON.stringify(result.env, null, 2)}\n`);
    }
    if (result.debug) {
      await writeFile(
        join(outDir, `agent-debug-${quality}-${stamp}.json`),
        `${JSON.stringify(result.debug, null, 2)}\n`,
      );
    }

    const gpu = result.gpu;
    const oracle = result.oracle;
    const oracleCollision = result.oracleCollision ?? null;
    const comparison = {
      schemaVersion: 2,
      method: 'clamp-vs-one-ring-gather-vs-wsr-oracle-v2',
      generatedAt: new Date().toISOString(),
      quality,
      collisionRevision: gpu.collisionRevision ?? oracle.collisionRevision ?? null,
      faceApertureRequestedMode: gpu.faceApertureRequestedMode
        ?? oracle.faceApertureRequestedMode
        ?? null,
      faceApertureActiveMode: gpu.faceApertureActiveMode
        ?? oracle.faceApertureActiveMode
        ?? null,
      faceApertureMethod: gpu.faceApertureMethod ?? oracle.faceApertureMethod ?? null,
      prepared: result.prepared,
      paths: {
        gpuClamp: {
          method: 'clamp',
          role: 'production-default',
          sourceField: 'velocityB-preprojection + diagnostic-velocity-impulse',
          relativeConservationError: gpu.clamp?.gpuRelativeConservationError ?? null,
          absoluteConservationError: gpu.clamp?.gpuAbsoluteConservationError ?? null,
          residualL2: gpu.clamp?.pressureResidual?.allFluidCells?.l2 ?? null,
          residualLInf: gpu.clamp?.pressureResidual?.allFluidCells?.lInf ?? null,
          smallCellResidualL2: gpu.clamp?.pressureResidual?.smallFluidCells?.l2 ?? null,
          gpuVsOneRingMirrorL1: gpu.clamp?.gpuVsCpuMirror?.relativeL1Error ?? null,
        },
        gpuOneRingGather: {
          method: gpu.redistributionMethod ?? 'open-face-weighted-pressure-rhs-gather-v1',
          role: 'experimental-opt-in-gpu',
          sourceField: 'same velocityB as clamp path',
          relativeConservationError: gpu.redistributed?.gpuRelativeConservationError ?? null,
          absoluteConservationError: gpu.redistributed?.gpuAbsoluteConservationError ?? null,
          residualL2: gpu.redistributed?.pressureResidual?.allFluidCells?.l2 ?? null,
          residualLInf: gpu.redistributed?.pressureResidual?.allFluidCells?.lInf ?? null,
          smallCellResidualL2: gpu.redistributed?.pressureResidual?.smallFluidCells?.l2 ?? null,
          gpuVsOneRingMirrorL1: gpu.redistributed?.gpuVsCpuMirror?.relativeL1Error ?? null,
          vsClampResidualL2Ratio: gpu.redistributedVsClamp?.pressureResidualL2Ratio ?? null,
          vsClampExtensiveRhsRelativeL1:
            gpu.redistributedVsClamp?.extensiveRhsDifference?.relativeL1Error ?? null,
          vsClampChangedSampleCount:
            gpu.redistributedVsClamp?.extensiveRhsDifference?.changedSampleCount ?? null,
        },
        cpuWsrOracleFluid: {
          method: oracle.method ?? 'equal-ownership-weighted-state-redistribution-v1',
          neighborhoodMethod: oracle.neighborhoodMethod
            ?? 'open-face-priority-overlapping-neighborhood-v1',
          role: 'user-triggered-cpu-oracle-on-fluid-resample',
          gridMode: oracle.gridMode ?? 'fluid-resampled',
          sourceField: 'manufactured zero-sum RHS on fluid-grid linear resample of packed apertures',
          smallCellCount: oracle.neighborhoods?.smallCellCount ?? null,
          unresolvedSmallCellCount: oracle.neighborhoods?.unresolvedSmallCellCount ?? null,
          maximumOverlapCount: oracle.neighborhoods?.maximumOverlapCount ?? null,
          clampRelativeMassError: oracle.manufacturedCase?.clampRelativeMassError ?? null,
          redistributionRelativeMassError:
            oracle.manufacturedCase?.redistributionRelativeMassError ?? null,
          constantStateMaximumError: oracle.manufacturedCase?.constantStateMaximumError ?? null,
          outputWithinInputBounds: oracle.manufacturedCase?.outputWithinInputBounds ?? null,
          redistributionPeakRatio: oracle.manufacturedCase?.redistributionPeakRatio ?? null,
          elapsedMilliseconds: oracle.elapsedMilliseconds ?? null,
        },
        cpuWsrOracleCollision: oracleCollision
          ? {
            gridMode: oracleCollision.gridMode ?? 'collision',
            smallCellCount: oracleCollision.neighborhoods?.smallCellCount ?? null,
            redistributionRelativeMassError:
              oracleCollision.manufacturedCase?.redistributionRelativeMassError ?? null,
            constantStateMaximumError:
              oracleCollision.manufacturedCase?.constantStateMaximumError ?? null,
            maximumOverlapCount: oracleCollision.neighborhoods?.maximumOverlapCount ?? null,
          }
          : null,
      },
      grids: {
        simulationDimensions: gpu.simulationDimensions ?? null,
        collisionDimensions: gpu.collisionDimensions ?? oracle.collisionDimensions ?? null,
        oracleFluidDimensions: oracle.sourceDimensions ?? oracle.dimensions ?? null,
        oracleCollisionDimensions: oracleCollision?.sourceDimensions
          ?? oracleCollision?.dimensions
          ?? null,
        gridMismatch:
          JSON.stringify(gpu.simulationDimensions ?? null)
          !== JSON.stringify(gpu.collisionDimensions ?? null),
      },
      counts: {
        gpuSmallCellCount: gpu.smallCellCount ?? null,
        oracleFluidSmallCellCount: oracle.neighborhoods?.smallCellCount ?? null,
        oracleCollisionSmallCellCount: oracleCollision?.neighborhoods?.smallCellCount ?? null,
        oracleFluidCellCount: oracle.neighborhoods?.fluidCellCount ?? null,
        gpuRawRhsL2: gpu.rawRhs?.l2 ?? null,
        gpuRawRhsLInf: gpu.rawRhs?.lInf ?? null,
        // Back-compat aliases used by older readers.
        oracleSmallCellCount: oracle.neighborhoods?.smallCellCount ?? null,
      },
      timings: {
        gpuTotalCpuMilliseconds: gpu.timings?.totalCpuMilliseconds ?? null,
        gpuClampPathCpuMilliseconds: gpu.timings?.clampPathCpuMilliseconds ?? null,
        gpuRedistributedPathCpuMilliseconds: gpu.timings?.redistributedPathCpuMilliseconds ?? null,
        gpuReadbackCpuMilliseconds: gpu.timings?.readbackCpuMilliseconds ?? null,
        oracleFluidElapsedMilliseconds: oracle.elapsedMilliseconds ?? null,
        oracleCollisionElapsedMilliseconds: oracleCollision?.elapsedMilliseconds ?? null,
      },
      agentDebugHints: result.debug?.hints ?? null,
      warnings: [
        ...(gpu.warnings ?? []),
        ...(oracle.warnings ?? []).map((w) => `oracle-fluid: ${w}`),
        ...((oracleCollision?.warnings ?? []).map((w) => `oracle-collision: ${w}`)),
      ],
      interpretation: {
        samePackedApertureGeometry: true,
        sameLiveVelocityFieldForGpuPaths: true,
        oracleUsesManufacturedRhsNotLiveVelocity: true,
        primaryOracleGrid: 'fluid-resampled',
        collisionOracleIsStructuralBaseline: true,
        oneRingGatherIsNotFullWsr: true,
        clampRemainsProductionDefault: true,
        userTriggeredReadbacksOnly: true,
        perFrameReadback: false,
        provesGpuMatchesWsrOracle: false,
        provesLocalCutCellConservation: false,
        windowsNvidiaGate: false,
      },
    };

    // Soft health gates (document failures, do not invent physics success).
    const issues = [];
    const findings = [];
    if (!(Number(comparison.counts.gpuRawRhsL2) > 1e-6)) {
      issues.push('GPU fixture raw RHS near zero — gather/clamp not exercised.');
    }
    const clampCons = Number(comparison.paths.gpuClamp.relativeConservationError);
    const redisCons = Number(comparison.paths.gpuOneRingGather.relativeConservationError);
    if (Number.isFinite(clampCons) && clampCons > 5e-3) {
      issues.push(`GPU clamp conservation error high: ${clampCons}`);
    }
    if (Number.isFinite(redisCons) && redisCons > 5e-3) {
      issues.push(`GPU gather conservation error high: ${redisCons}`);
    }
    const oracleMass = Number(comparison.paths.cpuWsrOracleFluid.redistributionRelativeMassError);
    if (Number.isFinite(oracleMass) && oracleMass > 1e-6) {
      issues.push(`WSR fluid oracle mass error above 1e-6: ${oracleMass}`);
    }
    const constErr = Number(comparison.paths.cpuWsrOracleFluid.constantStateMaximumError);
    if (Number.isFinite(constErr) && constErr > 1e-9) {
      issues.push(`WSR fluid constant-state error above 1e-9: ${constErr}`);
    }
    const gpuCells = Number(comparison.counts.gpuSmallCellCount) || 0;
    const oracleFluidCells = Number(comparison.counts.oracleFluidSmallCellCount) || 0;
    const oracleCollisionCells = Number(comparison.counts.oracleCollisionSmallCellCount) || 0;
    if (oracleFluidCells === 0 && gpuCells > 0) {
      issues.push(
        `Fluid-resampled WSR still has 0 small cells while GPU reports ${gpuCells}.`,
      );
    }
    if (oracleCollisionCells === 0 && oracleFluidCells > 0) {
      findings.push(
        `Collision-grid WSR remains vacuous (0 small cells) while fluid-resampled finds ${oracleFluidCells} — `
        + 'partial cells come from linear upsample onto the fluid grid.',
      );
    }
    if (comparison.grids.gridMismatch) {
      findings.push(
        `Grid mismatch: simulation ${JSON.stringify(comparison.grids.simulationDimensions)}`
        + ` vs collision ${JSON.stringify(comparison.grids.collisionDimensions)}.`,
      );
    }
    if (
      gpuCells > 0
      && oracleFluidCells > 0
      && Math.abs(gpuCells - oracleFluidCells) / Math.max(gpuCells, oracleFluidCells) > 0.25
    ) {
      findings.push(
        `Small-cell count gap GPU=${gpuCells} vs fluid-oracle=${oracleFluidCells} `
        + '(>25 % relative) — thresholds or packing quantization may differ slightly.',
      );
    }
    comparison.ok = issues.length === 0;
    comparison.issues = issues;
    comparison.findings = findings;
    comparison.oracleVacuous = oracleFluidCells === 0;
    comparison.oracleCollisionVacuous = oracleCollisionCells === 0;
    if (!comparison.ok) hardFailure = true;

    items.push(comparison);
    await writeFile(
      join(outDir, `compare-${quality}-${stamp}.json`),
      `${JSON.stringify(comparison, null, 2)}\n`,
    );

    console.log(
      `[tri-compare] ${quality} ok=${comparison.ok}`
      + ` gpuCells=${comparison.counts.gpuSmallCellCount}`
      + ` oracleFluid=${comparison.counts.oracleFluidSmallCellCount}`
      + ` oracleCol=${comparison.counts.oracleCollisionSmallCellCount}`
      + ` vacuousFluid=${comparison.oracleVacuous}`
      + ` sim=${JSON.stringify(comparison.grids.simulationDimensions)}`
      + ` col=${JSON.stringify(comparison.grids.collisionDimensions)}`
      + ` clampCons=${Number(comparison.paths.gpuClamp.relativeConservationError).toExponential?.(3)}`
      + ` gatherCons=${Number(comparison.paths.gpuOneRingGather.relativeConservationError).toExponential?.(3)}`
      + ` mirrorR=${Number(comparison.paths.gpuOneRingGather.gpuVsOneRingMirrorL1).toExponential?.(3)}`
      + ` oracleMass=${Number(comparison.paths.cpuWsrOracleFluid.redistributionRelativeMassError).toExponential?.(3)}`
      + ` constErr=${Number(comparison.paths.cpuWsrOracleFluid.constantStateMaximumError).toExponential?.(3)}`
      + ` overlapMax=${comparison.paths.cpuWsrOracleFluid.maximumOverlapCount}`
      + (issues.length ? ` issues=${issues.length}` : '')
      + (findings.length ? ` findings=${findings.length}` : ''),
    );
  }
} finally {
  await browser.close().catch(() => undefined);
}

await writeFile(join(outDir, `console-${runStamp}.json`), `${JSON.stringify(consoleLines, null, 2)}\n`);

const matrix = {
  schemaVersion: 1,
  method: 'macos-m4-small-cell-tri-compare-matrix-v1',
  generatedAt: new Date().toISOString(),
  qualities,
  hardFailure,
  items: items.map((item) => {
    if (!item.ok && item.error) {
      return { quality: item.quality, ok: false, error: item.error };
    }
    return {
      quality: item.quality,
      ok: item.ok,
      oracleVacuous: item.oracleVacuous ?? false,
      oracleCollisionVacuous: item.oracleCollisionVacuous ?? false,
      issues: item.issues ?? [],
      findings: item.findings ?? [],
      grids: item.grids ?? null,
      counts: item.counts,
      gpuClamp: item.paths?.gpuClamp ?? null,
      gpuOneRingGather: item.paths?.gpuOneRingGather ?? null,
      cpuWsrOracleFluid: item.paths?.cpuWsrOracleFluid ?? null,
      cpuWsrOracleCollision: item.paths?.cpuWsrOracleCollision ?? null,
      timings: item.timings ?? null,
      agentDebugHints: item.agentDebugHints ?? null,
    };
  }),
  interpretation: {
    userTriggeredReadbacksOnly: true,
    perFrameReadback: false,
    oneRingGatherIsNotFullWsr: true,
    oracleUsesManufacturedRhs: true,
    primaryOracleGrid: 'fluid-resampled',
    collisionOracleIsStructuralBaseline: true,
    clampRemainsProductionDefault: true,
    windowsNvidiaGate: false,
    provesGpuMatchesWsrOracle: false,
  },
};

await writeFile(
  join(outDir, `matrix-tri-compare-${runStamp}.json`),
  `${JSON.stringify(matrix, null, 2)}\n`,
);

const md = [
  '# Small-cell tri-compare (macOS local)',
  '',
  `Generated: ${matrix.generatedAt}`,
  '',
  '## Methods',
  '',
  '| Path | Method id | Field | Role |',
  '|---|---|---|---|',
  '| GPU clamp | `clamp` | live velocityB + impulse fixture | production default |',
  '| GPU one-ring gather | `open-face-weighted-pressure-rhs-gather-v1` | same live RHS | experimental opt-in |',
  '| CPU WSR oracle (fluid) | `equal-ownership-…` on fluid-resampled RGBA8 | manufactured zero-sum RHS | primary oracle |',
  '| CPU WSR oracle (collision) | same on collision-native pack | manufactured zero-sum RHS | structural baseline |',
  '',
  '- GPU clamp and gather share the **same live fixture RHS**',
  '- Primary WSR oracle uses **fluid-grid linear resample** (matches GPU small-cell counting)',
  '- Collision-native oracle often remains vacuous (0 small cells) on SDF packed fields',
  '- One-ring gather ≠ full overlapping-neighborhood WSR; not a cell-wise GPU↔oracle parity claim',
  '- Not a Windows/NVIDIA claim',
  '',
  '## Results',
  '',
];
for (const item of items) {
  if (item.error) {
    md.push(`- **${item.quality}**: FAIL — ${item.error}`);
    continue;
  }
  md.push(
    `- **${item.quality}** ok=${item.ok}`
    + `, oracleFluidVacuous=${item.oracleVacuous}`
    + `, oracleCollisionVacuous=${item.oracleCollisionVacuous}`
    + `: gpuCells=${item.counts.gpuSmallCellCount}`
    + `, oracleFluid=${item.counts.oracleFluidSmallCellCount}`
    + `, oracleCol=${item.counts.oracleCollisionSmallCellCount}`
    + `, sim=${JSON.stringify(item.grids?.simulationDimensions)}`
    + `, col=${JSON.stringify(item.grids?.collisionDimensions)}`
    + `, clampCons=${item.paths.gpuClamp.relativeConservationError}`
    + `, gatherCons=${item.paths.gpuOneRingGather.relativeConservationError}`
    + `, gatherMirrorL1=${item.paths.gpuOneRingGather.gpuVsOneRingMirrorL1}`
    + `, oracleMassErr=${item.paths.cpuWsrOracleFluid.redistributionRelativeMassError}`
    + `, constErr=${item.paths.cpuWsrOracleFluid.constantStateMaximumError}`
    + `, maxOverlap=${item.paths.cpuWsrOracleFluid.maximumOverlapCount}`
    + (item.issues?.length ? `, issues=${item.issues.join(' | ')}` : ''),
  );
  for (const finding of item.findings ?? []) {
    md.push(`  - finding: ${finding}`);
  }
}
md.push('');
md.push('## Structural note');
md.push('');
md.push(
  'Primary WSR oracle now runs on the **fluid-resampled** packed field so partial cells from linear '
  + 'upsample are exercised. The collision-native oracle remains as a baseline and is often vacuous.',
);
md.push('');
await writeFile(join(outDir, 'TRI_COMPARE.md'), `${md.join('\n')}\n`);

console.log(`[tri-compare] wrote ${outDir}`);
if (hardFailure) process.exitCode = 1;
