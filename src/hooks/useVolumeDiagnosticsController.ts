import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { sanitizeVolumeApertureCalibrationOptions } from '../diagnostics/apertureCalibration';
import {
  createVolumeBrowserBaselineOptions,
  type VolumeBrowserBaselinePreset,
} from '../diagnostics/browserBaseline';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import {
  VOLUME_BROWSER_BASELINE_FIXTURE_LABELS,
} from '../volume/collisionFixtureCatalog';
import type { GeometricApertureReferenceReport } from '../volume/geometricFaceFractions';
import type { SmallCellOwnershipCsrDiagnosticReport } from '../volume/smallCellOwnershipRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import {
  createRigidMotionTrajectoryOptions,
  type RigidMotionTrajectoryPreset,
} from '../volume/rigidMotionTrajectory';
import {
  resolveRigidMotionCampaignOptions,
} from './volumeDiagnosticsCampaignOptions';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../volume/smallCellGpuRhsDiagnostics';
import type { VolumeSmallCellStudyReport } from '../volume/smallCellStateRedistribution';
import type {
  RigidMotionCampaignArtifact,
  RigidMotionCampaignOptions,
  RigidMotionCampaignRuntimeProfile,
} from '../volume/rigidMotionValidationCampaign';
import type {
  RuntimeStatus,
  VolumeApertureCalibrationArtifact,
  VolumeApertureCalibrationOptions,
  VolumeBrowserBaselineArtifact,
  VolumeBrowserBaselineFixture,
  VolumeBrowserBaselineOptions,
  VolumeCollisionValidationReport,
} from '../types';
import type {
  VolumeOperationKind,
  VolumeOperationToken,
} from '../operations/volumeOperationCoordinator';

export interface RuntimeDiagnosticReports {
  collisionValidation: VolumeCollisionValidationReport | null;
  apertureCalibrationArtifact: VolumeApertureCalibrationArtifact | null;
  geometricApertureReport: GeometricApertureReferenceReport | null;
  smallCellStudyReport: VolumeSmallCellStudyReport | null;
  smallCellGpuRhsReport: VolumeSmallCellGpuRhsDiagnosticReport | null;
  ownershipCsrReport: SmallCellOwnershipCsrDiagnosticReport | null;
  pressureConvergenceReport: VolumePressureConvergenceDiagnosticReport | null;
  rigidMotionDiagnosticReport: VolumeRigidMotionBoundaryDiagnosticReport | null;
  rigidMotionCampaignArtifact: RigidMotionCampaignArtifact | null;
}

const EMPTY_RUNTIME_DIAGNOSTIC_REPORTS: RuntimeDiagnosticReports = {
  collisionValidation: null,
  apertureCalibrationArtifact: null,
  geometricApertureReport: null,
  smallCellStudyReport: null,
  smallCellGpuRhsReport: null,
  ownershipCsrReport: null,
  pressureConvergenceReport: null,
  rigidMotionDiagnosticReport: null,
  rigidMotionCampaignArtifact: null,
};

type RuntimeDiagnosticAction = {
  [Key in keyof RuntimeDiagnosticReports]: {
    type: 'set';
    key: Key;
    value: RuntimeDiagnosticReports[Key];
  }
}[keyof RuntimeDiagnosticReports] | { type: 'reset' };

function runtimeDiagnosticReducer(
  state: RuntimeDiagnosticReports,
  action: RuntimeDiagnosticAction,
): RuntimeDiagnosticReports {
  if (action.type === 'reset') return EMPTY_RUNTIME_DIAGNOSTIC_REPORTS;
  return { ...state, [action.key]: action.value };
}

export interface VolumeOperationAccess {
  tryBegin(kind: VolumeOperationKind): VolumeOperationToken | null;
  require(kind: VolumeOperationKind): VolumeOperationToken;
  finish(token: VolumeOperationToken): boolean;
}

/**
 * Scene operations retain their generation guard in App. Diagnostics that
 * preserve and restore a scene use this narrow bridge instead of creating a
 * second operation coordinator.
 */
export interface VolumeSceneOperationAccess {
  begin(message: string, kind?: VolumeOperationKind): number;
  isCurrent(operationId: number): boolean;
  finish(operationId: number, message: string, sceneMessage?: string): void;
  fail(operationId: number, error: unknown, fallback: string): void;
}

