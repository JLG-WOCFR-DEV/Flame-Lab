/**
 * Compact, agent-oriented runtime dump for browser automation and local debug.
 * No GPU readback — only already-published metrics and report summaries.
 */

import type { RuntimeStatus, VolumeMetrics, VolumeQuality } from '../types';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import type {
  RigidMotionCampaignReport,
} from '../volume/rigidMotionValidationCampaign';
import type { RuntimeEvent } from './runtimeProfiler';

export const AGENT_DEBUG_SNAPSHOT_SCHEMA_VERSION = 2 as const;
export const AGENT_DEBUG_SNAPSHOT_METHOD = 'flame-lab-agent-debug-snapshot-v2' as const;

export interface AgentDebugBusyFlags {
  sceneBusy: boolean;
  baselineBusy: boolean;
  collisionValidationBusy: boolean;
  apertureCalibrationBusy: boolean;
  geometricApertureBusy: boolean;
  smallCellStudyBusy: boolean;
  smallCellGpuRhsBusy: boolean;
  pressureConvergenceBusy: boolean;
  rigidMotionCampaignBusy: boolean;
  rigidMotionDiagnosticBusy: boolean;
}

export interface AgentDebugMetricsSlice {
  fps: number;
  frameCpuMs: number;
  frameCpuP50Ms: number;
  frameCpuP95Ms: number;
  frameIntervalMs: number;
  frameIntervalP50Ms: number;
  frameIntervalP95Ms: number;
  simulationCpuMs: number;
  simulationCpuP95Ms: number;
  renderCpuMs: number;
  renderCpuP95Ms: number;
  gpuTimingStatus: string;
  gpuComputeMs: number;
  gpuComputeP50Ms: number;
  gpuComputeP95Ms: number;
  gpuRenderMs: number;
  gpuRenderP50Ms: number;
  gpuRenderP95Ms: number;
  gpuTimingSamples: number;
  droppedSimulationSeconds: number;
  overloadFrames: number;
  substeps: number;
  dispatches: number;
  pressureIterations: number;
  raySteps: number;
  renderScale: number;
  emissionEnabled: boolean;
  emittedSampleWork: number;
  activeEmitterSlots: number;
  resolveDispatched: boolean;
  grid: readonly [number, number, number];
  collisionGrid: readonly [number, number, number];
  collisionStatus: string;
  collisionEnabled: boolean;
  collisionRevision: number;
  collisionSolidVoxelCount: number;
  collisionMotionActive: boolean;
  collisionMotionMethod: string;
  collisionMotionLinearSpeed: number;
  collisionMotionAngularSpeed: number;
  collisionMotionWallCoupling: number;
  collisionMotionFallbackReason: string | null;
  collisionFaceApertureRequestedMode: string;
  collisionFaceApertureMode: string;
  collisionFaceApertureMethod: string;
  collisionFaceApertureFallbackApplied: boolean;
  collisionFaceApertureFallbackReason: string | null;
  estimatedWorkingSetMiB: number;
}

export interface AgentDebugDiagnosticSlice {
  smallCellStudy: {
    gridMode: string | null;
    smallCellCount: number | null;
    redistributionRelativeMassError: number | null;
    constantStateMaximumError: number | null;
    sourceDimensions: readonly number[] | null;
    collisionDimensions: readonly number[] | null;
    gpuPrebuildMembershipCount: number | null;
    gpuPrebuildStorageBytes: number | null;
    gpuPrebuildMaxNeighborhoodSize: number | null;
    warnings: string[];
  } | null;
  smallCellGpuRhs: {
    smallCellCount: number | null;
    rawRhsL2: number | null;
    clampConservation: number | null;
    redistributedConservation: number | null;
    redistributedMirrorL1: number | null;
    residualL2Ratio: number | null;
    readbackByteLength: number | null;
    totalCpuMilliseconds: number | null;
    warnings: string[];
  } | null;
  pressureConvergence: {
    recommendedIterations: number | null;
    residualFloorL2: number | null;
    firstResidualL2: number | null;
    lastResidualL2: number | null;
    rawRhsL2: number | null;
    sampleCount: number | null;
    totalCpuMilliseconds: number | null;
    readbackCpuMilliseconds: number | null;
    warnings: string[];
  } | null;
}

