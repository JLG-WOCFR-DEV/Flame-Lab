#!/usr/bin/env node
/**
 * Offline cost analysis for volume pressure / small-cell RHS diagnostic artefacts.
 *
 * Usage:
 *   node scripts/analyze-volume-diagnostics-cost.mjs validation-artifacts/…/
 *   node scripts/analyze-volume-diagnostics-cost.mjs --dir validation-artifacts/…/
 *
 * CPU wall timings only (browser performance.now). Not GPU timestamp-query ms.
 * Does not claim Windows/NVIDIA gate completion.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const dirArgIndex = process.argv.indexOf('--dir');
const dir = resolve(
  dirArgIndex >= 0
    ? (process.argv[dirArgIndex + 1] ?? '.')
    : (process.argv[2] ?? '.'),
);

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function pick(obj, path, fallback = null) {
  let current = obj;
  for (const key of path) {
    if (current == null || typeof current !== 'object') return fallback;
    current = current[key];
  }
  return current ?? fallback;
}

async function loadJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

const entries = await readdir(dir);
const pressureFiles = entries.filter((name) => name.startsWith('pressure-') && name.endsWith('.json'));
const rhsFiles = entries.filter((name) => name.startsWith('rhs-') && name.endsWith('.json'));
const summaryFiles = entries.filter((name) => name.startsWith('summary-') && name.endsWith('.json'));

if (pressureFiles.length === 0 && rhsFiles.length === 0) {
  throw new Error(`Aucun artefact pressure-*/rhs-* dans ${dir}`);
}

const cells = new Map();

function cellKey(quality, aperture) {
  return `${quality}__${aperture ?? 'unknown'}`;
}

function ensureCell(quality, aperture) {
  const key = cellKey(quality, aperture);
  if (!cells.has(key)) {
    cells.set(key, {
      quality,
      aperture: aperture ?? null,
      pressure: null,
      rhs: null,
    });
  }
  return cells.get(key);
}

function qualityFromName(name) {
  // pressure-safe__sdf-….json or pressure-safe-….json
  const base = name.replace(/^pressure-|^rhs-|^summary-/, '').replace(/-\d{4}-\d{2}-\d{2}T.*$/, '');
  const parts = base.split('__');
  if (parts.length >= 2) {
    return { quality: parts[0], aperture: parts.slice(1).join('__') };
  }
  // legacy single-quality names
  const quality = base.split('-')[0];
  return { quality, aperture: 'sdf' };
}

for (const name of pressureFiles) {
  const report = await loadJson(join(dir, name));
  const fromName = qualityFromName(name);
  const quality = report.quality ?? fromName.quality;
  const aperture = report.faceApertureRequestedMode ?? fromName.aperture;
  const cell = ensureCell(quality, aperture);
  const timings = report.timings ?? {};
  const readback = report.readback ?? {};
  cell.pressure = {
    file: name,
    recommendedIterations: report.recommendedIterations ?? null,
    residualFloorL2: pick(report, ['residualFloor', 'l2']),
    rawRhsL2: pick(report, ['rawRhs', 'l2']),
    totalCpuMilliseconds: finite(timings.totalCpuMilliseconds),
    seedCpuMilliseconds: finite(timings.seedCpuMilliseconds),
    setupCpuMilliseconds: finite(timings.setupCpuMilliseconds),
    pressurePathCpuMilliseconds: finite(timings.pressurePathCpuMilliseconds),
    saveRestoreCpuMilliseconds: finite(timings.saveRestoreCpuMilliseconds),
    readbackCpuMilliseconds: finite(timings.readbackCpuMilliseconds),
    computeDispatchCount: finite(timings.computeDispatchCount),
    jacobiDispatchCount: finite(timings.jacobiDispatchCount),
    readbackCount: finite(timings.readbackCount, readback.textureCount ?? 0),
    readbackByteLength: finite(readback.byteLength),
    divergenceSplitDispatchCount: finite(timings.divergenceSplitDispatchCount, 2),
    sampleCount: Array.isArray(report.samples) ? report.samples.length : 0,
  };
}

for (const name of rhsFiles) {
  const report = await loadJson(join(dir, name));
  const fromName = qualityFromName(name);
  const quality = report.quality ?? fromName.quality;
  const aperture = report.faceApertureRequestedMode ?? fromName.aperture;
  const cell = ensureCell(quality, aperture);
  const timings = report.timings ?? {};
  const readback = report.readback ?? {};
  const clampPath = finite(timings.clampPathCpuMilliseconds);
  const redisPath = finite(timings.redistributedPathCpuMilliseconds);
  cell.rhs = {
    file: name,
    smallCellCount: report.smallCellCount ?? null,
    rawRhsL2: pick(report, ['rawRhs', 'l2']),
    redistributedConservation: pick(report, ['redistributed', 'gpuRelativeConservationError']),
    redistributedMirrorL1: pick(report, ['redistributed', 'gpuVsCpuMirror', 'relativeL1Error']),
    totalCpuMilliseconds: finite(timings.totalCpuMilliseconds),
    seedCpuMilliseconds: finite(timings.seedCpuMilliseconds),
    clampPathCpuMilliseconds: clampPath,
    redistributedPathCpuMilliseconds: redisPath,
    saveRestoreCpuMilliseconds: finite(timings.saveRestoreCpuMilliseconds),
    readbackCpuMilliseconds: finite(timings.readbackCpuMilliseconds),
    clampComputeDispatchCount: finite(timings.clampComputeDispatchCount),
    redistributedComputeDispatchCount: finite(timings.redistributedComputeDispatchCount),
    readbackCount: finite(timings.readbackCount, readback.textureCount ?? 0),
    readbackByteLength: finite(readback.byteLength),
    redistributeVsClampExtraPathCpuMilliseconds: finite(
      timings.redistributeVsClampExtraPathCpuMilliseconds,
      Math.max(0, redisPath - clampPath),
    ),
    productionDivergenceDispatchCount: finite(timings.productionDivergenceDispatchCount, 2),
  };
}

const items = [...cells.values()].sort((a, b) => {
  const aq = String(a.quality).localeCompare(String(b.quality));
  if (aq !== 0) return aq;
  return String(a.aperture).localeCompare(String(b.aperture));
});

const withCost = items.filter((item) => item.pressure || item.rhs);
const pressureTotals = withCost.map((item) => item.pressure?.totalCpuMilliseconds).filter((v) => v > 0);
const rhsTotals = withCost.map((item) => item.rhs?.totalCpuMilliseconds).filter((v) => v > 0);
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

const report = {
  schemaVersion: 1,
  method: 'macos-m4-volume-diagnostics-cost-analysis-v1',
  generatedAt: new Date().toISOString(),
  sourceDirectory: dir,
  summaryFileCount: summaryFiles.length,
  cellCount: withCost.length,
  aggregates: {
    pressureTotalCpuMeanMs: mean(pressureTotals),
    rhsTotalCpuMeanMs: mean(rhsTotals),
    pressureReadbackMeanMs: mean(
      withCost.map((item) => item.pressure?.readbackCpuMilliseconds).filter((v) => v > 0),
    ),
    rhsReadbackMeanMs: mean(
      withCost.map((item) => item.rhs?.readbackCpuMilliseconds).filter((v) => v > 0),
    ),
    rhsRedistributeExtraPathMeanMs: mean(
      withCost
        .map((item) => item.rhs?.redistributeVsClampExtraPathCpuMilliseconds)
        .filter((v) => v != null && Number.isFinite(v)),
    ),
  },
  items: withCost,
  interpretation: {
    cpuWallClockOnly: true,
    gpuTimestampQueryNotUsed: true,
    userTriggeredReadbacksOnly: true,
    perFrameReadback: false,
    productionDivergenceAlwaysSplitRawFinalize: true,
    redistributeDoesNotAddThirdDispatch: true,
    diagnosticDualPathRunsClampThenRedistribute: true,
    redistributeVsClampExtraIsDiagnosticDualRunDelta: true,
    windowsNvidiaGate: false,
  },
};

const outJson = join(dir, 'COST_ANALYSIS.json');
const outMd = join(dir, 'COST_ANALYSIS.md');
await writeFile(outJson, `${JSON.stringify(report, null, 2)}\n`);

const lines = [
  '# Volume diagnostics cost analysis (macOS local)',
  '',
  `Generated: ${report.generatedAt}`,
  `Source: \`${dir}\``,
  '',
  '- CPU wall-clock (`performance.now`) only — **not** GPU timestamp-query ms',
  '- Production substep always runs `divergence-raw` + `divergence-finalize` (2 dispatches)',
  '- `redistribute-rhs` does **not** add a third dispatch; it changes finalize work',
  '- Diagnostic RHS path runs clamp **then** redistribute (dual-path cost ≠ production single mode)',
  '- Not a Windows/NVIDIA claim',
  '',
  '## Aggregates',
  '',
  `- pressure total CPU mean: ${report.aggregates.pressureTotalCpuMeanMs?.toFixed?.(1) ?? 'n/a'} ms`,
  `- RHS total CPU mean: ${report.aggregates.rhsTotalCpuMeanMs?.toFixed?.(1) ?? 'n/a'} ms`,
  `- pressure readback mean: ${report.aggregates.pressureReadbackMeanMs?.toFixed?.(1) ?? 'n/a'} ms`,
  `- RHS readback mean: ${report.aggregates.rhsReadbackMeanMs?.toFixed?.(1) ?? 'n/a'} ms`,
  `- RHS redistribute-vs-clamp path delta mean: ${report.aggregates.rhsRedistributeExtraPathMeanMs?.toFixed?.(2) ?? 'n/a'} ms`,
  '',
  '## Cells',
  '',
];