export interface VolumeDiagnosticsControllerOptions {
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  operations: VolumeOperationAccess;
  sceneOperations: VolumeSceneOperationAccess;
  waitForVolumeIdle(timeoutMs?: number): Promise<void>;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
  initialBrowserBaselineFixture: VolumeBrowserBaselineFixture;
  initialRigidMotionCampaignPreset: RigidMotionTrajectoryPreset;
  initialRigidMotionCampaignRuntimeProfile: RigidMotionCampaignRuntimeProfile;
}

export interface VolumeDiagnosticsState {
  reports: RuntimeDiagnosticReports;
  browserBaselineFixture: VolumeBrowserBaselineFixture;
  browserBaselineArtifact: VolumeBrowserBaselineArtifact | null;
  rigidMotionCampaignPreset: RigidMotionTrajectoryPreset;
  rigidMotionCampaignRuntimeProfile: RigidMotionCampaignRuntimeProfile;
}

export interface VolumeDiagnosticsRunners {
  runApertureCalibration(
    options?: Partial<VolumeApertureCalibrationOptions>,
  ): Promise<VolumeApertureCalibrationArtifact>;
  runGeometricApertureReference(): Promise<GeometricApertureReferenceReport>;
  runSmallCellConservationStudy(options?: {
    grid?: 'collision' | 'fluid-resampled';
  }): Promise<VolumeSmallCellStudyReport>;
  runSmallCellGpuRhsDiagnostic(): Promise<VolumeSmallCellGpuRhsDiagnosticReport>;
  runSmallCellOwnershipCsrDiagnostic(): Promise<SmallCellOwnershipCsrDiagnosticReport>;
  runPressureConvergenceDiagnostic(
    iterationCounts?: readonly number[],
  ): Promise<VolumePressureConvergenceDiagnosticReport>;
  runRigidMotionBoundaryDiagnostic(): Promise<VolumeRigidMotionBoundaryDiagnosticReport>;
  runRigidMotionCampaign(
    options?: Partial<RigidMotionCampaignOptions>,
  ): Promise<RigidMotionCampaignArtifact>;
  runBrowserBaseline(
    options: VolumeBrowserBaselineOptions,
  ): Promise<VolumeBrowserBaselineArtifact>;
}

export interface VolumeDiagnosticsActions extends VolumeDiagnosticsRunners {
  runCollisionValidation(rebuildIterations: number): Promise<void>;
  runBrowserBaselinePreset(preset: VolumeBrowserBaselinePreset): Promise<void>;
  setBrowserBaselineFixture: Dispatch<SetStateAction<VolumeBrowserBaselineFixture>>;
  setBrowserBaselineArtifact: Dispatch<SetStateAction<VolumeBrowserBaselineArtifact | null>>;
  setRigidMotionCampaignPreset: Dispatch<SetStateAction<RigidMotionTrajectoryPreset>>;
  setRigidMotionCampaignRuntimeProfile: Dispatch<SetStateAction<RigidMotionCampaignRuntimeProfile>>;
  setCollisionValidation(value: VolumeCollisionValidationReport | null): void;
  setApertureCalibrationArtifact(value: VolumeApertureCalibrationArtifact | null): void;
  setGeometricApertureReport(value: GeometricApertureReferenceReport | null): void;
  setSmallCellStudyReport(value: VolumeSmallCellStudyReport | null): void;
  setSmallCellGpuRhsReport(value: VolumeSmallCellGpuRhsDiagnosticReport | null): void;
  setOwnershipCsrReport(value: SmallCellOwnershipCsrDiagnosticReport | null): void;
  setPressureConvergenceReport(value: VolumePressureConvergenceDiagnosticReport | null): void;
  setRigidMotionDiagnosticReport(value: VolumeRigidMotionBoundaryDiagnosticReport | null): void;
  setRigidMotionCampaignArtifact(value: RigidMotionCampaignArtifact | null): void;
  resetReports(): void;
}