export interface AgentDebugCampaignSlice {
  outcome: string;
  preset: string;
  quality: string;
  runtimeProfile: string;
  recommendationMethod: string;
  checks: Array<{ id: string; status: string; message: string; measured?: number; threshold?: number }>;
  summary: {
    relativePenetrationRatioMax: number;
    smokeInsideSolidRatioMax: number;
    interfaceDivergenceLInfMax: number;
    linearSpeedTrackingErrorP95: number;
    angularSpeedTrackingErrorP95: number;
    fpsP50: number;
    gpuComputeP95MsP50: number;
    droppedSimulationSecondsMax: number;
  } | null;
  warnings: string[];
  errors: string[];
  restorationSucceeded: boolean | null;
}

export interface AgentDebugHints {
  /** One-line agent-facing diagnosis. */
  headline: string;
  /** Ordered next actions for a coding agent. */
  nextActions: string[];
  /** Soft severity for triage. */
  severity: 'ok' | 'attention' | 'blocked';
}

export interface AgentDebugSnapshot {
  schemaVersion: typeof AGENT_DEBUG_SNAPSHOT_SCHEMA_VERSION;
  method: typeof AGENT_DEBUG_SNAPSHOT_METHOD;
  generatedAt: string;
  applicationVersion: string;
  apiVersion: number;
  environment: {
    userAgent: string;
    platform: string;
    language: string;
    hardwareConcurrency: number | null;
    deviceMemoryGiB: number | null;
    secureContext: boolean;
    webgpu: boolean;
    adapterVendor: string | null;
    adapterArchitecture: string | null;
    adapterDevice: string | null;
    adapterDescription: string | null;
    adapterIsFallback: boolean | null;
  };
  runtime: {
    backend: string;
    quality: VolumeQuality | string;
    status: RuntimeStatus | { phase: string; message: string };
    busy: AgentDebugBusyFlags;
    anyBusy: boolean;
    readyForCampaign: boolean;
  };
  metrics: AgentDebugMetricsSlice | null;
  emitter: {
    selectedEmitterId: string | null;
    emitterCount: number;
    activeEmitterCount: number;
  } | null;
  lastRigidMotionCampaign: AgentDebugCampaignSlice | null;
  lastRigidMotionDiagnostic: {
    capturedAtSimulationTime: number;
    linearSpeed: number;
    angularSpeed: number;
    relativePenetrationRatio: number;
    smokeInsideSolidRatio: number;
    interfaceDivergenceLInf: number;
    wallCoupling: number;
    method: string;
  } | null;
  lastDiagnostics: AgentDebugDiagnosticSlice;
  /** Last sparse CPU lifecycle facts; bounded upstream and never contains GPU resources. */
  recentRuntimeEvents: readonly RuntimeEvent[];
  hints: AgentDebugHints;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function pickGrid3(
  value: unknown,
): readonly [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return [0, 0, 0];
  return [finite(value[0]), finite(value[1]), finite(value[2])];
}

function pickMetrics(metrics: VolumeMetrics | null | undefined): AgentDebugMetricsSlice | null {
  if (!metrics || typeof metrics !== 'object') return null;
  return {
    fps: finite(metrics.fps),
    frameCpuMs: finite(metrics.frameCpuMs),
    frameCpuP50Ms: finite(metrics.frameCpuP50Ms),
    frameCpuP95Ms: finite(metrics.frameCpuP95Ms),
    frameIntervalMs: finite(metrics.frameIntervalMs),
    frameIntervalP50Ms: finite(metrics.frameIntervalP50Ms),
    frameIntervalP95Ms: finite(metrics.frameIntervalP95Ms),
    simulationCpuMs: finite(metrics.simulationCpuMs),
    simulationCpuP95Ms: finite(metrics.simulationCpuP95Ms),
    renderCpuMs: finite(metrics.renderCpuMs),
    renderCpuP95Ms: finite(metrics.renderCpuP95Ms),
    gpuTimingStatus: String(metrics.gpuTimingStatus ?? 'unknown'),
    gpuComputeMs: finite(metrics.gpuComputeMs),
    gpuComputeP50Ms: finite(metrics.gpuComputeP50Ms),
    gpuComputeP95Ms: finite(metrics.gpuComputeP95Ms),
    gpuRenderMs: finite(metrics.gpuRenderMs),
    gpuRenderP50Ms: finite(metrics.gpuRenderP50Ms),
    gpuRenderP95Ms: finite(metrics.gpuRenderP95Ms),
    gpuTimingSamples: finite(metrics.gpuTimingSamples),
    droppedSimulationSeconds: finite(metrics.droppedSimulationSeconds),
    overloadFrames: finite(metrics.overloadFrames),
    substeps: finite(metrics.substeps),
    dispatches: finite(metrics.dispatches),
    pressureIterations: finite(metrics.pressureIterations),
    raySteps: finite(metrics.raySteps),
    renderScale: finite(metrics.renderScale),
    emissionEnabled: Boolean(metrics.emissionEnabled),
    emittedSampleWork: finite(metrics.emittedSampleWork),
    activeEmitterSlots: finite(metrics.activeEmitterSlots),
    resolveDispatched: Boolean(metrics.resolveDispatched),
    grid: pickGrid3(metrics.grid),
    collisionGrid: pickGrid3(metrics.collisionGrid),
    collisionStatus: String(metrics.collisionStatus ?? 'unknown'),
    collisionEnabled: Boolean(metrics.collisionEnabled),
    collisionRevision: finite(metrics.collisionRevision),
    collisionSolidVoxelCount: finite(metrics.collisionSolidVoxelCount),
    collisionMotionActive: Boolean(metrics.collisionMotionActive),
    collisionMotionMethod: String(metrics.collisionMotionMethod ?? ''),
    collisionMotionLinearSpeed: finite(metrics.collisionMotionLinearSpeed),
    collisionMotionAngularSpeed: finite(metrics.collisionMotionAngularSpeed),
    collisionMotionWallCoupling: finite(metrics.collisionMotionWallCoupling),
    collisionMotionFallbackReason: metrics.collisionMotionFallbackReason ?? null,
    collisionFaceApertureRequestedMode: String(metrics.collisionFaceApertureRequestedMode ?? ''),
    collisionFaceApertureMode: String(metrics.collisionFaceApertureMode ?? ''),
    collisionFaceApertureMethod: String(metrics.collisionFaceApertureMethod ?? ''),
    collisionFaceApertureFallbackApplied: Boolean(metrics.collisionFaceApertureFallbackApplied),
    collisionFaceApertureFallbackReason: metrics.collisionFaceApertureFallbackReason ?? null,
    estimatedWorkingSetMiB: finite(metrics.estimatedWorkingSetMiB),
  };
}

function optionalFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function pickDiagnostics(input: {
  smallCellStudyReport?: Record<string, unknown> | null;
  smallCellGpuRhsReport?: Record<string, unknown> | null;
  pressureConvergenceReport?: Record<string, unknown> | null;
}): AgentDebugDiagnosticSlice {
  const study = input.smallCellStudyReport ?? null;
  const rhs = input.smallCellGpuRhsReport ?? null;
  const pressure = input.pressureConvergenceReport ?? null;
  const studyNeighborhoods = (study?.neighborhoods ?? null) as Record<string, unknown> | null;
  const studyCase = (study?.manufacturedCase ?? null) as Record<string, unknown> | null;
  const clamp = (rhs?.clamp ?? null) as Record<string, unknown> | null;
  const redis = (rhs?.redistributed ?? null) as Record<string, unknown> | null;
  const redisVs = (rhs?.redistributedVsClamp ?? null) as Record<string, unknown> | null;
  const samples = Array.isArray(pressure?.samples) ? pressure.samples as Array<Record<string, unknown>> : [];
  const first = samples[0] ?? null;
  const last = samples[samples.length - 1] ?? null;
  const firstResidual = (first?.residual as Record<string, unknown> | undefined)?.allFluidCells as
    | Record<string, unknown>
    | undefined;
  const lastResidual = (last?.residual as Record<string, unknown> | undefined)?.allFluidCells as
    | Record<string, unknown>
    | undefined;

  return {
    smallCellStudy: study
      ? {
        gridMode: study.gridMode != null ? String(study.gridMode) : null,
        smallCellCount: optionalFinite(studyNeighborhoods?.smallCellCount),
        redistributionRelativeMassError: optionalFinite(studyCase?.redistributionRelativeMassError),
        constantStateMaximumError: optionalFinite(studyCase?.constantStateMaximumError),
        sourceDimensions: Array.isArray(study.sourceDimensions)
          ? (study.sourceDimensions as number[]).map((v) => finite(v))
          : Array.isArray(study.dimensions)
            ? (study.dimensions as number[]).map((v) => finite(v))
            : null,
        collisionDimensions: Array.isArray(study.collisionDimensions)
          ? (study.collisionDimensions as number[]).map((v) => finite(v))
          : null,
        gpuPrebuildMembershipCount: optionalFinite(
          (study.gpuPrebuildFeasibility as Record<string, unknown> | undefined)?.membershipCount,
        ),
        gpuPrebuildStorageBytes: optionalFinite(
          ((study.gpuPrebuildFeasibility as Record<string, unknown> | undefined)?.storageBytes as
            | Record<string, unknown>
            | undefined)?.total,
        ),
        gpuPrebuildMaxNeighborhoodSize: optionalFinite(
          (study.gpuPrebuildFeasibility as Record<string, unknown> | undefined)?.maximumNeighborhoodSize,
        ),
        warnings: Array.isArray(study.warnings) ? study.warnings.map(String) : [],
      }
      : null,
    smallCellGpuRhs: rhs
      ? {
        smallCellCount: optionalFinite(rhs.smallCellCount),
        rawRhsL2: optionalFinite((rhs.rawRhs as Record<string, unknown> | undefined)?.l2),
        clampConservation: optionalFinite(clamp?.gpuRelativeConservationError),
        redistributedConservation: optionalFinite(redis?.gpuRelativeConservationError),
        redistributedMirrorL1: optionalFinite(
          (redis?.gpuVsCpuMirror as Record<string, unknown> | undefined)?.relativeL1Error,
        ),
        residualL2Ratio: optionalFinite(redisVs?.pressureResidualL2Ratio),
        readbackByteLength: optionalFinite(
          (rhs.readback as Record<string, unknown> | undefined)?.byteLength,
        ),
        totalCpuMilliseconds: optionalFinite(
          (rhs.timings as Record<string, unknown> | undefined)?.totalCpuMilliseconds,
        ),
        warnings: Array.isArray(rhs.warnings) ? rhs.warnings.map(String) : [],
      }
      : null,
    pressureConvergence: pressure
      ? {
        recommendedIterations: optionalFinite(pressure.recommendedIterations),
        residualFloorL2: optionalFinite(
          (pressure.residualFloor as Record<string, unknown> | undefined)?.l2,
        ),
        firstResidualL2: optionalFinite(firstResidual?.l2),
        lastResidualL2: optionalFinite(lastResidual?.l2),
        rawRhsL2: optionalFinite(
          (pressure.rawRhs as Record<string, unknown> | undefined)?.l2,
        ),
        sampleCount: samples.length || null,
        totalCpuMilliseconds: optionalFinite(
          (pressure.timings as Record<string, unknown> | undefined)?.totalCpuMilliseconds,
        ),
        readbackCpuMilliseconds: optionalFinite(
          (pressure.timings as Record<string, unknown> | undefined)?.readbackCpuMilliseconds,
        ),
        warnings: Array.isArray(pressure.warnings) ? pressure.warnings.map(String) : [],
      }
      : null,
  };
}

function pickCampaign(report: RigidMotionCampaignReport | null | undefined): AgentDebugCampaignSlice | null {
  if (!report) return null;
  const samples = report.samples ?? [];
  const droppedMax = samples.reduce(
    (max, sample) => Math.max(max, finite(sample.runtime?.droppedSimulationSeconds)),
    0,
  );
  return {
    outcome: report.outcome,
    preset: report.options?.preset ?? 'unknown',
    quality: report.quality,
    runtimeProfile: report.options?.runtimeProfile ?? 'unknown',
    recommendationMethod: report.recommendationMethod,
    checks: (report.checks ?? []).map((check) => ({
      id: check.id,
      status: check.status,
      message: check.message,
      measured: check.measured,
      threshold: check.threshold,
    })),
    summary: report.summary
      ? {
        relativePenetrationRatioMax: finite(report.summary.relativePenetrationRatio?.maximum),
        smokeInsideSolidRatioMax: finite(report.summary.smokeInsideSolidRatio?.maximum),
        interfaceDivergenceLInfMax: finite(report.summary.interfaceDivergenceLInf?.maximum),
        linearSpeedTrackingErrorP95: finite(report.summary.linearSpeedTrackingError?.p95),
        angularSpeedTrackingErrorP95: finite(report.summary.angularSpeedTrackingError?.p95),
        fpsP50: finite(report.summary.fps?.p50),
        gpuComputeP95MsP50: finite(report.summary.gpuComputeP95Ms?.p50),
        droppedSimulationSecondsMax: droppedMax,
      }
      : null,
    warnings: [...(report.warnings ?? [])],
    errors: [...(report.errors ?? [])],
    restorationSucceeded: report.restoration?.succeeded ?? null,
  };
}

function pickDiagnostic(
  report: VolumeRigidMotionBoundaryDiagnosticReport | null | undefined,
): AgentDebugSnapshot['lastRigidMotionDiagnostic'] {
  if (!report) return null;
  return {
    capturedAtSimulationTime: finite(report.capturedAtSimulationTime),
    linearSpeed: finite(report.motion?.linearSpeed),
    angularSpeed: finite(report.motion?.angularSpeed),
    relativePenetrationRatio: finite(report.relativeToWall?.penetrationSampleRatio),
    smokeInsideSolidRatio: finite(report.interior?.smokeInsideSolidRatio),
    interfaceDivergenceLInf: finite(report.divergence?.interfaceLInf),
    wallCoupling: finite(report.motion?.wallCoupling),
    method: String(report.method ?? ''),
  };
}

export function buildAgentDebugHints(input: {
  backend: string;
  status: { phase: string; message: string };
  anyBusy: boolean;
  readyForCampaign: boolean;
  metrics: AgentDebugMetricsSlice | null;
  campaign: AgentDebugCampaignSlice | null;
  diagnostics?: AgentDebugDiagnosticSlice | null;
  selectedEmitterId: string | null;
}): AgentDebugHints {
  const nextActions: string[] = [];
  let severity: AgentDebugHints['severity'] = 'ok';
  let headline = 'Runtime prêt pour une campagne ou un diagnostic ponctuel.';

  if (input.backend !== 'volume3d') {
    severity = 'blocked';
    headline = `Backend actif = ${input.backend} (Volume3D requis pour le mouvement rigide).`;
    nextActions.push('Basculer le backend sur Volume3D avant de relancer la campagne.');
  } else if (input.status.phase === 'error') {
    severity = 'blocked';
    headline = `Runtime en phase error: ${input.status.message}`;
    nextActions.push('Lire le message de status et la console navigateur (WebGPU / device lost).');
    nextActions.push('Relancer via `npm run build && npm run preview` si le HMR a laissé un device mort.');
  } else if (!input.readyForCampaign) {
    severity = 'attention';
    headline = input.anyBusy
      ? 'Une opération longue est encore en cours.'
      : `Pas encore prêt (phase=${input.status.phase}).`;
    nextActions.push('Attendre `waitUntilReady()` ou poller `getState().status.phase === "ready"`.');
  } else if (!input.selectedEmitterId) {
    severity = 'attention';
    headline = 'Aucun émetteur sélectionné — la campagne rigide échouera.';
    nextActions.push('Sélectionner un émetteur (théière par défaut) avant runRigidMotionCampaign.');
  }

  if (input.metrics) {
    if (input.metrics.gpuRenderP95Ms > 16.7 && input.metrics.gpuRenderP95Ms >= input.metrics.gpuComputeP95Ms) {
      if (severity === 'ok') severity = 'attention';
      if (severity !== 'blocked') {
        headline = `GPU render p95 ${input.metrics.gpuRenderP95Ms.toFixed(1)} ms — raymarch / composite.`;
      }
      nextActions.push(
        `Baisser raySteps (actuel ${input.metrics.raySteps}) ou renderScale (${input.metrics.renderScale}) ; getPerformanceSnapshot().advice.`,
      );
    }
    if (input.metrics.gpuComputeP95Ms > 16.7) {
      if (severity === 'ok') severity = 'attention';
      if (severity !== 'blocked' && input.metrics.gpuRenderP95Ms <= input.metrics.gpuComputeP95Ms) {
        headline = `GPU compute p95 ${input.metrics.gpuComputeP95Ms.toFixed(1)} ms > budget 60 Hz.`;
      }
      nextActions.push(
        'Relancer avec `runtimeProfile: "lite"` (défaut) ou qualité `safe` pour isoler le coût de rendu.',
      );
      nextActions.push(
        'Comparer `validation-artifacts/*/campaign-*.json` via `npm run rigid-motion-campaign:analyze -- <dir>`.',
      );
    }
    if (
      input.metrics.emissionEnabled
      && !input.metrics.resolveDispatched
      && input.metrics.activeEmitterSlots === 0
      && input.metrics.fps > 0
    ) {
      if (severity === 'ok') severity = 'attention';
      nextActions.push(
        'Aucun resolve d’émission — vérifier emissionEnabled, lifecycle allumé, envelope > 0.',
      );
    }
    if (!input.metrics.collisionEnabled || input.metrics.collisionStatus !== 'ready') {
      severity = severity === 'blocked' ? 'blocked' : 'attention';
      nextActions.push(
        `Collision enabled=${input.metrics.collisionEnabled} status=${input.metrics.collisionStatus}`
        + ' — `prepareCollisionDiagnostics` ou `rebuildCollisionForRigidReference` avant diagnostics.',
      );
    }
    if (input.metrics.collisionStatus === 'error' || input.metrics.collisionStatus === 'building') {
      severity = severity === 'blocked' ? 'blocked' : 'attention';
      nextActions.push(`Collision status=${input.metrics.collisionStatus} — attendre ready ou reconstruire.`);
    }
    if (input.metrics.collisionFaceApertureFallbackApplied) {
      if (severity === 'ok') severity = 'attention';
      nextActions.push(
        `Aperture fallback ${input.metrics.collisionFaceApertureRequestedMode}`
        + `→${input.metrics.collisionFaceApertureMode}`
        + (input.metrics.collisionFaceApertureFallbackReason
          ? `: ${input.metrics.collisionFaceApertureFallbackReason}`
          : ''),
      );
    }
    if (input.metrics.collisionMotionFallbackReason) {
      severity = severity === 'blocked' ? 'blocked' : 'attention';
      nextActions.push(
        `Fallback mouvement: ${input.metrics.collisionMotionFallbackReason}`,
      );
    }
  }

  const diagnostics = input.diagnostics;
  if (diagnostics?.smallCellGpuRhs) {
    const rhs = diagnostics.smallCellGpuRhs;
    if (rhs.rawRhsL2 != null && rhs.rawRhsL2 <= 1e-6) {
      if (severity === 'ok') severity = 'attention';
      nextActions.push(
        'Dernier RHS GPU: rawL2 ~0 — relancer avec prepareCollisionDiagnostics + impulse fixture.',
      );
    }
    if (rhs.redistributedMirrorL1 != null && rhs.redistributedMirrorL1 > 1e-2) {
      if (severity === 'ok') severity = 'attention';
      nextActions.push(
        `Miroir one-ring L1 ${rhs.redistributedMirrorL1.toExponential(2)} élevé — vérifier apertures/resample.`,
      );
    }
  }
  if (diagnostics?.smallCellStudy) {
    const study = diagnostics.smallCellStudy;
    if ((study.smallCellCount ?? 0) === 0 && study.gridMode === 'collision') {
      nextActions.push(
        'Oracle WSR collision: 0 small cells — utiliser `runSmallCellConservationStudy({ grid: "fluid-resampled" })`.',
      );
    }
    if ((study.smallCellCount ?? 0) === 0 && study.gridMode === 'fluid-resampled') {
      if (severity === 'ok') severity = 'attention';
      nextActions.push(
        'Oracle WSR fluide: encore 0 small cells — géométrie/seuil sans partial cells exploitables.',
      );
    }
    if (
      study.gpuPrebuildMaxNeighborhoodSize != null
      && study.gpuPrebuildMaxNeighborhoodSize > 16
    ) {
      nextActions.push(
        `CSR prebuild: voisinage max ${study.gpuPrebuildMaxNeighborhoodSize} > clamp GPU 16 — tronquer ou relever le budget avant prototype TSL.`,
      );
    }
  }
  if (diagnostics?.pressureConvergence) {
    const pressure = diagnostics.pressureConvergence;
    if (
      pressure.firstResidualL2 != null
      && pressure.lastResidualL2 != null
      && pressure.firstResidualL2 > 0
      && (pressure.firstResidualL2 - pressure.lastResidualL2) / pressure.firstResidualL2 < 0.05
    ) {
      nextActions.push(
        `Convergence pression: réduction <5 % sur le sweep (first=${pressure.firstResidualL2.toExponential(2)}, last=${pressure.lastResidualL2.toExponential(2)}).`,
      );
    }
  }

  if (input.campaign) {
    if (input.campaign.outcome === 'no-go') {
      severity = 'blocked';
      headline = `Dernière campagne NO-GO (${input.campaign.preset}).`;
      const failed = input.campaign.checks.filter((check) => check.status === 'fail');
      for (const check of failed.slice(0, 4)) {
        nextActions.push(`Check fail ${check.id}: ${check.message}`);
      }
      if (input.campaign.errors[0]) nextActions.push(input.campaign.errors[0]);
    } else if (input.campaign.outcome === 'conditional-go') {
      if (severity === 'ok') {
        severity = 'attention';
        headline = `Dernière campagne GO conditionnel (${input.campaign.preset}).`;
      }
      const warned = input.campaign.checks.filter((check) => check.status === 'warning');
      for (const check of warned.slice(0, 3)) {
        nextActions.push(`Check warning ${check.id}: measured=${check.measured} threshold=${check.threshold}`);
      }
    } else if (severity === 'ok') {
      headline = `Dernière campagne GO (${input.campaign.preset}, profile=${input.campaign.runtimeProfile}).`;
    }

    if (
      input.campaign.summary
      && input.campaign.summary.gpuComputeP95MsP50 > 30
    ) {
      nextActions.push(
        `Campagne GPU p50 ${input.campaign.summary.gpuComputeP95MsP50.toFixed(1)} ms — profil lite + Jacobi 8 déjà appliqués ; grille Safe pour gain supplémentaire.`,
      );
    }
  }

  if (nextActions.length === 0) {
    nextActions.push(
      'getRuntimeHealth() entre campagnes ; dumpDebugSnapshot() pour triage ; runRigidMotionCampaign({ preset, sampleCount: 5 }).',
    );
    nextActions.push(
      'Soak lite: npm run rigid-motion-campaign:soak -- --url http://127.0.0.1:4180 --quality safe --repeats 3',
    );
    nextActions.push(
      'Diagnostics volume: prepareCollisionDiagnostics → pressure/RHS/tri-compare ; volume-diagnostics:cost si besoin.',
    );
  }

  // De-dupe while preserving order.
  const uniqueActions = [...new Set(nextActions)].slice(0, 8);
  return { headline, nextActions: uniqueActions, severity };
}

export function createAgentDebugSnapshot(input: {
  applicationVersion: string;
  apiVersion: number;
  backend: string;
  quality: VolumeQuality | string;
  status: RuntimeStatus | { phase: string; message: string };
  busy: AgentDebugBusyFlags;
  metrics?: VolumeMetrics | null;
  emitterScene?: {
    selectedEmitterId?: string | null;
    emitters?: readonly unknown[];
    activeEmitterCount?: number;
  } | null;
  rigidMotionCampaignReport?: RigidMotionCampaignReport | null;
  rigidMotionDiagnosticReport?: VolumeRigidMotionBoundaryDiagnosticReport | null;
  smallCellStudyReport?: Record<string, unknown> | null;
  smallCellGpuRhsReport?: Record<string, unknown> | null;
  pressureConvergenceReport?: Record<string, unknown> | null;
  environment?: Partial<AgentDebugSnapshot['environment']>;
  recentRuntimeEvents?: readonly RuntimeEvent[];
}): AgentDebugSnapshot {
  const busy = input.busy;
  const anyBusy = Object.values(busy).some(Boolean);
  const phase = input.status?.phase ?? 'unknown';
  const readyForCampaign = input.backend === 'volume3d'
    && phase === 'ready'
    && !anyBusy;
  let metrics = pickMetrics(input.metrics ?? null);
  const campaign = pickCampaign(input.rigidMotionCampaignReport ?? null);
  const lastDiagnostics = pickDiagnostics({
    smallCellStudyReport: input.smallCellStudyReport ?? null,
    smallCellGpuRhsReport: input.smallCellGpuRhsReport ?? null,
    pressureConvergenceReport: input.pressureConvergenceReport ?? null,
  });
  // After a campaign restore, React metric state can briefly read as zeros.
  // Prefer the last campaign sample runtime when the live slice is empty.
  if (
    metrics
    && metrics.fps <= 0
    && metrics.gpuComputeP95Ms <= 0
    && campaign?.summary
  ) {
    metrics = {
      ...metrics,
      fps: campaign.summary.fpsP50 || metrics.fps,
      gpuComputeP95Ms: campaign.summary.gpuComputeP95MsP50 || metrics.gpuComputeP95Ms,
      droppedSimulationSeconds:
        campaign.summary.droppedSimulationSecondsMax || metrics.droppedSimulationSeconds,
    };
  }
  const selectedEmitterId = input.emitterScene?.selectedEmitterId ?? null;
  const emitterCount = Array.isArray(input.emitterScene?.emitters)
    ? input.emitterScene!.emitters!.length
    : 0;
  const activeEmitterCount = finite(input.emitterScene?.activeEmitterCount, emitterCount);

  const capabilities = input.metrics?.capabilities ?? null;
  const envDefaults: AgentDebugSnapshot['environment'] = {
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    platform: typeof navigator !== 'undefined' ? navigator.platform : '',
    language: typeof navigator !== 'undefined' ? navigator.language : '',
    hardwareConcurrency: typeof navigator !== 'undefined'
      ? (navigator.hardwareConcurrency ?? null)
      : null,
    deviceMemoryGiB: typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null)
      : null,
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    webgpu: typeof navigator !== 'undefined' && typeof navigator.gpu !== 'undefined',
    adapterVendor: capabilities?.adapterVendor ?? null,
    adapterArchitecture: capabilities?.adapterArchitecture ?? null,
    adapterDevice: capabilities?.adapterDevice ?? null,
    adapterDescription: capabilities?.adapterDescription ?? null,
    adapterIsFallback: capabilities?.adapterIsFallback ?? null,
  };

