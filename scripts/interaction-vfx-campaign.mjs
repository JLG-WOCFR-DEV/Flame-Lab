import {
  EXACT_RAF_INTERVALS_METHOD,
  assertDistinctRepetitions,
  evaluateInteractionPerformanceBudget,
  exactFrameIntervalIssues,
  mergeObservedAndStoredIssues,
  metricIsEmpty,
  summarizeMetric,
  summarizeProfilerSamples,
} from './interaction-performance-baseline.mjs';
import { assertReportBuildProvenance } from './build-provenance/identity.mjs';

export const INTERACTION_VFX_CAMPAIGN_RUN_METHOD =
  'flame-lab-interaction-vfx-campaign-run-v3';
export const INTERACTION_VFX_CAMPAIGN_SUMMARY_METHOD =
  'flame-lab-interaction-vfx-campaign-summary-v3';
export const INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION = 3;
export const INTERACTION_VFX_CAMPAIGN_REPETITIONS = 5;
export const INTERACTION_VFX_CAMPAIGN_STAGE = 'visual-interaction-exact-raf-v3';
export const INTERACTION_VFX_CAMPAIGN_ARTIFACT_VERSION = 'v3';

export const INTERACTION_VFX_CAMPAIGN_THRESHOLDS = Object.freeze({
  maximumFirstGestureLatencyMs: 500,
  maximumFrameP95OverheadPercent: 10,
});

export const INTERACTION_VFX_IDLE_AFTER_DIAGNOSIS_METHOD =
  'flame-lab-vfx-idle-after-diagnosis-v1';