export interface VolumeDiagnosticsController {
  state: VolumeDiagnosticsState;
  actions: VolumeDiagnosticsActions;
  /** Stable indirection for the v10 window API mounted only once by App. */
  runnersRef: MutableRefObject<VolumeDiagnosticsRunners>;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function useVolumeDiagnosticsController({
  viewportRef,
  operations,
  sceneOperations,
  waitForVolumeIdle,
  setStatus,
  initialBrowserBaselineFixture,
  initialRigidMotionCampaignPreset,
  initialRigidMotionCampaignRuntimeProfile,
}: VolumeDiagnosticsControllerOptions): VolumeDiagnosticsController {
  const [reports, dispatchReport] = useReducer(
    runtimeDiagnosticReducer,
    EMPTY_RUNTIME_DIAGNOSTIC_REPORTS,
  );
  const [browserBaselineFixture, setBrowserBaselineFixture] = useState<VolumeBrowserBaselineFixture>(
    initialBrowserBaselineFixture,
  );
  const [browserBaselineArtifact, setBrowserBaselineArtifact] = useState<VolumeBrowserBaselineArtifact | null>(null);
  const [rigidMotionCampaignPreset, setRigidMotionCampaignPreset] = useState<RigidMotionTrajectoryPreset>(
    initialRigidMotionCampaignPreset,
  );
  const [rigidMotionCampaignRuntimeProfile, setRigidMotionCampaignRuntimeProfile] = useState<
    RigidMotionCampaignRuntimeProfile
  >(initialRigidMotionCampaignRuntimeProfile);

  const setCollisionValidation = (value: VolumeCollisionValidationReport | null) => {
    dispatchReport({ type: 'set', key: 'collisionValidation', value });
  };
  const setApertureCalibrationArtifact = (value: VolumeApertureCalibrationArtifact | null) => {
    dispatchReport({ type: 'set', key: 'apertureCalibrationArtifact', value });
  };
  const setGeometricApertureReport = (value: GeometricApertureReferenceReport | null) => {
    dispatchReport({ type: 'set', key: 'geometricApertureReport', value });
  };
  const setSmallCellStudyReport = (value: VolumeSmallCellStudyReport | null) => {
    dispatchReport({ type: 'set', key: 'smallCellStudyReport', value });
  };
  const setSmallCellGpuRhsReport = (value: VolumeSmallCellGpuRhsDiagnosticReport | null) => {
    dispatchReport({ type: 'set', key: 'smallCellGpuRhsReport', value });
  };
  const setOwnershipCsrReport = (value: SmallCellOwnershipCsrDiagnosticReport | null) => {
    dispatchReport({ type: 'set', key: 'ownershipCsrReport', value });
  };
  const setPressureConvergenceReport = (value: VolumePressureConvergenceDiagnosticReport | null) => {
    dispatchReport({ type: 'set', key: 'pressureConvergenceReport', value });
  };
  const setRigidMotionDiagnosticReport = (value: VolumeRigidMotionBoundaryDiagnosticReport | null) => {
    dispatchReport({ type: 'set', key: 'rigidMotionDiagnosticReport', value });
  };
  const setRigidMotionCampaignArtifact = (value: RigidMotionCampaignArtifact | null) => {
    dispatchReport({ type: 'set', key: 'rigidMotionCampaignArtifact', value });
  };
  const resetReports = useCallback(() => {
    dispatchReport({ type: 'reset' });
  }, []);

  const runCollisionValidation = async (rebuildIterations: number): Promise<void> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) {
      setStatus({ phase: 'error', message: 'Volume3D n’est pas encore prêt pour la validation collision.' });
      return;
    }
    const operationToken = operations.tryBegin('collision-validation');
    if (!operationToken) return;
    setStatus({
      phase: 'initializing',
      message: `Validation collision · ${rebuildIterations} reconstruction(s) et lecture ponctuelle des champs…`,
    });
    try {
      const report = await viewport.runCollisionValidation({ rebuildIterations, coldCache: true });
      setCollisionValidation(report);
      setStatus({
        phase: 'ready',
        message: `Validation collision terminée · ${(report.boundary.penetrationSampleRatio * 100).toFixed(2)} % d’échantillons pénétrants · ${report.rebuild.cacheHits}/${report.rebuild.completedIterations} cache hit(s).`,
      });
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec de la validation collision.') });
    } finally {
      operations.finish(operationToken);
    }
  };

  const runSmallCellConservationStudy = async (
    options: { grid?: 'collision' | 'fluid-resampled' } = {},
  ): Promise<VolumeSmallCellStudyReport> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) {
      throw new Error('Volume3D n’est pas encore prêt pour l’étude petites cellules.');
    }
    const operationToken = operations.require('small-cell-study');
    setStatus({
      phase: 'ready',
      message: options.grid === 'fluid-resampled'
        ? 'Petites cellules · oracle WSR sur grille fluide resamplée…'
        : 'Petites cellules · construction des voisinages et oracle conservatif…',
    });
    try {
      const report = await viewport.runSmallCellConservationStudy(options);
      setSmallCellStudyReport(report);
      window.__FLAME_LAB_SMALL_CELL_STUDY_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:small-cell-study-complete', { detail: report }));
      setStatus({
        phase: 'ready',
        message: `Petites cellules · ${report.neighborhoods.smallCellCount.toLocaleString('fr-FR')} cellule(s) · ${report.gridMode} · conservation ${report.manufacturedCase.redistributionRelativeMassError.toExponential(2)}.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec de l’étude petites cellules.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runSmallCellGpuRhsDiagnostic = async (): Promise<VolumeSmallCellGpuRhsDiagnosticReport> => {
    await waitForVolumeIdle(30_000);
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour valider le RHS GPU.');
    const operationToken = operations.require('small-cell-gpu-rhs');
    setStatus({ phase: 'ready', message: 'RHS GPU · readback ponctuel clamp / redistribution et résidu de pression…' });
    try {
      const report = await viewport.runSmallCellGpuRhsDiagnostic();
      setSmallCellGpuRhsReport(report);
      window.__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:small-cell-gpu-rhs-complete', { detail: report }));
      setStatus({
        phase: 'ready',
        message: `RHS GPU · conservation ${report.redistributed.gpuRelativeConservationError.toExponential(2)} · miroir CPU ${report.redistributed.gpuVsCpuMirror.relativeL1Error.toExponential(2)}.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec de la validation RHS GPU.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runSmallCellOwnershipCsrDiagnostic = async (): Promise<SmallCellOwnershipCsrDiagnosticReport> => {
    await waitForVolumeIdle(30_000);
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour le diagnostic ownership CSR.');
    const operationToken = operations.require('ownership-csr');
    setStatus({ phase: 'ready', message: 'Ownership CSR · seed finalize GPU + parité CPU…' });
    try {
      const report = await viewport.runSmallCellOwnershipCsrDiagnostic();
      setOwnershipCsrReport(report);
      window.__FLAME_LAB_OWNERSHIP_CSR_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:ownership-csr-complete', { detail: report }));
      const parity = report.gpuParity?.executed
        ? `GPU↔CPU L1 ${report.gpuParity.gpuVsCpuDivergence.relativeL1Error.toExponential(2)}`
        : 'GPU parity absente';
      setStatus({
        phase: 'ready',
        message: `Ownership CSR · small ${report.neighborhoods.smallCellCount} · ${parity}.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec du diagnostic ownership CSR.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runPressureConvergenceDiagnostic = async (
    iterationCounts?: readonly number[],
  ): Promise<VolumePressureConvergenceDiagnosticReport> => {
    await waitForVolumeIdle(30_000);
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour balayer la convergence de pression.');
    const operationToken = operations.require('pressure-convergence');
    setStatus({
      phase: 'initializing',
      message: 'Convergence pression · mêmes RHS et warm start, sweep Jacobi 2 à 16…',
    });
    try {
      const report = await viewport.runPressureConvergenceDiagnostic(iterationCounts);
      setPressureConvergenceReport(report);
      window.__FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:pressure-convergence-complete', { detail: report }));
      setStatus({
        phase: 'ready',
        message: `Convergence pression · recommandation ${report.recommendedIterations} itérations · résidu L2 ${report.residualFloor.l2.toExponential(2)}.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec du sweep de convergence de pression.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runRigidMotionBoundaryDiagnostic = async (): Promise<VolumeRigidMotionBoundaryDiagnosticReport> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour mesurer la paroi mobile.');
    const operationToken = operations.require('rigid-motion-diagnostic');
    setStatus({ phase: 'initializing', message: 'Paroi mobile · readback ponctuel et flux relatif fluide − paroi…' });
    try {
      const report = await viewport.runRigidMotionBoundaryDiagnostic();
      setRigidMotionDiagnosticReport(report);
      window.__FLAME_LAB_RIGID_MOTION_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:rigid-motion-diagnostic-complete', { detail: report }));
      setStatus({
        phase: 'ready',
        message: `Paroi mobile · ${(report.relativeToWall.penetrationSampleRatio * 100).toFixed(2)} % pénétrants · flux entrant relatif ${report.relativeToWall.inwardFluxEstimate.toExponential(2)}.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec du diagnostic de paroi mobile.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runRigidMotionCampaign = async (
    requestedOptions: Partial<RigidMotionCampaignOptions> = {},
  ): Promise<RigidMotionCampaignArtifact> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour une campagne de mouvement rigide.');
    const resolved = resolveRigidMotionCampaignOptions(
      requestedOptions,
      rigidMotionCampaignPreset,
      rigidMotionCampaignRuntimeProfile,
      createRigidMotionTrajectoryOptions,
    );
    const operationToken = operations.require('rigid-motion-campaign');
    setRigidMotionCampaignRuntimeProfile(resolved.resolvedRuntimeProfile);
    setRigidMotionCampaignPreset(resolved.requestedPreset);
    setRigidMotionCampaignArtifact(null);
    setStatus({
      phase: 'initializing',
      message: `Campagne rigide ${resolved.options.preset ?? resolved.requestedPreset} · trajectoire et mesures relatives…`,
    });
    try {
      const artifact = await viewport.runRigidMotionCampaign(resolved.options);
      setRigidMotionCampaignArtifact(artifact);
      window.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__ = artifact.report;
      window.dispatchEvent(new CustomEvent('flame-lab:rigid-motion-campaign-complete', { detail: artifact.report }));
      const outcomeLabel = artifact.report.outcome === 'go'
        ? 'GO'
        : artifact.report.outcome === 'conditional-go' ? 'GO conditionnel' : 'NO-GO';
      setStatus({
        phase: artifact.report.outcome === 'no-go' ? 'error' : 'ready',
        message: `Campagne rigide · ${outcomeLabel} · pénétration max ${(artifact.report.summary.relativePenetrationRatio.maximum * 100).toFixed(2)} % · ${artifact.report.samples.length} mesures.`,
      });
      return artifact;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec de la campagne de mouvement rigide.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runGeometricApertureReference = async (): Promise<GeometricApertureReferenceReport> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour la référence géométrique.');
    const operationToken = operations.require('geometric-aperture');
    setStatus({
      phase: 'initializing',
      message: 'Référence géométrique · assemblage des contours et comparaison du champ actif…',
    });
    try {
      const report = await viewport.runGeometricApertureReference();
      setGeometricApertureReport(report);
      window.__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__ = report;
      window.dispatchEvent(new CustomEvent('flame-lab:geometric-aperture-reference-complete', { detail: report }));
      setStatus({
        phase: 'ready',
        message: `Référence géométrique prête · actif ${report.activeSolver.activeMode} · MAE ${(report.activeSolverComparison.meanAbsoluteError * 100).toFixed(2)} %.`,
      });
      return report;
    } catch (error) {
      setStatus({ phase: 'error', message: errorMessage(error, 'Échec de la référence géométrique.') });
      throw error;
    } finally {
      operations.finish(operationToken);
    }
  };

  const runApertureCalibration = async (
    requestedOptions: Partial<VolumeApertureCalibrationOptions> = {},
  ): Promise<VolumeApertureCalibrationArtifact> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour le sweep des apertures.');
    const options = sanitizeVolumeApertureCalibrationOptions({ fixture: browserBaselineFixture, ...requestedOptions });
    const operationId = sceneOperations.begin(
      `Sweep apertures · ${VOLUME_BROWSER_BASELINE_FIXTURE_LABELS[options.fixture]}…`,
      'aperture-calibration',
    );
    setApertureCalibrationArtifact(null);
    setCollisionValidation(null);
    setGeometricApertureReport(null);
    setPressureConvergenceReport(null);
    try {
      const artifact = await viewport.runApertureCalibration(options);
      if (!sceneOperations.isCurrent(operationId)) return artifact;
      setApertureCalibrationArtifact(artifact);
      window.__FLAME_LAB_APERTURE_CALIBRATION_RESULT__ = artifact.report;
      window.dispatchEvent(new CustomEvent('flame-lab:aperture-calibration-complete', { detail: artifact.report }));
      const recommendation = artifact.report.recommendedMinimumFluidFraction;
      sceneOperations.finish(
        operationId,
        recommendation === null
          ? 'Sweep apertures terminé sans recommandation exploitable.'
          : `Sweep apertures terminé · recommandation ${(recommendation * 100).toFixed(0)} %.`,
        `Dernier sweep apertures : ${artifact.report.samples.length} seuil(s) mesuré(s).`,
      );
      return artifact;
    } catch (error) {
      sceneOperations.fail(operationId, error, 'Échec du sweep des apertures.');
      throw error;
    }
  };

  const runBrowserBaseline = async (
    options: VolumeBrowserBaselineOptions,
  ): Promise<VolumeBrowserBaselineArtifact> => {
    const viewport = viewportRef.current;
    if (!viewport?.isReady()) throw new Error('Volume3D n’est pas encore prêt pour la baseline navigateur.');
    const operationId = sceneOperations.begin(
      `Baseline navigateur · ${VOLUME_BROWSER_BASELINE_FIXTURE_LABELS[options.fixture]}…`,
      'browser-baseline',
    );
    setBrowserBaselineArtifact(null);
    setCollisionValidation(null);
    setGeometricApertureReport(null);
    setPressureConvergenceReport(null);
    try {
      const artifact = await viewport.runBrowserBaseline(options);
      if (!sceneOperations.isCurrent(operationId)) return artifact;
      setBrowserBaselineArtifact(artifact);
      setCollisionValidation(artifact.report.collision);
      const outcomeLabel = artifact.report.outcome === 'go'
        ? 'GO'
        : artifact.report.outcome === 'conditional-go' ? 'GO conditionnel' : 'NO-GO';
      sceneOperations.finish(
        operationId,
        `Baseline terminée · ${outcomeLabel} · ${artifact.report.fixture} · ${artifact.report.quality}.`,
        `Dernière baseline : ${outcomeLabel} · ${artifact.report.checks.filter((check) => check.status === 'fail').length} échec(s), ${artifact.report.checks.filter((check) => check.status === 'warning').length} avertissement(s).`,
      );
      window.__FLAME_LAB_BASELINE_RESULT__ = artifact.report;
      window.dispatchEvent(new CustomEvent('flame-lab:baseline-complete', { detail: artifact.report }));
      return artifact;
    } catch (error) {
      sceneOperations.fail(operationId, error, 'Échec de la baseline navigateur.');
      throw error;
    }
  };

  const runBrowserBaselinePreset = async (preset: VolumeBrowserBaselinePreset): Promise<void> => {
    try {
      const options = createVolumeBrowserBaselineOptions(preset, browserBaselineFixture);
      await runBrowserBaseline(options);
    } catch {
      // Status and operation state are already updated by runBrowserBaseline().
    }
  };

  const runners: VolumeDiagnosticsRunners = {
    runApertureCalibration,
    runGeometricApertureReference,
    runSmallCellConservationStudy,
    runSmallCellGpuRhsDiagnostic,
    runSmallCellOwnershipCsrDiagnostic,
    runPressureConvergenceDiagnostic,
    runRigidMotionBoundaryDiagnostic,
    runRigidMotionCampaign,
    runBrowserBaseline,
  };
  const runnersRef = useRef<VolumeDiagnosticsRunners>(runners);
  useEffect(() => {
    runnersRef.current = runners;
  });

  return {
    state: {
      reports,
      browserBaselineFixture,
      browserBaselineArtifact,
      rigidMotionCampaignPreset,
      rigidMotionCampaignRuntimeProfile,
    },
    actions: {
      ...runners,
      runCollisionValidation,
      runBrowserBaselinePreset,
      setBrowserBaselineFixture,
      setBrowserBaselineArtifact,
      setRigidMotionCampaignPreset,
      setRigidMotionCampaignRuntimeProfile,
      setCollisionValidation,
      setApertureCalibrationArtifact,
      setGeometricApertureReport,
      setSmallCellStudyReport,
      setSmallCellGpuRhsReport,
      setOwnershipCsrReport,
      setPressureConvergenceReport,
      setRigidMotionDiagnosticReport,
      setRigidMotionCampaignArtifact,
      resetReports,
    },
    runnersRef,
  };
}
