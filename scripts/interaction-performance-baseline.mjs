import { assertReportBuildProvenance } from './build-provenance/identity.mjs';
export { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
import { execFileSync } from 'node:child_process';

export const INTERACTION_BASELINE_RUN_METHOD =
  'flame-lab-interaction-performance-baseline-run-v3';
export const INTERACTION_BASELINE_SUMMARY_METHOD =
  'flame-lab-interaction-performance-baseline-summary-v3';
export const INTERACTION_BASELINE_MATRIX_METHOD =
  'flame-lab-interaction-performance-baseline-matrix-v3';
export const INTERACTION_BASELINE_SCHEMA_VERSION = 3;
export const INTERACTION_BASELINE_STAGE = 'build-verified-exact-raf-intervals-v3';
export const INTERACTION_BASELINE_ARTIFACT_VERSION = 'v3';
export const INTERACTION_BASELINE_REPETITIONS = 5;
export const EXACT_RAF_INTERVALS_METHOD = 'exact-raf-intervals-v1';
export const SAMPLED_HUD_WINDOWS_METHOD = 'sampled-hud-windows-v2';

export const INTERACTION_BASELINE_SCENARIOS = Object.freeze({
  'empty-volume': {
    label: 'Volume vide',
    setup: 'Retire tous les émetteurs et coupe l’injection globale.',
  },
  'stationary-emission': {
    label: 'Émission stationnaire',
    setup: 'Scène par défaut, source active et caméra au cadrage par défaut.',
  },
  'strong-turbulence': {
    label: 'Émission forte et turbulence',
    setup: 'Turbulence, confinement de vorticité et vitesse de simulation renforcés.',
  },
  'residual-smoke': {
    label: 'Source coupée et fumée résiduelle',
    setup: 'Préchauffe de la source puis coupure explicite avant la mesure.',
  },
  'closed-obstacle': {
    label: 'Obstacle fermé',
    setup: 'Cube fermé ajouté à la scène et collisions SDF activées.',
  },
  'selected-rigid': {
    label: 'Obstacle rigide sélectionné',
    setup: 'Cube sélectionné, rotation automatique et mode selected-rigid actifs.',
  },
  'eight-emitters': {
    label: 'Huit émetteurs',
    setup: 'Émetteur par défaut dupliqué jusqu’à la capacité maximale de huit.',
  },
  'reset-backend-switch': {
    label: 'Reset et switch backend',
    setup: 'Passage Volume3D → Planar2D → Volume3D puis reset des champs avant mesure.',
  },
});

export const INTERACTION_BASELINE_QUALITIES = Object.freeze(['safe', 'balanced']);

const SAFE_INTERACTIVE_BUDGET = Object.freeze({
  id: 'safe-interactive-60hz-v1',
  minFpsP50: 55,
  maxFrameIntervalP95Ms: 20,
});

const BALANCED_VALIDATION_BUDGET = Object.freeze({
  id: 'balanced-measure-only-v1',
  minFpsP50: null,
  maxFrameIntervalP95Ms: null,
});

export function resolveInteractionPerformanceBudget(quality, scenarioId) {
  if (quality === 'safe') return SAFE_INTERACTIVE_BUDGET;
  if (quality === 'balanced') return BALANCED_VALIDATION_BUDGET;
  throw new Error(`Qualité sans budget d’interaction : ${quality}`);
}

export function evaluateInteractionPerformanceBudget(statistics, quality, scenarioId) {
  const budget = resolveInteractionPerformanceBudget(quality, scenarioId);
  const issues = [];
  if (statistics?.fps?.sampleCount === 0) issues.push('fps-samples-empty');
  if (statistics?.frameIntervalMs?.sampleCount === 0) issues.push('frame-interval-samples-empty');
  if (
    Number.isFinite(budget.minFpsP50)
    && Number(statistics?.fps?.p50 ?? 0) < budget.minFpsP50
  ) {
    issues.push('fps-p50-under-budget');
  }
  if (
    Number.isFinite(budget.maxFrameIntervalP95Ms)
    && Number(statistics?.frameIntervalMs?.p95 ?? Infinity) > budget.maxFrameIntervalP95Ms
  ) {
    issues.push('frame-interval-p95-over-budget');
  }
  return { budget, issues };
}

export function evaluateInteractionBaselineRun(run) {
  const issues = [];
  if (run?.counters?.deviceLost === true) issues.push('gpu-device-lost');
  if (Number(run?.counters?.rendererErrorCount) > 0) issues.push('renderer-errors');
  if (!Array.isArray(run?.profiler?.samples) || run.profiler.samples.length === 0) {
    issues.push('profiler-samples-missing');
  }
  issues.push(...exactFrameIntervalIssues(run?.profiler?.frameIntervals, { minRecordedCount: 1 }));
  if (run?.protocol?.assertInteractive) {
    issues.push(...evaluateInteractionPerformanceBudget(
      run.statistics ?? {},
      run.protocol.quality,
      run.protocol.scenario ?? run.scenario?.id,
    ).issues);
  }
  return { status: issues.length === 0 ? 'pass' : 'fail', issues: [...new Set(issues)] };
}

function finiteValues(values) {
  return values.filter((value) => Number.isFinite(value) && value >= 0);
}

export function percentile(values, ratio) {
  const sorted = finiteValues(values).toSorted((left, right) => left - right);
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * Math.max(0, Math.min(1, ratio));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function summarizeMetric(values) {
  const finite = finiteValues(values);
  const sum = finite.reduce((total, value) => total + value, 0);
  return {
    sampleCount: finite.length,
    empty: finite.length === 0,
    min: percentile(finite, 0),
    p50: percentile(finite, 0.5),
    p95: percentile(finite, 0.95),
    p99: percentile(finite, 0.99),
    max: percentile(finite, 1),
    mean: finite.length > 0 ? sum / finite.length : 0,
  };
}

export function metricIsEmpty(summary) {
  return !summary || summary.empty === true || Number(summary.sampleCount ?? 0) <= 0;
}

export function summarizeProfilerSamples(samples) {
  const value = (key) => samples.map((sample) => Number(sample?.[key]));
  return {
    fps: summarizeMetric(value('fps')),
    frameIntervalMs: summarizeMetric(value('frameIntervalMs')),
    frameCpuMs: summarizeMetric(value('frameCpuMs')),
    simulationCpuMs: summarizeMetric(value('simulationCpuMs')),
    renderCpuMs: summarizeMetric(value('renderCpuMs')),
    gpuComputeMs: summarizeMetric(value('gpuComputeMs')),
    gpuRenderMs: summarizeMetric(value('gpuRenderMs')),
    substeps: summarizeMetric(value('substeps')),
    dispatches: summarizeMetric(value('dispatches')),
  };
}

export function assertDistinctRepetitions(runs, expectedCount, label) {
  if (!Array.isArray(runs) || runs.length !== expectedCount) {
    throw new Error(`${label} exige exactement ${expectedCount} répétitions.`);
  }
  const repetitions = runs.map((run) => Number(run?.protocol?.repetition));
  if (repetitions.some((value, index) => !Number.isInteger(value) || value !== index + 1)) {
    throw new Error('Les répétitions attendues sont 1, 2, 3, 4 et 5 sans doublon.');
  }
}

export function mergeObservedAndStoredIssues(evaluatedIssues, storedOutcome, repetition) {
  const issues = [...new Set((evaluatedIssues ?? []).filter((issue) => typeof issue === 'string' && issue.length > 0))];
  if (storedOutcome?.status === 'fail') {
    const stored = Array.isArray(storedOutcome.issues)
      ? storedOutcome.issues.filter((issue) => typeof issue === 'string' && issue.length > 0)
      : [];
    if (stored.length > 0) issues.push(...stored);
    else issues.push(`run-${repetition}-failed`);
  }
  return [...new Set(issues)];
}

export function exactFrameIntervalIssues(frameIntervals, options = {}) {
  const issues = [];
  if (!frameIntervals || frameIntervals.method !== EXACT_RAF_INTERVALS_METHOD) {
    issues.push('exact-frame-intervals-missing');
    return issues;
  }
  if (frameIntervals.completeness !== 'complete' || frameIntervals.exactGateEligible === false) {
    issues.push(`exact-frame-intervals-${frameIntervals.completeness ?? 'incomplete'}`);
  }
  const minimum = Math.max(1, Math.round(options.minRecordedCount ?? 1));
  if (Number(frameIntervals.recordedCount ?? 0) < minimum) {
    issues.push('exact-frame-intervals-too-few');
  }
  return [...new Set(issues)];
}

export function statisticsFromPerformanceSession(profiler) {
  const sampled = summarizeProfilerSamples(profiler?.samples ?? []);
  const exact = profiler?.frameIntervals;
  const exactAvailable = exact?.method === EXACT_RAF_INTERVALS_METHOD;
  const intervalMs = exactAvailable && Array.isArray(exact.intervalsMs) && exact.intervalsMs.length > 0
    ? summarizeMetric(exact.intervalsMs)
    : sampled.frameIntervalMs;
  const frameCpuMs = exactAvailable && exact.statistics?.frameCpuMs?.sampleCount > 0
    ? exact.statistics.frameCpuMs
    : sampled.frameCpuMs;
  const simulationCpuMs = exactAvailable && exact.statistics?.simulationCpuMs?.sampleCount > 0
    ? exact.statistics.simulationCpuMs
    : sampled.simulationCpuMs;
  const renderCpuMs = exactAvailable && exact.statistics?.renderCpuMs?.sampleCount > 0
    ? exact.statistics.renderCpuMs
    : sampled.renderCpuMs;
  return {
    ...sampled,
    frameIntervalMs: intervalMs,
    frameCpuMs,
    simulationCpuMs,
    renderCpuMs,
    frameMetricMethod: exactAvailable ? EXACT_RAF_INTERVALS_METHOD : SAMPLED_HUD_WINDOWS_METHOD,
    sampledHudWindows: {
      frameIntervalMs: sampled.frameIntervalMs,
      frameCpuMs: sampled.frameCpuMs,
    },
  };
}

function gitOutput(rootDir, args, fallback = null) {
  try {
    const value = execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

export function captureGitReference(rootDir) {
  const status = gitOutput(rootDir, ['status', '--porcelain=v1'], '') ?? '';
  return {
    head: gitOutput(rootDir, ['rev-parse', 'HEAD']),
    branch: gitOutput(rootDir, ['branch', '--show-current']),
    dirty: status.length > 0,
    changedEntryCount: status ? status.split('\n').length : 0,
  };
}

function assertComparableRun(run, first) {
  if (run?.method !== INTERACTION_BASELINE_RUN_METHOD
    || run?.schemaVersion !== INTERACTION_BASELINE_SCHEMA_VERSION) {
    throw new Error('Rapport de répétition incompatible avec la baseline interaction v3 (v1/v2 historiques, frames échantillonnées, non attestés comme queues exactes).');
  }
  const comparable = [
    ['runtimeSourceSha256', run.source?.runtime?.value, first.source?.runtime?.value],
    ['scenario', run.scenario?.id, first.scenario?.id],
    ['quality', run.protocol?.quality, first.protocol?.quality],
    ['performanceBudget', JSON.stringify(run.protocol?.performanceBudget), JSON.stringify(first.protocol?.performanceBudget)],
    ['warmupSeconds', run.protocol?.warmupSeconds, first.protocol?.warmupSeconds],
    ['measureSeconds', run.protocol?.measureSeconds, first.protocol?.measureSeconds],
    ['frameMetricMethod', run.protocol?.frameMetricMethod, first.protocol?.frameMetricMethod],
    ['qualityPolicy', run.protocol?.qualityPolicy, first.protocol?.qualityPolicy],
    ['adaptiveSimulationQuality', run.protocol?.adaptiveSimulationQuality, first.protocol?.adaptiveSimulationQuality],
    ['targetRefreshHz', run.protocol?.targetRefreshHz, first.protocol?.targetRefreshHz],
    ['viewport', JSON.stringify(run.environment?.viewport), JSON.stringify(first.environment?.viewport)],
    ['adapter', JSON.stringify(run.environment?.adapter), JSON.stringify(first.environment?.adapter)],
    ['grid', JSON.stringify(run.environment?.grid ?? null), JSON.stringify(first.environment?.grid ?? null)],
    ['userAgent', run.environment?.userAgent, first.environment?.userAgent],
  ];
  const mismatch = comparable.find(([, left, right]) => left !== right);
  if (mismatch) throw new Error(`Répétitions non comparables : ${mismatch[0]} diffère.`);
  if (assertReportBuildProvenance(run.source) !== assertReportBuildProvenance(first.source)) {
    throw new Error('Répétitions non comparables : build exécuté différent.');
  }
}

export function aggregateInteractionBaselineRuns(runs, generatedAt = new Date().toISOString()) {
  if (!Array.isArray(runs) || runs.length !== INTERACTION_BASELINE_REPETITIONS) {
    throw new Error(`La baseline exige exactement ${INTERACTION_BASELINE_REPETITIONS} répétitions.`);
  }
  const sorted = runs.toSorted(
    (left, right) => Number(left.protocol?.repetition ?? 0) - Number(right.protocol?.repetition ?? 0),
  );
  assertDistinctRepetitions(sorted, INTERACTION_BASELINE_REPETITIONS, 'La baseline');
  for (const run of sorted) assertComparableRun(run, sorted[0]);

  const samples = sorted.flatMap((run) => run.profiler?.samples ?? []);
  const exactIntervals = sorted.flatMap((run) => run.profiler?.frameIntervals?.intervalsMs ?? []);
  const sampledStatistics = summarizeProfilerSamples(samples);
  const exactSummary = summarizeMetric(exactIntervals);
  const statistics = {
    ...sampledStatistics,
    frameIntervalMs: exactIntervals.length > 0 ? exactSummary : sampledStatistics.frameIntervalMs,
    frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
    sampledHudWindows: {
      frameIntervalMs: sampledStatistics.frameIntervalMs,
    },
  };
  const reassessed = sorted.map((run) => {
    const evaluated = evaluateInteractionBaselineRun(run);
    const issues = mergeObservedAndStoredIssues(
      evaluated.issues,
      run.outcome,
      run.protocol.repetition,
    );
    return { run, issues, status: issues.length === 0 ? 'pass' : 'fail' };
  });
  const failedRuns = reassessed.filter((item) => item.status === 'fail');
  const summaryIssues = [
    ...reassessed.flatMap((item) => item.issues),
    ...(metricIsEmpty(statistics.frameIntervalMs) ? ['frame-interval-samples-empty'] : []),
  ];
  const counter = (key) => sorted.reduce(
    (total, run) => total + Number(run.counters?.[key] ?? 0),
    0,
  );
  return {
    method: INTERACTION_BASELINE_SUMMARY_METHOD,
    schemaVersion: INTERACTION_BASELINE_SCHEMA_VERSION,
    generatedAt,
    stage: INTERACTION_BASELINE_STAGE,
    source: sorted[0].source,
    protocol: {
      ...sorted[0].protocol,
      repetition: undefined,
      repetitions: INTERACTION_BASELINE_REPETITIONS,
      frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
    },
    scenario: sorted[0].scenario,
    environment: sorted[0].environment,
    outcome: {
      status: failedRuns.length === 0 && summaryIssues.length === 0 ? 'pass' : 'fail',
      failedRepetitions: failedRuns.map((item) => item.run.protocol.repetition),
      issues: [...new Set(summaryIssues)],
    },
    statistics,
    counters: {
      overloadFramesDelta: counter('overloadFramesDelta'),
      droppedSimulationSecondsDelta: counter('droppedSimulationSecondsDelta'),
      deviceLossCount: sorted.filter((run) => run.counters?.deviceLost).length,
      rendererErrorCount: counter('rendererErrorCount'),
    },
    memory: {
      estimatedWorkingSetMiB: summarizeMetric(
        sorted.map((run) => Number(run.memory?.estimatedWorkingSetMiB ?? 0)),
      ),
    },
    repetitions: sorted.map((run) => ({
      repetition: run.protocol.repetition,
      generatedAt: run.generatedAt,
      status: run.outcome.status,
      retainedSampleCount: run.profiler?.retainedSampleCount ?? 0,
      statistics: run.statistics,
      counters: run.counters,
    })),
    notes: [
      'p50/p95/p99 des intervalles rAF collectés pendant la session explicite, pas un timestamp de présentation écran.',
      'Les fenêtres HUD ~2 Hz restent dans sampledHudWindows ; un rapport v2 ne doit pas être relu comme une queue exacte.',
      'GPU compute/render restent des timestamps basse fréquence distincts des intervalles rAF.',
      'Les répétitions partagent le build vérifié ; un A/B déclare ses deux variantes et conserve scénario et environnement.',
    ],
  };
}

export function aggregateInteractionBaselineMatrix(
  summaries,
  generatedAt = new Date().toISOString(),
) {
  const scenarioIds = Object.keys(INTERACTION_BASELINE_SCENARIOS);
  const expectedCellCount = scenarioIds.length * INTERACTION_BASELINE_QUALITIES.length;
  if (!Array.isArray(summaries) || summaries.length !== expectedCellCount) {
    throw new Error(`La matrice exige exactement ${expectedCellCount} résumés.`);
  }

  const byCell = new Map();
  for (const summary of summaries) {
    if (
      summary?.method !== INTERACTION_BASELINE_SUMMARY_METHOD
      || summary?.schemaVersion !== INTERACTION_BASELINE_SCHEMA_VERSION
    ) {
      throw new Error('Résumé incompatible avec la matrice interaction v3 (v1/v2 historiques non attestés comme queues exactes).');
    }
    assertReportBuildProvenance(summary.source);
    const key = `${summary.scenario?.id}/${summary.protocol?.quality}`;
    if (byCell.has(key)) throw new Error(`Cellule dupliquée : ${key}.`);
    byCell.set(key, summary);
  }

  const ordered = [];
  for (const scenarioId of scenarioIds) {
    for (const quality of INTERACTION_BASELINE_QUALITIES) {
      const key = `${scenarioId}/${quality}`;
      const summary = byCell.get(key);
      if (!summary) throw new Error(`Cellule absente : ${key}.`);
      ordered.push(summary);
    }
  }

  const first = ordered[0];
  const comparableFields = (summary) => [
    assertReportBuildProvenance(summary.source),
    summary.source?.runtime?.value,
    JSON.stringify(summary.environment?.viewport),
    JSON.stringify(summary.environment?.adapter),
    summary.environment?.userAgent,
    summary.protocol?.warmupSeconds,
    summary.protocol?.measureSeconds,
    summary.protocol?.repetitions,
    summary.protocol?.frameMetricMethod,
    summary.statistics?.frameMetricMethod,
  ];
  const referenceFields = comparableFields(first);
  for (const summary of ordered.slice(1)) {
    if (comparableFields(summary).some((value, index) => value !== referenceFields[index])) {
      throw new Error(
        `Résumé non comparable : ${summary.scenario?.id}/${summary.protocol?.quality}.`,
      );
    }
  }

  const issues = [];
  const cells = ordered.map((summary) => {
    const quality = summary.protocol.quality;
    const scenarioId = summary.scenario.id;
    const performance = evaluateInteractionPerformanceBudget(
      summary.statistics,
      quality,
      scenarioId,
    );
    if (summary.outcome?.status !== 'pass') issues.push(`cell-failed:${scenarioId}/${quality}`);
    for (const issue of performance.issues) {
      issues.push(`${issue}:${scenarioId}/${quality}`);
    }
    if (Number(summary.counters?.deviceLossCount ?? 0) > 0) {
      issues.push(`device-loss:${scenarioId}/${quality}`);
    }
    if (Number(summary.counters?.rendererErrorCount ?? 0) > 0) {
      issues.push(`renderer-errors:${scenarioId}/${quality}`);
    }
    if (metricIsEmpty(summary.statistics?.frameIntervalMs)
      || metricIsEmpty(summary.statistics?.fps)) {
      issues.push(`empty-metrics:${scenarioId}/${quality}`);
    }
    return {
      scenario: scenarioId,
      quality,
      structuralStatus: summary.outcome?.status ?? 'fail',
      performanceBudget: performance.budget,
      performanceIssues: performance.issues,
      fpsP50: summary.statistics?.fps?.p50 ?? 0,
      frameIntervalP95Ms: summary.statistics?.frameIntervalMs?.p95 ?? 0,
      frameIntervalP99Ms: summary.statistics?.frameIntervalMs?.p99 ?? 0,
      gpuComputeP95Ms: summary.statistics?.gpuComputeMs?.p95 ?? 0,
      gpuRenderP95Ms: summary.statistics?.gpuRenderMs?.p95 ?? 0,
      estimatedWorkingSetMiB: summary.memory?.estimatedWorkingSetMiB?.p50 ?? 0,
      overloadFramesDelta: summary.counters?.overloadFramesDelta ?? 0,
      droppedSimulationSecondsDelta: summary.counters?.droppedSimulationSecondsDelta ?? 0,
      deviceLossCount: summary.counters?.deviceLossCount ?? 0,
      rendererErrorCount: summary.counters?.rendererErrorCount ?? 0,
    };
  });

  return {
    method: INTERACTION_BASELINE_MATRIX_METHOD,
    schemaVersion: INTERACTION_BASELINE_SCHEMA_VERSION,
    generatedAt,
    stage: INTERACTION_BASELINE_STAGE,
    source: first.source,
    protocol: {
      scenarioCount: scenarioIds.length,
      qualities: [...INTERACTION_BASELINE_QUALITIES],
      repetitionsPerCell: INTERACTION_BASELINE_REPETITIONS,
      totalMeasuredWindows: expectedCellCount * INTERACTION_BASELINE_REPETITIONS,
      warmupSeconds: first.protocol.warmupSeconds,
      measureSeconds: first.protocol.measureSeconds,
      safeBudget: SAFE_INTERACTIVE_BUDGET,
      balancedBudget: BALANCED_VALIDATION_BUDGET,
    },
    environment: first.environment,
    outcome: {
      status: issues.length === 0 ? 'pass' : 'fail',
      issues,
    },
    cells,
    notes: [
      'Safe est le seul profil soumis à une gate de fluidité, recertifiée sur les intervalles rAF exacts.',
      'Balanced est mesuré sans SLA FPS ou frame-tail implicite.',
      'Chaque cellule agrège cinq fenêtres Electron visibles de vingt secondes.',
      'Un intervalle rAF n’est pas un timestamp de présentation à l’écran.',
    ],
  };
}
