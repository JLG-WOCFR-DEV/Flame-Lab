/**
 * Offline / pure analysis of rigid-motion campaign speed-tracking samples.
 * No GPU. Used by unit tests and agent artifact scripts.
 */

import type { RigidMotionCampaignReport, RigidMotionCampaignSample } from './rigidMotionValidationCampaign.ts';
import {
  createRigidMotionSpeedTrackingFloors,
  selectRigidMotionSpeedTrackingErrors,
} from './rigidMotionValidationCampaign.ts';

export const RIGID_MOTION_TRACKING_DIAGNOSTIC_METHOD =
  'rigid-motion-speed-tracking-sample-breakdown-v1' as const;

export type RigidMotionTrackingSampleClass =
  | 'below-floor'
  | 'active-ok'
  | 'active-high';

export interface RigidMotionTrackingSampleRow {
  index: number;
  phase: number;
  expectedLinearSpeed: number;
  measuredLinearSpeed: number;
  linearRelativeError: number;
  expectedAngularSpeed: number;
  measuredAngularSpeed: number;
  angularRelativeError: number;
  linearClass: RigidMotionTrackingSampleClass;
  angularClass: RigidMotionTrackingSampleClass;
  compoundMotion: boolean;
}

export interface RigidMotionTrackingDiagnosticReport {
  schemaVersion: 1;
  method: typeof RIGID_MOTION_TRACKING_DIAGNOSTIC_METHOD;
  generatedAt: string;
  quality: string;
  preset: string;
  runtimeProfile: string;
  threshold: number;
  floors: {
    peakLinear: number;
    peakAngular: number;
    linearFloor: number;
    angularFloor: number;
  };
  activeErrorP95: number;
  activeErrorMax: number;
  samples: RigidMotionTrackingSampleRow[];
  summary: {
    activeLinearCount: number;
    activeAngularCount: number;
    highLinearCount: number;
    highAngularCount: number;
    maxLinearError: number;
    maxAngularError: number;
    compoundHighError: boolean;
  };
  interpretation: {
    userTriggered: true;
    offlineOnly: true;
    hypothesisCompoundSafeNoise: string;
  };
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function classFor(
  expected: number,
  error: number,
  floor: number,
  threshold: number,
): RigidMotionTrackingSampleClass {
  if (expected < floor) return 'below-floor';
  if (error > threshold) return 'active-high';
  return 'active-ok';
}

export function analyzeRigidMotionCampaignTracking(
  report: Pick<
    RigidMotionCampaignReport,
    'quality' | 'options' | 'samples' | 'effectiveThresholds'
  > & {
    options: RigidMotionCampaignReport['options'];
    samples: readonly RigidMotionCampaignSample[];
  },
  now: () => string = () => new Date().toISOString(),
): RigidMotionTrackingDiagnosticReport {
  const options = report.options;
  const floors = createRigidMotionSpeedTrackingFloors(report.samples, options);
  const threshold = finite(
    report.effectiveThresholds?.speedTrackingWarningRatio
      ?? options.speedTrackingWarningRatio,
    0.25,
  );
  const active = selectRigidMotionSpeedTrackingErrors(report.samples, options);
  const sorted = [...active].filter(Number.isFinite).sort((a, b) => a - b);
  const p95 = sorted.length === 0
    ? 0
    : sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)];
  const activeMax = sorted.length === 0 ? 0 : sorted[sorted.length - 1];

  const samples: RigidMotionTrackingSampleRow[] = report.samples.map((sample) => {
    const expectedLinear = finite(sample.trajectory.linearSpeed);
    const expectedAngular = finite(sample.trajectory.angularSpeed);
    const linearError = finite(sample.speedTracking.linearRelativeError);
    const angularError = finite(sample.speedTracking.angularRelativeError);
    return {
      index: sample.index,
      phase: sample.phase,
      expectedLinearSpeed: expectedLinear,
      measuredLinearSpeed: finite(sample.speedTracking.measuredLinearSpeed),
      linearRelativeError: linearError,
      expectedAngularSpeed: expectedAngular,
      measuredAngularSpeed: finite(sample.speedTracking.measuredAngularSpeed),
      angularRelativeError: angularError,
      linearClass: classFor(expectedLinear, linearError, floors.linearFloor, threshold),
      angularClass: classFor(expectedAngular, angularError, floors.angularFloor, threshold),
      compoundMotion: expectedLinear > 1e-6 && expectedAngular > 1e-6,
    };
  });

  const highLinearCount = samples.filter((row) => row.linearClass === 'active-high').length;
  const highAngularCount = samples.filter((row) => row.angularClass === 'active-high').length;
  const compoundHighError = samples.some(
    (row) => row.compoundMotion
      && (row.linearClass === 'active-high' || row.angularClass === 'active-high'),
  );

  return {
    schemaVersion: 1,
    method: RIGID_MOTION_TRACKING_DIAGNOSTIC_METHOD,
    generatedAt: now(),
    quality: report.quality,
    preset: options.preset,
    runtimeProfile: options.runtimeProfile,
    threshold,
    floors: {
      peakLinear: floors.peakLinear,
      peakAngular: floors.peakAngular,
      linearFloor: Number.isFinite(floors.linearFloor) ? floors.linearFloor : 0,
      angularFloor: Number.isFinite(floors.angularFloor) ? floors.angularFloor : 0,
    },
    activeErrorP95: p95,
    activeErrorMax: activeMax,
    samples,
    summary: {
      activeLinearCount: samples.filter((row) => row.linearClass !== 'below-floor').length,
      activeAngularCount: samples.filter((row) => row.angularClass !== 'below-floor').length,
      highLinearCount,
      highAngularCount,
      maxLinearError: samples.reduce((max, row) => Math.max(max, row.linearRelativeError), 0),
      maxAngularError: samples.reduce((max, row) => Math.max(max, row.angularRelativeError), 0),
      compoundHighError,
    },
    interpretation: {
      userTriggered: true,
      offlineOnly: true,
      hypothesisCompoundSafeNoise:
        'Sur grille Safe, le preset combined cumule translation+rotation sur des voxels grossiers ; '
        + 'les erreurs relatives actives y sont souvent plus élevées que translation-only ou rotation-only '
        + 'sans impliquer un NO-GO structurel. Comparer les axes purs avant de traiter un bug de projection.',
    },
  };
}