  return {
    schemaVersion: AGENT_DEBUG_SNAPSHOT_SCHEMA_VERSION,
    method: AGENT_DEBUG_SNAPSHOT_METHOD,
    generatedAt: new Date().toISOString(),
    applicationVersion: input.applicationVersion,
    apiVersion: input.apiVersion,
    environment: { ...envDefaults, ...input.environment },
    runtime: {
      backend: input.backend,
      quality: input.quality,
      status: input.status,
      busy,
      anyBusy,
      readyForCampaign,
    },
    metrics,
    emitter: input.emitterScene
      ? {
        selectedEmitterId,
        emitterCount,
        activeEmitterCount,
      }
      : null,
    lastRigidMotionCampaign: campaign,
    lastRigidMotionDiagnostic: pickDiagnostic(input.rigidMotionDiagnosticReport ?? null),
    lastDiagnostics,
    recentRuntimeEvents: (input.recentRuntimeEvents ?? []).slice(-40),
    hints: buildAgentDebugHints({
      backend: input.backend,
      status: {
        phase: String(phase),
        message: String(input.status?.message ?? ''),
      },
      anyBusy,
      readyForCampaign,
      metrics,
      campaign,
      diagnostics: lastDiagnostics,
      selectedEmitterId,
    }),
  };
}