function finite(value, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

export function relativeDeltaPercent(candidate, reference) {
  const baseline = finite(reference);
  if (baseline <= 0) return 0;
  return ((finite(candidate) - baseline) / baseline) * 100;
}

function interactionStateIssues(run) {
  const issues = [];
  const activation = run?.phases?.activation?.state;
  const first = run?.phases?.firstGesture?.state;
  const burst = run?.phases?.burst;
  const decay = run?.phases?.decay?.state;
  const postIdle = run?.phases?.idleAfter?.state;

  if (activation?.warmupStatus !== 'ready') issues.push('warmup-not-ready');
  if (finite(activation?.warmupCount) !== 1) issues.push('warmup-count-not-one');
  if (!activation?.allocated || !activation?.particleAllocated) {
    issues.push('warmup-resources-missing');
  }
  if (finite(activation?.activeCapsules) !== 0 || finite(activation?.activeParticles) !== 0) {
    issues.push('warmup-mutated-active-work');
  }
  if (activation?.particleDrawEnabled) issues.push('warmup-enabled-empty-draw');
  if (finite(run?.phases?.firstGesture?.latencyMs, Number.POSITIVE_INFINITY)
    > INTERACTION_VFX_CAMPAIGN_THRESHOLDS.maximumFirstGestureLatencyMs) {
    issues.push('first-gesture-latency-over-budget');
  }
  if (finite(first?.appliedPointCount) <= finite(activation?.appliedPointCount)) {
    issues.push('first-gesture-not-applied');
  }
  if (finite(first?.activeParticles) <= 0) issues.push('first-gesture-no-particles');
  if (finite(burst?.completedStrokes) < finite(burst?.attemptedStrokes)) {
    issues.push('burst-strokes-incomplete');
  }
  if (finite(burst?.peakActiveParticles) <= 0) issues.push('burst-no-active-particles');
  if (finite(burst?.endState?.appliedPointCount) <= finite(first?.appliedPointCount)) {
    issues.push('burst-not-applied');
  }
  if (finite(burst?.maximumCapsuleAllocationCount) !== finite(activation?.allocationCount)) {
    issues.push('capsule-allocation-growth');
  }
  if (finite(burst?.maximumParticleAllocationCount)
    !== finite(activation?.particleAllocationCount)) {
    issues.push('particle-allocation-growth');
  }
  if (finite(decay?.activeParticles) !== 0 || decay?.particleDrawEnabled) {
    issues.push('particle-pool-did-not-decay');
  }
  if (finite(postIdle?.allocationCount) !== finite(activation?.allocationCount)
    || finite(postIdle?.particleAllocationCount) !== finite(activation?.particleAllocationCount)) {
    issues.push('post-idle-allocation-growth');
  }
  if (finite(postIdle?.warmupCount) !== 1) issues.push('unexpected-rewarm');
  return issues;
}

export function evaluateInteractionVfxCampaignRun(run) {
  const issues = interactionStateIssues(run);
  const quality = run?.protocol?.quality ?? 'safe';
  const burstStatistics = run?.phases?.burst?.statistics ?? {};
  const idleAfterStatistics = run?.phases?.idleAfter?.statistics ?? {};
  issues.push(...evaluateInteractionPerformanceBudget(
    burstStatistics,
    quality,
    'stationary-emission',
  ).issues.map((issue) => `burst-${issue}`));
  issues.push(...evaluateInteractionPerformanceBudget(
    idleAfterStatistics,
    quality,
    'stationary-emission',
  ).issues.map((issue) => `idle-after-${issue}`));
  if (finite(run?.counters?.rendererErrorCount) > 0) issues.push('renderer-errors');
  if (run?.counters?.deviceLost) issues.push('gpu-device-lost');
  if (finite(run?.phases?.idleBefore?.profiler?.retainedSampleCount) <= 0
    || finite(run?.phases?.burst?.profiler?.retainedSampleCount) <= 0
    || finite(run?.phases?.idleAfter?.profiler?.retainedSampleCount) <= 0) {
    issues.push('profiler-samples-missing');
  }
  const phaseSeconds = {
    idleBefore: finite(run?.protocol?.idleSeconds, 5),
    burst: finite(run?.protocol?.burstSeconds, 5),
    idleAfter: finite(run?.protocol?.idleSeconds, 5),
  };
  for (const phaseName of ['idleBefore', 'burst', 'idleAfter']) {
    const minExact = Math.max(30, Math.floor(phaseSeconds[phaseName] * 30));
    issues.push(...exactFrameIntervalIssues(run?.phases?.[phaseName]?.profiler?.frameIntervals, {
      minRecordedCount: minExact,
    }).map((issue) => `${phaseName}-${issue}`));
  }
  return {
    status: issues.length === 0 ? 'pass' : 'fail',
    issues: [...new Set(issues)],
    diagnosis: diagnoseInteractionVfxIdleAfter(run),
  };
}

/**
 * CPU diagnosis of a V3 idle-after miss. Does not change Safe thresholds.
 * RV6 run 4 had empty particles, then missed-vsync (~33 ms) plus 2→4 substep
 * catch-up while GPU render was already over a vsync.
 */
export function diagnoseInteractionVfxIdleAfter(run) {
  const idleAfter = run?.phases?.idleAfter;
  const idleBefore = run?.phases?.idleBefore;
  const decay = run?.phases?.decay?.state;
  const post = idleAfter?.state;
  const leftoverParticles = finite(post?.activeParticles) > 0
    || Boolean(post?.particleDrawEnabled)
    || finite(decay?.activeParticles) > 0
    || Boolean(decay?.particleDrawEnabled);

  const intervals = Array.isArray(idleAfter?.profiler?.frameIntervals?.intervalsMs)
    ? idleAfter.profiler.frameIntervals.intervalsMs
    : [];
  const missedVsyncIntervals = intervals.filter((value) => {
    const ms = finite(value);
    return ms >= 28 && ms <= 38;
  });
  let alternatingPairs = 0;
  for (let index = 1; index < intervals.length; index += 1) {
    const previous = finite(intervals[index - 1]);
    const current = finite(intervals[index]);
    const missedThenNominal = previous >= 28 && previous <= 38 && current > 0 && current <= 20;
    const nominalThenMissed = current >= 28 && current <= 38 && previous > 0 && previous <= 20;
    if (missedThenNominal || nominalThenMissed) alternatingPairs += 1;
  }
  const missedVsyncSpiral = intervals.length >= 60
    && missedVsyncIntervals.length >= 8
    && missedVsyncIntervals.length / intervals.length >= 0.08
    && alternatingPairs >= 6;

  const afterSamples = Array.isArray(idleAfter?.profiler?.samples)
    ? idleAfter.profiler.samples
    : [];
  const beforeSamples = Array.isArray(idleBefore?.profiler?.samples)
    ? idleBefore.profiler.samples
    : [];
  const maxIdleAfterSubsteps = afterSamples.reduce(
    (max, sample) => Math.max(max, finite(sample?.substeps)),
    0,
  );
  const maxIdleBeforeSubsteps = beforeSamples.reduce(
    (max, sample) => Math.max(max, finite(sample?.substeps)),
    0,
  );
  const overloadGrew = afterSamples.some((sample, index, samples) => (
    index > 0
    && finite(sample?.overloadFrames) > finite(samples[index - 1]?.overloadFrames)
  ));
  const overloadSubstepSpike = maxIdleAfterSubsteps >= 4
    && (overloadGrew || maxIdleAfterSubsteps > maxIdleBeforeSubsteps);

  const gpuRenderAfterP50 = finite(idleAfter?.statistics?.gpuRenderMs?.p50);
  const gpuRenderBeforeP50 = finite(idleBefore?.statistics?.gpuRenderMs?.p50);
  const gpuRenderElevated = gpuRenderAfterP50 > 20
    && (gpuRenderBeforeP50 <= 0 || gpuRenderAfterP50 >= gpuRenderBeforeP50 * 1.5);

  const causes = [];
  if (leftoverParticles) causes.push('leftover-particles');
  if (missedVsyncSpiral) causes.push('missed-vsync-spiral');
  if (overloadSubstepSpike) causes.push('overload-substep-spike');
  if (gpuRenderElevated) causes.push('gpu-render-elevated');

  let note = 'Aucun motif CPU de particules restantes ou de spirale d’overload identifié.';
  if (leftoverParticles) {
    note = 'Le pool de particules n’était pas vide au repos après rafale.';
  } else if (causes.length > 0) {
    note = 'Les particules étaient éteintes ; le repos après rafale a manqué le budget par rendu GPU et rattrapage de sous-pas, pas par un draw de particules restant.';
  }

  return {
    method: INTERACTION_VFX_IDLE_AFTER_DIAGNOSIS_METHOD,
    leftoverParticles,
    missedVsyncSpiral,
    overloadSubstepSpike,
    gpuRenderElevated,
    missedVsyncIntervalCount: missedVsyncIntervals.length,
    recordedIntervalCount: intervals.length,
    alternatingMissedVsyncPairs: alternatingPairs,
    maxIdleAfterSubsteps,
    maxIdleBeforeSubsteps,
    gpuRenderP50Ms: {
      idleBefore: gpuRenderBeforeP50,
      idleAfter: gpuRenderAfterP50,
    },
    causes,
    notes: [note],
  };
}

function comparableValue(run, path) {
  const value = path.split('.').reduce((current, key) => current?.[key], run);
  if (value && typeof value === 'object') return JSON.stringify(value);
  return value;
}

function assertComparable(run, first) {
  if (run?.method !== INTERACTION_VFX_CAMPAIGN_RUN_METHOD
    || run?.schemaVersion !== INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION) {
    throw new Error('Rapport incompatible avec la campagne VFX schema v3 ; v1/v2 historiques, frames échantillonnées, non attestés comme queues exactes.');
  }
  for (const path of [
    'source.runtime.value',
    'protocol.quality',
    'protocol.idleSeconds',
    'protocol.burstSeconds',
    'protocol.strokesPerSecond',
    'protocol.profilerSettleSeconds',
    'protocol.decayTimeoutSeconds',
    'protocol.frameMetricMethod',
    'protocol.tool',
    'protocol.realism',
    'protocol.qualityPolicy',
    'protocol.adaptiveSimulationQuality',
    'protocol.targetRefreshHz',
    'environment.userAgent',
    'environment.viewport.width',
    'environment.viewport.height',
    'environment.viewport.devicePixelRatio',
    'environment.adapter.vendor',
    'environment.adapter.architecture',
    'environment.grid',
  ]) {
    if (comparableValue(run, path) !== comparableValue(first, path)) {
      throw new Error(`Rapports VFX non comparables : ${path} diffère.`);
    }
  }
}

function mergedPhaseStatistics(runs, phase) {
  const sampled = summarizeProfilerSamples(runs.flatMap(
    (run) => run?.phases?.[phase]?.profiler?.samples ?? [],
  ));
  const exactIntervals = runs.flatMap(
    (run) => run?.phases?.[phase]?.profiler?.frameIntervals?.intervalsMs ?? [],
  );
  return {
    ...sampled,
    frameIntervalMs: exactIntervals.length > 0
      ? summarizeMetric(exactIntervals)
      : sampled.frameIntervalMs,
    frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
  };
}

export function aggregateInteractionVfxCampaignRuns(runs) {
  if (!Array.isArray(runs) || runs.length !== INTERACTION_VFX_CAMPAIGN_REPETITIONS) {
    throw new Error(`La campagne VFX exige exactement ${INTERACTION_VFX_CAMPAIGN_REPETITIONS} répétitions.`);
  }
  const sorted = [...runs].sort(
    (left, right) => finite(left?.protocol?.repetition) - finite(right?.protocol?.repetition),
  );
  assertDistinctRepetitions(sorted, INTERACTION_VFX_CAMPAIGN_REPETITIONS, 'La campagne VFX');
  const first = sorted[0];
  sorted.forEach((run) => assertComparable(run, first));
  for (const run of sorted) {
    if (assertReportBuildProvenance(run.source) !== assertReportBuildProvenance(first.source)) {
      throw new Error('Rapports VFX non comparables : build exécuté différent.');
    }
  }
  const idleBefore = mergedPhaseStatistics(sorted, 'idleBefore');
  const burst = mergedPhaseStatistics(sorted, 'burst');
  const idleAfter = mergedPhaseStatistics(sorted, 'idleAfter');
  const frameP95OverheadPercent = relativeDeltaPercent(
    burst.frameIntervalMs.p95,
    idleBefore.frameIntervalMs.p95,
  );
  const issues = sorted.flatMap((run) => mergeObservedAndStoredIssues(
    evaluateInteractionVfxCampaignRun(run).issues,
    run?.outcome,
    run?.protocol?.repetition,
  ));
  if (metricIsEmpty(idleBefore.frameIntervalMs)
    || metricIsEmpty(burst.frameIntervalMs)
    || metricIsEmpty(idleAfter.frameIntervalMs)) {
    issues.push('frame-interval-samples-empty');
  } else if (first.protocol.quality === 'safe'
    && frameP95OverheadPercent
      > INTERACTION_VFX_CAMPAIGN_THRESHOLDS.maximumFrameP95OverheadPercent) {
    issues.push('burst-frame-p95-overhead-over-budget');
  }
  const firstGestureLatencyMs = summarizeMetric(sorted.map(
    (run) => run?.phases?.firstGesture?.latencyMs,
  ));
  const activationLatencyMs = summarizeMetric(sorted.map(
    (run) => run?.phases?.activation?.latencyMs,
  ));
  if (metricIsEmpty(firstGestureLatencyMs)) issues.push('first-gesture-latency-samples-empty');
  if (metricIsEmpty(activationLatencyMs)) issues.push('activation-latency-samples-empty');
  if (sorted.some((run) => run?.counters?.deviceLost === true)) issues.push('gpu-device-lost');
  if (sorted.some((run) => finite(run?.counters?.rendererErrorCount) > 0)) {
    issues.push('renderer-errors');
  }
  return {
    method: INTERACTION_VFX_CAMPAIGN_SUMMARY_METHOD,
    schemaVersion: INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    stage: INTERACTION_VFX_CAMPAIGN_STAGE,
    source: first.source,
    protocol: {
      ...first.protocol,
      repetition: undefined,
      repetitions: INTERACTION_VFX_CAMPAIGN_REPETITIONS,
    },
    environment: first.environment,
    outcome: {
      status: issues.length === 0 ? 'pass' : 'fail',
      issues: [...new Set(issues)],
    },
    diagnosis: {
      method: INTERACTION_VFX_IDLE_AFTER_DIAGNOSIS_METHOD,
      causes: [...new Set(sorted.flatMap(
        (run) => diagnoseInteractionVfxIdleAfter(run).causes,
      ))],
      runs: sorted.map((run) => ({
        repetition: finite(run?.protocol?.repetition),
        causes: diagnoseInteractionVfxIdleAfter(run).causes,
      })),
    },
    statistics: {
      idleBefore,
      burst,
      idleAfter,
      activationLatencyMs,
      firstGestureLatencyMs,
      frameP95OverheadPercent,
    },
    counters: {
      attemptedStrokes: sorted.reduce(
        (total, run) => total + finite(run?.phases?.burst?.attemptedStrokes),
        0,
      ),
      completedStrokes: sorted.reduce(
        (total, run) => total + finite(run?.phases?.burst?.completedStrokes),
        0,
      ),
      maximumPeakParticles: Math.max(...sorted.map(
        (run) => finite(run?.phases?.burst?.peakActiveParticles),
      )),
      rendererErrorCount: sorted.reduce(
        (total, run) => total + finite(run?.counters?.rendererErrorCount),
        0,
      ),
      deviceLossCount: sorted.filter((run) => run?.counters?.deviceLost).length,
    },
    runs: sorted.map((run) => ({
      repetition: run.protocol.repetition,
      generatedAt: run.generatedAt,
      outcome: run.outcome,
      firstGestureLatencyMs: run.phases.firstGesture.latencyMs,
      peakActiveParticles: run.phases.burst.peakActiveParticles,
    })),
  };
}