for (const item of withCost) {
  const p = item.pressure;
  const r = item.rhs;
  lines.push(`### ${item.quality} / ${item.aperture}`);
  if (p) {
    lines.push(
      `- **pressure**: total ${p.totalCpuMilliseconds.toFixed(1)} ms`
      + ` · seed ${p.seedCpuMilliseconds.toFixed(1)}`
      + ` · setup ${p.setupCpuMilliseconds.toFixed(1)}`
      + ` · path ${p.pressurePathCpuMilliseconds.toFixed(1)}`
      + ` · readback ${p.readbackCpuMilliseconds.toFixed(1)} (${p.readbackCount} tex, ${(p.readbackByteLength / (1024 * 1024)).toFixed(1)} MiB)`
      + ` · dispatches ${p.computeDispatchCount} (Jacobi ${p.jacobiDispatchCount})`
      + ` · rec=${p.recommendedIterations}`,
    );
  }
  if (r) {
    lines.push(
      `- **rhs**: total ${r.totalCpuMilliseconds.toFixed(1)} ms`
      + ` · seed ${r.seedCpuMilliseconds.toFixed(1)}`
      + ` · clamp ${r.clampPathCpuMilliseconds.toFixed(1)}`
      + ` · redis ${r.redistributedPathCpuMilliseconds.toFixed(1)}`
      + ` · Δredis-clamp ${r.redistributeVsClampExtraPathCpuMilliseconds.toFixed(2)}`
      + ` · readback ${r.readbackCpuMilliseconds.toFixed(1)} (${r.readbackCount} tex, ${(r.readbackByteLength / (1024 * 1024)).toFixed(1)} MiB)`
      + ` · dispatches clamp/redis ${r.clampComputeDispatchCount}/${r.redistributedComputeDispatchCount}`
      + ` · smallCells=${r.smallCellCount}`,
    );
  }
  lines.push('');
}

await writeFile(outMd, `${lines.join('\n')}\n`);
console.log(`[volume-diag:cost] wrote ${outJson}`);
console.log(`[volume-diag:cost] wrote ${outMd}`);
console.log(
  `[volume-diag:cost] cells=${withCost.length}`
  + ` pMean=${report.aggregates.pressureTotalCpuMeanMs?.toFixed?.(1) ?? 'n/a'}ms`
  + ` rhsMean=${report.aggregates.rhsTotalCpuMeanMs?.toFixed?.(1) ?? 'n/a'}ms`
  + ` redisΔ=${report.aggregates.rhsRedistributeExtraPathMeanMs?.toFixed?.(2) ?? 'n/a'}ms`,
);
