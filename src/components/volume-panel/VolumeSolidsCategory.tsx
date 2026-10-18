import { useState, type ChangeEvent } from 'react';
import { volumeApertureCalibrationMatchesCurrentRuntime } from '../../diagnostics/apertureCalibration';
import type {
  VolumeCollisionValidationReport,
  VolumeControls,
  VolumeEmitterInstanceInfo,
  VolumeEmitterSceneInfo,
} from '../../types';
import {
  useVolumeControlMetrics,
  useVolumeMetrics,
  type RuntimeMetricsStore,
} from '../../metrics/runtimeMetricsStore';
import { downloadJson } from '../../utils/downloadBlob';
import type { GeometricApertureReferenceReport } from '../../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../../volume/smallCellGpuRhsDiagnostics';
import type { SmallCellOwnershipCsrDiagnosticReport } from '../../volume/smallCellOwnershipRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../../volume/rigidMotionBoundaryDiagnostics';
import type { RigidMotionCampaignRuntimeProfile } from '../../volume/rigidMotionValidationCampaign';
import {
  RIGID_MOTION_TRAJECTORY_LABELS,
  type RigidMotionTrajectoryPreset,
} from '../../volume/rigidMotionTrajectory';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import {
  identifyApertureStabilizationPreset,
  VOLUME_APERTURE_STABILIZATION_PRESETS,
} from '../../volume/apertureStabilization';
import { VOLUME_BROWSER_BASELINE_FIXTURE_LABELS } from '../../volume/collisionFixtureCatalog';
import {
  ControlSection,
  ResetButton,
  Slider,
} from '../ControlPrimitives';
import type { VolumeControlPanelFlatProps } from './volumePanelProps';
import { VOLUME_CONTROL_GROUPS } from '../volumeControlConfig';
import { CollisionSmokeDistribution } from './CollisionSmokeDistribution';
import {
  applyVolumeControlGroup,
  formatVolumeBytes,
} from '../volumePanelShared';

function downloadCollisionValidationReport(report: VolumeCollisionValidationReport): void {
  const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-collision-validation-${timestamp}.json`, report);
}

function downloadGeometricApertureReferenceReport(
  report: GeometricApertureReferenceReport,
): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-geometric-aperture-reference-${timestamp}.json`, report);
}

function downloadSmallCellStudyReport(report: VolumeSmallCellStudyReport): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-small-cell-study-${timestamp}.json`, report);
}

function downloadSmallCellGpuRhsDiagnosticReport(
  report: VolumeSmallCellGpuRhsDiagnosticReport,
): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-small-cell-gpu-rhs-${timestamp}.json`, report);
}

function downloadOwnershipCsrDiagnosticReport(
  report: SmallCellOwnershipCsrDiagnosticReport,
): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-ownership-csr-${timestamp}.json`, report);
}

function downloadPressureConvergenceDiagnosticReport(
  report: VolumePressureConvergenceDiagnosticReport,
): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-pressure-convergence-${timestamp}.json`, report);
}

function downloadRigidMotionBoundaryDiagnosticReport(
  report: VolumeRigidMotionBoundaryDiagnosticReport,
): void {
  const timestamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  downloadJson(`flame-lab-rigid-motion-diagnostic-${timestamp}.json`, report);
}

function selectedEmitterFromScene(scene: VolumeEmitterSceneInfo): VolumeEmitterInstanceInfo | null {
  return scene.emitters.find((emitter) => emitter.id === scene.selectedEmitterId)
    ?? scene.emitters[0]
    ?? null;
}

function RigidMotionLiveReadout({ metricsStore }: { metricsStore: RuntimeMetricsStore }) {
  const metrics = useVolumeMetrics(metricsStore);
  if (!metrics.collisionMotionActive) return null;
  return (
    <small>
      vitesse linéaire {metrics.collisionMotionLinearSpeed.toFixed(2)} u/s ·
      {' '}angulaire {metrics.collisionMotionAngularSpeed.toFixed(2)} rad/s ·
      {' '}référence r{metrics.collisionMotionReferenceRevision} ·
      {' '}émetteur {metrics.collisionMotionEmitterId ?? '—'}
      {metrics.collisionMotionLinearVelocityClamped ? ' · clamp linéaire' : ''}
      {metrics.collisionMotionAngularVelocityClamped ? ' · clamp angulaire' : ''}
    </small>
  );
}

function PressureConvergenceStaleBadge({
  report,
  structuralStale,
  metricsStore,
}: {
  report: VolumePressureConvergenceDiagnosticReport;
  structuralStale: boolean;
  metricsStore: RuntimeMetricsStore;
}) {
  const metrics = useVolumeMetrics(metricsStore);
  const stale = structuralStale
    || Math.abs(report.simulationTime - metrics.simulatedSeconds) > 1e-5;
  return (
    <small data-stale={stale ? 'true' : 'false'}>
      {report.method}{stale ? ' · résultat obsolète' : ''}
    </small>
  );
}

function useVolumeSolidsModel(props: VolumeControlPanelFlatProps) {
  const {
  controls,
  quality,
  metricsStore,
  emitterScene,
  sceneBusy,
  collisionValidation,
  collisionValidationBusy,
  apertureCalibrationReport,
  apertureCalibrationBusy,
  geometricApertureReport,
  geometricApertureBusy,
  smallCellStudyReport,
  smallCellStudyBusy,
  smallCellGpuRhsReport,
  smallCellGpuRhsBusy,
  ownershipCsrReport,
  ownershipCsrBusy,
  pressureConvergenceReport,
  pressureConvergenceBusy,
  rigidMotionDiagnosticReport,
  rigidMotionDiagnosticBusy,
  rigidMotionCampaignReport,
  rigidMotionCampaignBusy,
  rigidMotionCampaignPreset,
  browserBaselineFixture,
  browserBaselineBusy,
  } = props;
  const metrics = useVolumeControlMetrics(metricsStore);
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const selectedEmitter = selectedEmitterFromScene(emitterScene);
  const collisionValidationAvailable = controls.collisionsEnabled
    && metrics.collisionStatus === 'ready'
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const collisionValidationStale = collisionValidation !== null
    && collisionValidation.collisionRevision !== metrics.collisionRevision;
  const activeAperturePreset = identifyApertureStabilizationPreset(
    controls.collisionMinimumFluidFraction,
  );
  const apertureCalibrationStale = apertureCalibrationReport !== null
    && !volumeApertureCalibrationMatchesCurrentRuntime(
      apertureCalibrationReport,
      controls,
      metrics,
      quality,
      browserBaselineFixture,
    );
  const geometricApertureAvailable = controls.collisionsEnabled
    && metrics.collisionStatus === 'ready'
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const geometricApertureStale = geometricApertureReport !== null
    && (geometricApertureReport.collisionRevision !== metrics.collisionRevision
      || geometricApertureReport.activeSolver.requestedMode
        !== metrics.collisionFaceApertureRequestedMode
      || geometricApertureReport.activeSolver.activeMode
        !== metrics.collisionFaceApertureMode
      || geometricApertureReport.activeSolver.method
        !== metrics.collisionFaceApertureMethod);
  const smallCellStudyAvailable = controls.collisionsEnabled
    && metrics.collisionStatus === 'ready'
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const smallCellStudyStale = smallCellStudyReport !== null
    && (smallCellStudyReport.collisionRevision !== metrics.collisionRevision
      || smallCellStudyReport.faceApertureRequestedMode
        !== metrics.collisionFaceApertureRequestedMode
      || smallCellStudyReport.faceApertureActiveMode
        !== metrics.collisionFaceApertureMode
      || smallCellStudyReport.faceApertureMethod
        !== metrics.collisionFaceApertureMethod);
  const smallCellGpuRhsAvailable = controls.collisionsEnabled
    && metrics.collisionStatus === 'ready'
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const ownershipCsrAvailable = smallCellGpuRhsAvailable;
  const ownershipCsrStale = ownershipCsrReport !== null
    && ownershipCsrReport.collisionRevision !== metrics.collisionRevision;
  const normalizedPressureIterations = Math.max(
    2,
    Math.min(16, Math.round(controls.pressureIterations / 2) * 2),
  );
  const smallCellGpuRhsStale = smallCellGpuRhsReport !== null
    && (smallCellGpuRhsReport.collisionRevision !== metrics.collisionRevision
      || smallCellGpuRhsReport.faceApertureRequestedMode
        !== metrics.collisionFaceApertureRequestedMode
      || smallCellGpuRhsReport.faceApertureActiveMode
        !== metrics.collisionFaceApertureMode
      || smallCellGpuRhsReport.faceApertureMethod
        !== metrics.collisionFaceApertureMethod
      || Math.abs(
        smallCellGpuRhsReport.parameters.minimumFluidFraction
          - controls.collisionMinimumFluidFraction,
      ) > 1e-6
      || Math.abs(
        smallCellGpuRhsReport.parameters.minimumOpenFace
          - controls.collisionSmallCellMinimumOpenFace,
      ) > 1e-6
      || Math.abs(
        smallCellGpuRhsReport.parameters.redistributionStrength
          - controls.collisionSmallCellRedistributionStrength,
      ) > 1e-6
      || smallCellGpuRhsReport.parameters.pressureIterations
        !== normalizedPressureIterations);
  const pressureConvergenceAvailable = controls.collisionsEnabled
    && metrics.collisionStatus === 'ready'
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const pressureConvergenceStale = pressureConvergenceReport !== null
    && (pressureConvergenceReport.collisionRevision !== metrics.collisionRevision
      || pressureConvergenceReport.faceApertureRequestedMode
        !== metrics.collisionFaceApertureRequestedMode
      || pressureConvergenceReport.faceApertureActiveMode
        !== metrics.collisionFaceApertureMode
      || pressureConvergenceReport.faceApertureMethod
        !== metrics.collisionFaceApertureMethod
      || pressureConvergenceReport.smallCellStabilizationMode
        !== controls.collisionSmallCellStabilization
      || Math.abs(
        pressureConvergenceReport.parameters.minimumFluidFraction
          - controls.collisionMinimumFluidFraction,
      ) > 1e-6
    );
  const rigidMotionDiagnosticAvailable = controls.collisionsEnabled
    && controls.collisionMotionMode === 'selected-rigid'
    && controls.collisionSourceMode === 'selected-emitter'
    && metrics.collisionStatus === 'ready'
    && metrics.collisionMotionActive
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const rigidMotionDiagnosticStale = rigidMotionDiagnosticReport !== null
    && (rigidMotionDiagnosticReport.collisionRevision !== metrics.collisionRevision
      || rigidMotionDiagnosticReport.referenceCollisionRevision
        !== metrics.collisionMotionReferenceRevision
      || rigidMotionDiagnosticReport.emitterId !== metrics.collisionMotionEmitterId
      || controls.collisionMotionMode !== 'selected-rigid'
      || controls.collisionSourceMode !== 'selected-emitter'
      || Math.abs(
        rigidMotionDiagnosticReport.motion.wallCoupling
          - controls.collisionWallCoupling,
      ) > 1e-6
      || Math.abs(rigidMotionDiagnosticReport.motion.slip - controls.collisionSlip) > 1e-6);
  const rigidMotionCampaignAvailable = selectedEmitter !== null
    && !collisionValidationBusy
    && !apertureCalibrationBusy
    && !geometricApertureBusy
    && !smallCellStudyBusy
    && !smallCellGpuRhsBusy
    && !ownershipCsrBusy
    && !pressureConvergenceBusy
    && !rigidMotionCampaignBusy
    && !rigidMotionDiagnosticBusy
    && !browserBaselineBusy
    && !sceneBusy;
  const rigidMotionCampaignStale = rigidMotionCampaignReport !== null
    && (rigidMotionCampaignReport.emitterId !== selectedEmitter?.id
      || rigidMotionCampaignReport.options.preset !== rigidMotionCampaignPreset);
  const rigidMotionCampaignFailedChecks = rigidMotionCampaignReport?.checks.filter(
    (check) => check.status === 'fail',
  ).length ?? 0;
  const rigidMotionCampaignWarningChecks = rigidMotionCampaignReport?.checks.filter(
    (check) => check.status === 'warning',
  ).length ?? 0;
  return {
    ...props,
    metrics,
    profile,
    selectedEmitter,
    collisionValidationAvailable,
    collisionValidationStale,
    activeAperturePreset,
    apertureCalibrationStale,
    geometricApertureAvailable,
    geometricApertureStale,
    smallCellStudyAvailable,
    smallCellStudyStale,
    smallCellGpuRhsAvailable,
    smallCellGpuRhsStale,
    ownershipCsrAvailable,
    ownershipCsrStale,
    pressureConvergenceAvailable,
    pressureConvergenceStale,
    rigidMotionDiagnosticAvailable,
    rigidMotionDiagnosticStale,
    rigidMotionCampaignAvailable,
    rigidMotionCampaignStale,
    rigidMotionCampaignFailedChecks,
    rigidMotionCampaignWarningChecks,
  };
}

type VolumeSolidsModel = ReturnType<typeof useVolumeSolidsModel>;

function RigidMotionBoundarySection({
  model,
  historyOnly = false,
}: {
  model: VolumeSolidsModel;
  historyOnly?: boolean;
}) {
  const { controls, metrics, rigidMotionDiagnosticReport, rigidMotionDiagnosticBusy, onChange, onRunRigidMotionBoundaryDiagnostic, onClearRigidMotionBoundaryDiagnostic, rigidMotionDiagnosticAvailable, rigidMotionDiagnosticStale } = model;
  return (
    <>
            {!historyOnly && (
              <>
            {controls.collisionSourceMode !== 'selected-emitter' && (
              <small className="emitter-warning">
                Le mode rigide exige « Émetteur sélectionné seulement ». Le champ restera statique tant que cette source n’est pas choisie.
              </small>
            )}
            <Slider label="Couplage vitesse paroi" value={controls.collisionWallCoupling} min={0} max={1} step={0.05} digits={2} onChange={(value) => onChange('collisionWallCoupling', value)} />
            <Slider label="Vitesse linéaire maximale" value={controls.collisionMaximumLinearSpeed} min={0.1} max={50} step={0.5} digits={1} unit=" u/s" onChange={(value) => onChange('collisionMaximumLinearSpeed', value)} />
            <Slider label="Vitesse angulaire maximale" value={controls.collisionMaximumAngularSpeed} min={0.1} max={30} step={0.25} digits={2} unit=" rad/s" onChange={(value) => onChange('collisionMaximumAngularSpeed', value)} />
            <small className="control-note">
              Le champ voxelisé est conservé à une pose de référence, puis échantillonné par transformation rigide inverse. Les apertures sont reconstruites depuis la SDF déplacée et la paroi impose une vitesse translation + rotation. Translation et rotation sont supportées ; toute modification d’échelle déclenche une nouvelle voxelisation.
            </small>
            <div className="collision-validation-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={!rigidMotionDiagnosticAvailable}
                onClick={onRunRigidMotionBoundaryDiagnostic}
              >
                {rigidMotionDiagnosticBusy ? 'Mesure paroi…' : 'Mesurer flux relatif'}
              </button>
              <button
                className="text-button"
                type="button"
                disabled={!rigidMotionDiagnosticReport}
                onClick={() => {
                  if (rigidMotionDiagnosticReport) {
                    downloadRigidMotionBoundaryDiagnosticReport(rigidMotionDiagnosticReport);
                  }
                }}
              >
                Exporter paroi
              </button>
            </div>
            {!metrics.collisionMotionActive && (
              <small className="emitter-warning">
                Le diagnostic exige un champ collision prêt, la source « Émetteur sélectionné seulement » et le warp rigide actif.
              </small>
            )}
              </>
            )}
            {rigidMotionDiagnosticReport && (
              <div
                className="collision-validation-card"
                data-stale={rigidMotionDiagnosticStale ? 'true' : 'false'}
              >
                <div className="collision-validation-card__header">
                  <div>
                    <span>Flux relatif à la paroi</span>
                    <strong>{(rigidMotionDiagnosticReport.relativeToWall.penetrationSampleRatio * 100).toFixed(2)} % pénétrants</strong>
                  </div>
                  <small>
                    {rigidMotionDiagnosticReport.method}
                    {rigidMotionDiagnosticStale ? ' · résultat obsolète' : ''}
                  </small>
                </div>
                <dl className="collision-validation-grid">
                  <div>
                    <dt>Flux entrant relatif</dt>
                    <dd>{rigidMotionDiagnosticReport.relativeToWall.inwardFluxEstimate.toExponential(3)}</dd>
                  </div>
                  <div>
                    <dt>Flux entrant absolu</dt>
                    <dd>{rigidMotionDiagnosticReport.absoluteFluid.inwardFluxEstimate.toExponential(3)}</dd>
                  </div>
                  <div>
                    <dt>Vitesse entrante max.</dt>
                    <dd>{rigidMotionDiagnosticReport.relativeToWall.maximumInwardNormalVelocity.toFixed(4)} u/s</dd>
                  </div>
                  <div>
                    <dt>Paroi RMS / max.</dt>
                    <dd>{rigidMotionDiagnosticReport.wall.rmsSpeed.toFixed(3)} / {rigidMotionDiagnosticReport.wall.maximumSpeed.toFixed(3)} u/s</dd>
                  </div>
                  <div>
                    <dt>Vitesse relative dans solide</dt>
                    <dd>{rigidMotionDiagnosticReport.interior.relativeVelocityInsideSolidRms.toFixed(4)} u/s</dd>
                  </div>
                  <div>
                    <dt>Fumée dans solide</dt>
                    <dd>{(rigidMotionDiagnosticReport.interior.smokeInsideSolidRatio * 100).toFixed(3)} %</dd>
                  </div>
                  <div>
                    <dt>Divergence interface L∞</dt>
                    <dd>{rigidMotionDiagnosticReport.divergence.interfaceLInf.toExponential(3)}</dd>
                  </div>
                  <div>
                    <dt>Échantillons / pas</dt>
                    <dd>{rigidMotionDiagnosticReport.interfaceSampleCount.toLocaleString('fr-FR')} · {rigidMotionDiagnosticReport.sampleStride.join('×')}</dd>
                  </div>
                </dl>
                <small>
                  Capture à {rigidMotionDiagnosticReport.capturedAtSimulationTime.toFixed(3)} s · couplage {(rigidMotionDiagnosticReport.motion.wallCoupling * 100).toFixed(0)} % · glissement {rigidMotionDiagnosticReport.motion.slip.toFixed(2)}. Le flux est une estimation surfacique issue de la SDF de référence warpée, pas une intégrale cut-cell mobile exacte.
                </small>
                {rigidMotionDiagnosticReport.warnings.slice(0, 5).map((warning) => (
                  <small className="emitter-warning" key={warning}>{warning}</small>
                ))}
                <div className="collision-validation-card__actions">
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => downloadRigidMotionBoundaryDiagnosticReport(rigidMotionDiagnosticReport)}
                  >
                    Exporter JSON
                  </button>
                  <button
                    className="text-button"
                    type="button"
                    onClick={onClearRigidMotionBoundaryDiagnostic}
                  >
                    Effacer
                  </button>
                </div>
              </div>
            )}
    </>
  );
}

function RigidMotionCampaignSection({
  model,
  historyOnly = false,
}: {
  model: VolumeSolidsModel;
  historyOnly?: boolean;
}) {
  const { rigidMotionCampaignReport, rigidMotionCampaignBusy, rigidMotionCampaignPreset, rigidMotionCampaignRuntimeProfile, onRigidMotionCampaignPresetChange, onRigidMotionCampaignRuntimeProfileChange, onRunRigidMotionCampaign, onExportRigidMotionCampaign, onClearRigidMotionCampaign, rigidMotionCampaignAvailable, rigidMotionCampaignStale, rigidMotionCampaignFailedChecks, rigidMotionCampaignWarningChecks } = model;
  return (
    <>
            <div className="control-subsection">
              <span className="control-subsection__title">
                {historyOnly ? 'Dernière campagne de mouvement rigide' : 'Campagne de mouvement rigide'}
              </span>
              {historyOnly && (
                <small className="control-note">
                  Rapport historique conservé après la restauration de la scène. Réactivez le warp
                  rigide pour relancer la trajectoire ; l’export et l’effacement restent disponibles.
                </small>
              )}
              {!historyOnly && (
                <>
              <label className="select-row">
                <span>Trajectoire</span>
                <select
                  value={rigidMotionCampaignPreset}
                  disabled={rigidMotionCampaignBusy}
                  onChange={(event: ChangeEvent<HTMLSelectElement>) => onRigidMotionCampaignPresetChange(
                    event.currentTarget.value as RigidMotionTrajectoryPreset,
                  )}
                >
                  {(Object.entries(RIGID_MOTION_TRAJECTORY_LABELS) as Array<[
                    RigidMotionTrajectoryPreset,
                    string,
                  ]>).map(([preset, label]) => (
                    <option value={preset} key={preset}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="select-row">
                <span>Profil runtime</span>
                <select
                  value={rigidMotionCampaignRuntimeProfile}
                  disabled={rigidMotionCampaignBusy}
                  onChange={(event: ChangeEvent<HTMLSelectElement>) => onRigidMotionCampaignRuntimeProfileChange(
                    event.currentTarget.value as RigidMotionCampaignRuntimeProfile,
                  )}
                >
                  <option value="lite">lite · perf (Jacobi 6, émission off)</option>
                  <option value="gate">gate · paroi (Jacobi ≥ 8, émission conservée)</option>
                </select>
              </label>
              <div className="collision-validation-actions">
                <button
                  className="primary-button"
                  type="button"
                  disabled={!rigidMotionCampaignAvailable}
                  onClick={onRunRigidMotionCampaign}
                >
                  {rigidMotionCampaignBusy ? 'Campagne en cours…' : 'Lancer la trajectoire'}
                </button>
                <button
                  className="text-button"
                  type="button"
                  disabled={!rigidMotionCampaignReport}
                  onClick={onExportRigidMotionCampaign}
                >
                  Exporter campagne
                </button>
              </div>
              <small className="control-note">
                Profil courant : <strong>{rigidMotionCampaignRuntimeProfile}</strong>
                {rigidMotionCampaignReport
                  ? ` · dernier outcome ${rigidMotionCampaignReport.outcome}`
                  : ' · aucun rapport encore'}
                . Scène et champs RGBA16F sauvegardés puis restaurés ; readbacks ponctuels.
              </small>
              {!rigidMotionCampaignAvailable && (
                <small className="emitter-warning">
                  Sélectionnez un émetteur et attendez la fin des autres diagnostics Volume3D.
                </small>
              )}
                </>
              )}
              {rigidMotionCampaignReport && (
                <div
                  className="collision-validation-card"
                  data-stale={rigidMotionCampaignStale ? 'true' : 'false'}
                  data-outcome={rigidMotionCampaignReport.outcome}
                  data-runtime-profile={rigidMotionCampaignReport.options.runtimeProfile}
                >
                  <div className="collision-validation-card__header">
                    <div>
                      <span>Trajectoire {RIGID_MOTION_TRAJECTORY_LABELS[rigidMotionCampaignReport.options.preset]}</span>
                      <strong data-outcome={rigidMotionCampaignReport.outcome}>
                        {rigidMotionCampaignReport.outcome === 'go'
                          ? 'GO'
                          : rigidMotionCampaignReport.outcome === 'conditional-go'
                            ? 'GO conditionnel'
                            : 'NO-GO'}
                      </strong>
                    </div>
                    <small>
                      {rigidMotionCampaignReport.quality}
                      {' · '}
                      {rigidMotionCampaignReport.options.runtimeProfile}
                      {' · '}
                      {rigidMotionCampaignReport.samples.length} mesure(s)
                      {rigidMotionCampaignStale ? ' · résultat historique' : ''}
                    </small>
                  </div>
                  <dl className="collision-validation-grid">
                    <div>
                      <dt>Outcome</dt>
                      <dd>{rigidMotionCampaignReport.outcome}</dd>
                    </div>
                    <div>
                      <dt>Profil runtime</dt>
                      <dd>{rigidMotionCampaignReport.options.runtimeProfile}</dd>
                    </div>
                    <div>
                      <dt>Qualité grille</dt>
                      <dd>{rigidMotionCampaignReport.quality}</dd>
                    </div>
                    <div>
                      <dt>Politique seuils</dt>
                      <dd>{rigidMotionCampaignReport.effectiveThresholds?.qualityAware
                        ? 'Safe headroom'
                        : 'Balanced Metal'}</dd>
                    </div>
                    <div>
                      <dt>Pénétration max.</dt>
                      <dd>{(rigidMotionCampaignReport.summary.relativePenetrationRatio.maximum * 100).toFixed(2)} %</dd>
                    </div>
                    <div>
                      <dt>Flux entrant max.</dt>
                      <dd>{rigidMotionCampaignReport.summary.inwardRelativeFlux.maximum.toExponential(3)}</dd>
                    </div>
                    <div>
                      <dt>Fumée solide max.</dt>
                      <dd>{(rigidMotionCampaignReport.summary.smokeInsideSolidRatio.maximum * 100).toFixed(3)} %</dd>
                    </div>
                    <div>
                      <dt>Divergence interface max.</dt>
                      <dd>{rigidMotionCampaignReport.summary.interfaceDivergenceLInf.maximum.toExponential(3)}</dd>
                    </div>
                    <div>
                      <dt>Erreur vitesse p95</dt>
                      <dd>{(
                        Math.max(
                          rigidMotionCampaignReport.summary.linearSpeedTrackingError.p95,
                          rigidMotionCampaignReport.summary.angularSpeedTrackingError.p95,
                        ) * 100
                      ).toFixed(1)} %</dd>
                    </div>
                    <div>
                      <dt>FPS médian</dt>
                      <dd>{rigidMotionCampaignReport.summary.fps.p50.toFixed(1)}</dd>
                    </div>
                    <div>
                      <dt>GPU compute p95</dt>
                      <dd>{rigidMotionCampaignReport.summary.gpuComputeP95Ms.maximum > 0
                        ? `${rigidMotionCampaignReport.summary.gpuComputeP95Ms.p95.toFixed(2)} ms`
                        : 'indisponible'}</dd>
                    </div>
                    <div>
                      <dt>Checks</dt>
                      <dd>{rigidMotionCampaignFailedChecks} échec(s) · {rigidMotionCampaignWarningChecks} alerte(s)</dd>
                    </div>
                  </dl>
                  <small>
                    Référence collision {rigidMotionCampaignReport.referenceCollisionRevision}
                    {' · '}
                    {rigidMotionCampaignReport.interpretation.runtimeProfileMethod}
                    {' · capture '}
                    {rigidMotionCampaignReport.capture.available ? formatVolumeBytes(rigidMotionCampaignReport.capture.byteLength) : 'absente'}
                    {' · restauration '}
                    {rigidMotionCampaignReport.restoration.succeeded ? 'réussie' : 'échouée'}.
                  </small>
                  {rigidMotionCampaignReport.warnings.slice(0, 5).map((warning) => (
                    <small className="emitter-warning" key={warning}>{warning}</small>
                  ))}
                  {rigidMotionCampaignReport.errors.slice(0, 5).map((error) => (
                    <small className="emitter-warning" key={error}>{error}</small>
                  ))}
                  <div className="collision-validation-card__actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={onExportRigidMotionCampaign}
                    >
                      Exporter JSON + PNG
                    </button>
                    <button
                      className="text-button"
                      type="button"
                      onClick={onClearRigidMotionCampaign}
                    >
                      Effacer
                    </button>
                  </div>
                </div>
              )}
            </div>
    </>
  );
}

function SolidsActivationControls({ model }: { model: VolumeSolidsModel }) {
  const { controls, onChange } = model;
  return (
    <>
        <label className="toggle-row">
          <span>Activer le champ solide</span>
          <input
            type="checkbox"
            checked={controls.collisionsEnabled}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onChange('collisionsEnabled', event.currentTarget.checked)}
          />
        </label>
        <label className="select-row">
          <span>Géométrie utilisée</span>
          <select
            value={controls.collisionSourceMode}
            disabled={!controls.collisionsEnabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange('collisionSourceMode', event.currentTarget.value as VolumeControls['collisionSourceMode'])}
          >
            <option value="all">Tous les meshes compatibles</option>
            <option value="combustible">Surfaces combustibles seulement</option>
            <option value="selected-emitter">Émetteur sélectionné seulement</option>
          </select>
        </label>
    </>
  );
}

function SolidsGeometryControls({
  model,
}: {
  model: VolumeSolidsModel;
}) {
  const { controls, onChange, activeAperturePreset } = model;
  return (
    <>
        <label className="select-row">
          <span>Remplissage</span>
          <select
            value={controls.collisionFillMode}
            disabled={!controls.collisionsEnabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange('collisionFillMode', event.currentTarget.value as VolumeControls['collisionFillMode'])}
          >
            <option value="closed">Volume fermé + coque</option>
            <option value="shell">Coque uniquement</option>
          </select>
        </label>
        <Slider label="Épaisseur de coque" value={controls.collisionShellThickness} min={0} max={4} step={1} digits={0} unit=" voxel" onChange={(value) => onChange('collisionShellThickness', value)} />
        <Slider label="Fermeture des petits trous" value={controls.collisionClosingIterations} min={0} max={2} step={1} digits={0} unit=" passe" onChange={(value) => onChange('collisionClosingIterations', value)} />
        <Slider label="Filtre petites composantes" value={controls.collisionMinimumComponentVoxels} min={0} max={512} step={1} digits={0} unit=" voxels" onChange={(value) => onChange('collisionMinimumComponentVoxels', value)} />
        <Slider label="Bande de distance" value={controls.collisionDistanceBand} min={2} max={32} step={1} digits={0} unit=" voxels" onChange={(value) => onChange('collisionDistanceBand', value)} />
        <label className="select-row">
          <span>Apertures de faces</span>
          <select
            value={controls.collisionFaceApertureMode}
            disabled={!controls.collisionsEnabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(
              'collisionFaceApertureMode',
              event.currentTarget.value as VolumeControls['collisionFaceApertureMode'],
            )}
          >
            <option value="sdf">SDF partagée · rapide</option>
            <option value="geometric-supersampled">Occupation 2× · expérimental</option>
            <option value="geometric-contour">Contours géométriques · expérimental</option>
            <option value="geometric-cutcell">Faces + volumes cohérents · expérimental</option>
          </select>
        </label>
        <small className="control-note">
          Occupation 2× agrège une voxelisation fine. Contours géométriques reconstruit les faces par intersections triangle/plan. Faces + volumes cohérents ajoute une fraction volumique par cellule, obtenue par clipping triangle/cellule et théorème de la divergence. Les modes géométriques restent expérimentaux et repassent automatiquement à la SDF lorsque la géométrie fermée, orientée ou manifold n'est pas suffisamment fiable.
        </small>
        <Slider label="Glissement tangentiel" value={controls.collisionSlip} min={0} max={1} step={0.05} onChange={(value) => onChange('collisionSlip', value)} />
        <Slider label="Répulsion solide" value={controls.collisionPushOut} min={0} max={2} step={0.05} onChange={(value) => onChange('collisionPushOut', value)} />
        <Slider label="Fraction fluide minimale" value={controls.collisionMinimumFluidFraction} min={0.02} max={0.5} step={0.01} digits={2} onChange={(value) => onChange('collisionMinimumFluidFraction', value)} />
        <label className="select-row">
          <span>Stabilisation petite cellule</span>
          <select
            value={controls.collisionSmallCellStabilization}
            disabled={!controls.collisionsEnabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(
              'collisionSmallCellStabilization',
              event.currentTarget.value as VolumeControls['collisionSmallCellStabilization'],
            )}
          >
            <option value="clamp">Clamp local · défaut robuste</option>
            <option value="redistribute-rhs">Redistribution RHS 1 anneau · expérimental</option>
            <option value="redistribute-rhs-ownership">Redistribution RHS ownership CSR · expérimental</option>
          </select>
        </label>
        {(controls.collisionSmallCellStabilization === 'redistribute-rhs'
          || controls.collisionSmallCellStabilization === 'redistribute-rhs-ownership') && (
          <>
            <Slider label="Force redistribution RHS" value={controls.collisionSmallCellRedistributionStrength} min={0} max={1} step={0.05} digits={2} onChange={(value) => onChange('collisionSmallCellRedistributionStrength', value)} />
            {controls.collisionSmallCellStabilization === 'redistribute-rhs' && (
              <Slider label="Ouverture minimale de transfert" value={controls.collisionSmallCellMinimumOpenFace} min={0} max={0.25} step={0.005} digits={3} onChange={(value) => onChange('collisionSmallCellMinimumOpenFace', value)} />
            )}
            <small className="control-note">
              {controls.collisionSmallCellStabilization === 'redistribute-rhs-ownership'
                ? 'Passe TSL expérimentale opt-in : voisinages recouvrants CSR (rebuild à la révision collision uniquement), gather ownership du RHS extensif. Fallback clamp si le plan dépasse le budget GPU ou n’est pas prêt. Ne redistribue ni fumée, ni température, ni quantité de mouvement.'
                : 'Passe TSL expérimentale : le flux extensif de pression d’une petite cellule est réparti entre elle-même et ses six voisines selon les apertures partagées. Le mode conserve la somme globale du RHS en arithmétique idéale, mais ne constitue pas une SRD complète et ne redistribue ni fumée, ni température, ni quantité de mouvement.'}
            </small>
          </>
        )}
        <div className="aperture-preset-row" aria-label="Préréglages de stabilisation des petites cellules">
          {Object.values(VOLUME_APERTURE_STABILIZATION_PRESETS).map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-active={activeAperturePreset === preset.id ? 'true' : 'false'}
              title={preset.description}
              onClick={() => onChange('collisionMinimumFluidFraction', preset.minimumFluidFraction)}
            >
              {preset.label} · {(preset.minimumFluidFraction * 100).toFixed(0)} %
            </button>
          ))}
        </div>
        <small className="aperture-preset-note">
          Préréglages provisoires : ils règlent le seuil de détection. Le clamp reste le mode par défaut ; la redistribution RHS est opt-in et doit encore être validée sur GPU réel.
        </small>
    </>
  );
}

function ApertureCalibrationSection({ model }: { model: VolumeSolidsModel }) {
  const { sceneBusy, apertureCalibrationReport, apertureCalibrationBusy, geometricApertureBusy, smallCellStudyBusy, smallCellGpuRhsBusy, ownershipCsrBusy, pressureConvergenceBusy, rigidMotionDiagnosticBusy, rigidMotionCampaignBusy, browserBaselineBusy, onChange, onRunApertureCalibration, onExportApertureCalibration, onClearApertureCalibration, apertureCalibrationStale } = model;
  return (
    <>
        <div className="aperture-calibration-actions" aria-label="Calibration des apertures">
          <button
            className="secondary-button"
            type="button"
            disabled={apertureCalibrationBusy || geometricApertureBusy || smallCellStudyBusy || smallCellGpuRhsBusy || ownershipCsrBusy || pressureConvergenceBusy || rigidMotionCampaignBusy || rigidMotionDiagnosticBusy || browserBaselineBusy || sceneBusy}
            onClick={onRunApertureCalibration}
          >
            {apertureCalibrationBusy ? 'Sweep en cours…' : 'Sweep 2 · 5 · 10 · 20 · 35 %'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!apertureCalibrationReport || apertureCalibrationBusy || rigidMotionCampaignBusy}
            onClick={onExportApertureCalibration}
          >
            Exporter sweep
          </button>
        </div>
        {apertureCalibrationReport && (
          <div className="aperture-calibration-card" data-stale={apertureCalibrationStale ? 'true' : 'false'}>
            <div className="aperture-calibration-card__header">
              <div>
                <span>Calibration apertures</span>
                <strong>
                  {apertureCalibrationReport.recommendedMinimumFluidFraction === null
                    ? 'Aucune recommandation'
                    : `Recommandation ${(apertureCalibrationReport.recommendedMinimumFluidFraction * 100).toFixed(0)} %`}
                </strong>
              </div>
              <small>
                {VOLUME_BROWSER_BASELINE_FIXTURE_LABELS[apertureCalibrationReport.fixture]} ·
                {' '}{apertureCalibrationReport.samples.length} seuil(s)
                {apertureCalibrationStale ? ' · résultat obsolète' : ''}
              </small>
            </div>
            <table className="aperture-calibration-table tabular-nums" aria-label="Résultats du sweep des apertures">
              <thead>
                <tr className="aperture-calibration-table__row aperture-calibration-table__row--header">
                  <th scope="col">Clamp</th><th scope="col">Pénétration</th><th scope="col">Fumée solide</th><th scope="col">Div. L∞</th><th scope="col">Coût p95</th>
                </tr>
              </thead>
              <tbody>
                {apertureCalibrationReport.samples.map((sample) => (
                  <tr
                    className="aperture-calibration-table__row"
                    key={sample.minimumFluidFraction}
                    data-recommended={sample.minimumFluidFraction === apertureCalibrationReport.recommendedMinimumFluidFraction ? 'true' : 'false'}
                  >
                    <th scope="row">{(sample.minimumFluidFraction * 100).toFixed(0)} %</th>
                    <td>{(sample.penetrationSampleRatio * 100).toFixed(2)} %</td>
                    <td>{(sample.smokeInsideSolidRatio * 100).toFixed(3)} %</td>
                    <td>{sample.divergenceInterfaceLInf.toExponential(2)}</td>
                    <td>
                    {sample.gpuTimingAvailable
                      ? `${sample.gpuComputeP95Maximum.toFixed(2)} ms GPU`
                      : `${sample.simulationCpuP95Maximum.toFixed(2)} ms CPU`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>{apertureCalibrationReport.recommendationReason}</small>
            <small>
              La recommandation est heuristique et compare une frontière SDF échantillonnée ; elle ne valide pas une conservation cut-cell.
            </small>
            <div className="aperture-calibration-card__actions">
              <button
                className="secondary-button"
                type="button"
                disabled={apertureCalibrationReport.recommendedMinimumFluidFraction === null}
                onClick={() => {
                  const recommendation = apertureCalibrationReport.recommendedMinimumFluidFraction;
                  if (recommendation !== null) onChange('collisionMinimumFluidFraction', recommendation);
                }}
              >
                Appliquer la recommandation
              </button>
              <button className="secondary-button" type="button" onClick={onClearApertureCalibration}>
                Effacer
              </button>
            </div>
          </div>
        )}
    </>
  );
}

function SmallCellStudySection({ model }: { model: VolumeSolidsModel }) {
  const { smallCellStudyReport, smallCellStudyBusy, rigidMotionCampaignBusy, onRunSmallCellStudy, onClearSmallCellStudy, smallCellStudyAvailable, smallCellStudyStale } = model;
  return (
    <>
        <div className="aperture-calibration-actions" aria-label="Étude conservative des petites cellules">
          <button
            className="secondary-button"
            type="button"
            disabled={!smallCellStudyAvailable}
            onClick={onRunSmallCellStudy}
          >
            {smallCellStudyBusy ? 'Oracle en cours…' : 'Étudier les petites cellules'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!smallCellStudyReport || smallCellStudyBusy || rigidMotionCampaignBusy}
            onClick={() => {
              if (smallCellStudyReport) downloadSmallCellStudyReport(smallCellStudyReport);
            }}
          >
            Exporter l’étude
          </button>
        </div>
        {smallCellStudyReport && (
          <div className="collision-validation-card" data-stale={smallCellStudyStale ? 'true' : 'false'}>
            <div className="collision-validation-card__header">
              <div>
                <span>Oracle petites cellules</span>
                <strong>{smallCellStudyReport.neighborhoods.smallCellCount.toLocaleString('fr-FR')} cellule(s)</strong>
              </div>
              <small>
                {smallCellStudyReport.method}
                {smallCellStudyStale ? ' · résultat obsolète' : ''}
              </small>
            </div>
            <dl className="collision-validation-grid">
              <div><dt>Résolues / non résolues</dt><dd>{smallCellStudyReport.neighborhoods.resolvedSmallCellCount.toLocaleString('fr-FR')} / {smallCellStudyReport.neighborhoods.unresolvedSmallCellCount.toLocaleString('fr-FR')}</dd></div>
              <div><dt>Taille voisinage moy. / max.</dt><dd>{smallCellStudyReport.neighborhoods.averageNeighborhoodSize.toFixed(2)} / {smallCellStudyReport.neighborhoods.maximumNeighborhoodSize}</dd></div>
              <div><dt>Recouvrement moy. / max.</dt><dd>{smallCellStudyReport.neighborhoods.averageOverlapCount.toFixed(2)} / {smallCellStudyReport.neighborhoods.maximumOverlapCount}</dd></div>
              <div><dt>Erreur masse clamp</dt><dd>{smallCellStudyReport.manufacturedCase.clampRelativeMassError.toExponential(3)}</dd></div>
              <div><dt>Erreur masse redistribuée</dt><dd>{smallCellStudyReport.manufacturedCase.redistributionRelativeMassError.toExponential(3)}</dd></div>
              <div><dt>Pic redistribué / brut</dt><dd>{smallCellStudyReport.manufacturedCase.redistributionPeakRatio.toFixed(3)}×</dd></div>
              <div><dt>Variation redistribuée / brute</dt><dd>{smallCellStudyReport.manufacturedCase.redistributionVariationRatio.toFixed(3)}×</dd></div>
              <div><dt>Erreur état constant</dt><dd>{smallCellStudyReport.manufacturedCase.constantStateMaximumError.toExponential(3)}</dd></div>
              <div><dt>Bornes convexes</dt><dd>{smallCellStudyReport.manufacturedCase.outputWithinInputBounds ? 'respectées' : 'dépassées'}</dd></div>
              <div><dt>Volumes géométriques</dt><dd>{smallCellStudyReport.sourceUsesGeometricCellVolumes ? 'oui' : 'non'}</dd></div>
              <div><dt>Temps CPU</dt><dd>{smallCellStudyReport.elapsedMilliseconds.toFixed(1)} ms</dd></div>
            </dl>
            <small>
              Référence CPU à voisinages recouvrants et pondération d’appartenance. Elle compare un clamp local à une redistribution conservative sur un cas manufacturé ; le solveur GPU utilise le clamp par défaut et peut activer une redistribution RHS à un anneau, distincte de cet oracle SRD plus complet.
            </small>
            {smallCellStudyReport.warnings.slice(0, 4).map((warning) => (
              <small className="emitter-warning" key={warning}>{warning}</small>
            ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadSmallCellStudyReport(smallCellStudyReport)}
              >
                Exporter JSON
              </button>
              <button className="text-button" type="button" onClick={onClearSmallCellStudy}>Effacer</button>
            </div>
          </div>
        )}
    </>
  );
}

function SmallCellGpuRhsSection({ model }: { model: VolumeSolidsModel }) {
  const { smallCellGpuRhsReport, smallCellGpuRhsBusy, ownershipCsrBusy, rigidMotionCampaignBusy, onRunSmallCellGpuRhsDiagnostic, onClearSmallCellGpuRhsDiagnostic, smallCellGpuRhsAvailable, smallCellGpuRhsStale } = model;
  return (
    <>
        <div className="aperture-calibration-actions" aria-label="Validation runtime du RHS petites cellules">
          <button
            className="secondary-button"
            type="button"
            disabled={!smallCellGpuRhsAvailable}
            onClick={onRunSmallCellGpuRhsDiagnostic}
          >
            {smallCellGpuRhsBusy ? 'Readback en cours…' : 'Valider le RHS GPU'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!smallCellGpuRhsReport || smallCellGpuRhsBusy || ownershipCsrBusy || rigidMotionCampaignBusy}
            onClick={() => {
              if (smallCellGpuRhsReport) {
                downloadSmallCellGpuRhsDiagnosticReport(smallCellGpuRhsReport);
              }
            }}
          >
            Exporter RHS GPU
          </button>
        </div>
        {smallCellGpuRhsReport && (
          <div
            className="collision-validation-card"
            data-stale={smallCellGpuRhsStale ? 'true' : 'false'}
          >
            <div className="collision-validation-card__header">
              <div>
                <span>RHS GPU clamp / redistribution</span>
                <strong>
                  {smallCellGpuRhsReport.smallCellCount.toLocaleString('fr-FR')} petite(s) cellule(s)
                </strong>
              </div>
              <small>
                {smallCellGpuRhsReport.method}
                {smallCellGpuRhsStale ? ' · résultat obsolète' : ''}
              </small>
            </div>
            <dl className="collision-validation-grid">
              <div>
                <dt>RHS brut · somme / L1</dt>
                <dd>{smallCellGpuRhsReport.rawRhs.sum.toExponential(3)} / {smallCellGpuRhsReport.rawRhs.l1.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Conservation GPU redistribuée</dt>
                <dd>{smallCellGpuRhsReport.redistributed.gpuRelativeConservationError.toExponential(3)}</dd>
              </div>
              <div>
                <dt>GPU / miroir CPU · L1 rel.</dt>
                <dd>{smallCellGpuRhsReport.redistributed.gpuVsCpuMirror.relativeL1Error.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Clamp · résidu pression L2 / L∞</dt>
                <dd>{smallCellGpuRhsReport.clamp.pressureResidual.allFluidCells.l2.toExponential(3)} / {smallCellGpuRhsReport.clamp.pressureResidual.allFluidCells.lInf.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Redistribué · résidu L2 / L∞</dt>
                <dd>{smallCellGpuRhsReport.redistributed.pressureResidual.allFluidCells.l2.toExponential(3)} / {smallCellGpuRhsReport.redistributed.pressureResidual.allFluidCells.lInf.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Ratio résidu L2 / L∞</dt>
                <dd>
                  {smallCellGpuRhsReport.redistributedVsClamp.pressureResidualL2Ratio === null
                    ? '—'
                    : `${smallCellGpuRhsReport.redistributedVsClamp.pressureResidualL2Ratio.toFixed(3)}×`}
                  {' / '}
                  {smallCellGpuRhsReport.redistributedVsClamp.pressureResidualLInfRatio === null
                    ? '—'
                    : `${smallCellGpuRhsReport.redistributedVsClamp.pressureResidualLInfRatio.toFixed(3)}×`}
                </dd>
              </div>
              <div>
                <dt>Petites cellules · résidu L2</dt>
                <dd>{smallCellGpuRhsReport.redistributed.pressureResidual.smallFluidCells.l2.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Itérations de pression</dt>
                <dd>{smallCellGpuRhsReport.parameters.pressureIterations}</dd>
              </div>
              <div>
                <dt>Readback ponctuel</dt>
                <dd>{smallCellGpuRhsReport.readback.textureCount} textures · {formatVolumeBytes(smallCellGpuRhsReport.readback.byteLength)}</dd>
              </div>
              <div>
                <dt>CPU total / clamp / redistrib.</dt>
                <dd>
                  {smallCellGpuRhsReport.timings.totalCpuMilliseconds.toFixed(1)} /{' '}
                  {smallCellGpuRhsReport.timings.clampPathCpuMilliseconds.toFixed(1)} /{' '}
                  {smallCellGpuRhsReport.timings.redistributedPathCpuMilliseconds.toFixed(1)} ms
                </dd>
              </div>
            </dl>
            <small>
              Lecture ponctuelle de textures RGBA16F. Le CPU rééchantillonne le champ collision RGBA8 à la grille fluide avec la même convention linéaire que le runtime, puis compare les deux chemins au miroir à un anneau.
            </small>
            <small>
              Ce diagnostic ne prouve ni la conservation locale cut-cell, ni la parité du WGSL généré avec la source TSL, ni une Weighted State Redistribution complète.
            </small>
            {smallCellGpuRhsReport.warnings.slice(0, 5).map((warning) => (
              <small className="emitter-warning" key={warning}>{warning}</small>
            ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadSmallCellGpuRhsDiagnosticReport(smallCellGpuRhsReport)}
              >
                Exporter JSON
              </button>
              <button
                className="text-button"
                type="button"
                onClick={onClearSmallCellGpuRhsDiagnostic}
              >
                Effacer
              </button>
            </div>
          </div>
        )}
    </>
  );
}

function OwnershipCsrSection({ model }: { model: VolumeSolidsModel }) {
  const { ownershipCsrReport, ownershipCsrBusy, rigidMotionCampaignBusy, onRunOwnershipCsrDiagnostic, onClearOwnershipCsrDiagnostic, ownershipCsrAvailable, ownershipCsrStale } = model;
  return (
    <>
        <div className="aperture-calibration-actions" aria-label="Diagnostic ownership CSR">
          <button
            className="secondary-button"
            type="button"
            disabled={!ownershipCsrAvailable}
            onClick={onRunOwnershipCsrDiagnostic}
          >
            {ownershipCsrBusy ? 'Ownership CSR…' : 'Valider ownership CSR'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!ownershipCsrReport || ownershipCsrBusy || rigidMotionCampaignBusy}
            onClick={() => {
              if (ownershipCsrReport) {
                downloadOwnershipCsrDiagnosticReport(ownershipCsrReport);
              }
            }}
          >
            Exporter ownership
          </button>
        </div>
        {ownershipCsrReport && (
          <div
            className="collision-validation-card"
            data-stale={ownershipCsrStale ? 'true' : 'false'}
          >
            <div className="collision-validation-card__header">
              <div>
                <span>Ownership CSR · clamp / one-ring / GPU</span>
                <strong>
                  {ownershipCsrReport.neighborhoods.smallCellCount.toLocaleString('fr-FR')} petite(s) cellule(s)
                </strong>
              </div>
              <small>
                {ownershipCsrReport.method}
                {ownershipCsrStale ? ' · résultat obsolète' : ''}
              </small>
            </div>
            <dl className="collision-validation-grid">
              <div>
                <dt>Conservation ownership CPU</dt>
                <dd>{ownershipCsrReport.paths.ownershipCsr.relativeConservationError.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Δ ownership / one-ring L1</dt>
                <dd>{ownershipCsrReport.comparisons.ownershipVsOneRingL1.toExponential(3)}</dd>
              </div>
              <div>
                <dt>CSR memberships</dt>
                <dd>{ownershipCsrReport.csr.membershipCount.toLocaleString('fr-FR')}</dd>
              </div>
              <div>
                <dt>GPU finalize mesuré</dt>
                <dd>{ownershipCsrReport.interpretation.gpuFinalizeParityMeasured ? 'oui' : 'non'}</dd>
              </div>
              <div>
                <dt>GPU↔CPU divergence L1 rel.</dt>
                <dd>
                  {ownershipCsrReport.gpuParity?.executed
                    ? ownershipCsrReport.gpuParity.gpuVsCpuDivergence.relativeL1Error.toExponential(3)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>Heuristique parité TSL</dt>
                <dd>{ownershipCsrReport.interpretation.provesTslParity ? 'ok' : 'non / N/A'}</dd>
              </div>
              <div>
                <dt>CSR status (GPU)</dt>
                <dd>{ownershipCsrReport.gpuParity?.csrStatus ?? '—'}</dd>
              </div>
              <div>
                <dt>CPU total</dt>
                <dd>
                  {ownershipCsrReport.timings?.totalCpuMilliseconds != null
                    ? `${ownershipCsrReport.timings.totalCpuMilliseconds.toFixed(1)} ms`
                    : '—'}
                </dd>
              </div>
            </dl>
            <small>
              Readback user-triggered (RHS brut + divergence ownership). Le miroir CPU applique le CSR inversé
              puis la normalisation α. Le clamp reste le défaut runtime ; ce diagnostic force ownership une fois puis restaure.
            </small>
            {ownershipCsrReport.warnings.slice(0, 5).map((warning) => (
              <small className="emitter-warning" key={warning}>{warning}</small>
            ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadOwnershipCsrDiagnosticReport(ownershipCsrReport)}
              >
                Exporter JSON
              </button>
              <button
                className="text-button"
                type="button"
                onClick={onClearOwnershipCsrDiagnostic}
              >
                Effacer
              </button>
            </div>
          </div>
        )}
    </>
  );
}

function PressureConvergenceSection({ model }: { model: VolumeSolidsModel }) {
  const { metricsStore, pressureConvergenceReport, pressureConvergenceBusy, rigidMotionCampaignBusy, onRunPressureConvergenceDiagnostic, onClearPressureConvergenceDiagnostic, pressureConvergenceAvailable, pressureConvergenceStale } = model;
  return (
    <>
        <div className="aperture-calibration-actions" aria-label="Convergence de pression">
          <button
            className="secondary-button"
            type="button"
            disabled={!pressureConvergenceAvailable}
            onClick={onRunPressureConvergenceDiagnostic}
          >
            {pressureConvergenceBusy ? 'Sweep Jacobi en cours…' : 'Balayer Jacobi'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!pressureConvergenceReport || pressureConvergenceBusy || rigidMotionCampaignBusy}
            onClick={() => {
              if (pressureConvergenceReport) {
                downloadPressureConvergenceDiagnosticReport(pressureConvergenceReport);
              }
            }}
          >
            Exporter convergence
          </button>
        </div>
        {pressureConvergenceReport && (
          <div
            className="collision-validation-card"
            data-stale={pressureConvergenceStale ? 'true' : 'false'}
          >
            <div className="collision-validation-card__header">
              <div>
                <span>Convergence de pression</span>
                <strong>{pressureConvergenceReport.recommendedIterations} itérations recommandées</strong>
              </div>
              <PressureConvergenceStaleBadge
                report={pressureConvergenceReport}
                structuralStale={pressureConvergenceStale}
                metricsStore={metricsStore}
              />
            </div>
            <dl className="collision-validation-grid">
              <div>
                <dt>Plancher résidu L2 / L∞</dt>
                <dd>{pressureConvergenceReport.residualFloor.l2.toExponential(3)} / {pressureConvergenceReport.residualFloor.lInf.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Plancher atteint à</dt>
                <dd>{pressureConvergenceReport.residualFloor.achievedAtIterations} itérations</dd>
              </div>
              <div>
                <dt>Petites cellules</dt>
                <dd>{pressureConvergenceReport.smallCellCount.toLocaleString('fr-FR')}</dd>
              </div>
              <div>
                <dt>Retours décroissants</dt>
                <dd>{pressureConvergenceReport.diminishingReturnIteration === null ? 'non détectés' : `${pressureConvergenceReport.diminishingReturnIteration} itérations`}</dd>
              </div>
              <div>
                <dt>Hausses du résidu</dt>
                <dd>{pressureConvergenceReport.monotonicityViolationCount}</dd>
              </div>
              <div>
                <dt>Readback ponctuel</dt>
                <dd>{pressureConvergenceReport.readback.textureCount} textures · {formatVolumeBytes(pressureConvergenceReport.readback.byteLength)}</dd>
              </div>
              <div>
                <dt>CPU total / chemins pression</dt>
                <dd>{pressureConvergenceReport.timings.totalCpuMilliseconds.toFixed(1)} / {pressureConvergenceReport.timings.pressurePathCpuMilliseconds.toFixed(1)} ms</dd>
              </div>
              <div>
                <dt>État simulé</dt>
                <dd>{pressureConvergenceReport.simulationTime.toFixed(3)} s</dd>
              </div>
            </dl>
            <table className="aperture-calibration-table tabular-nums" aria-label="Sweep de convergence Jacobi">
              <thead>
                <tr className="aperture-calibration-table__row aperture-calibration-table__row--header">
                  <th scope="col">Itérations</th><th scope="col">Résidu L2</th><th scope="col">Résidu L∞</th><th scope="col">Ratio L2</th><th scope="col">Δ pression RMS</th>
                </tr>
              </thead>
              <tbody>
                {pressureConvergenceReport.samples.map((sample) => (
                  <tr
                    className="aperture-calibration-table__row"
                    key={sample.iterations}
                    data-recommended={sample.iterations === pressureConvergenceReport.recommendedIterations ? 'true' : 'false'}
                  >
                    <th scope="row">{sample.iterations}</th>
                    <td>{sample.residual.allFluidCells.l2.toExponential(2)}</td>
                    <td>{sample.residual.allFluidCells.lInf.toExponential(2)}</td>
                    <td>{sample.residualL2RatioFromFirst.toFixed(3)}×</td>
                    <td>{sample.pressureDeltaFromPrevious ? sample.pressureDeltaFromPrevious.rootMeanSquareError.toExponential(2) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>{pressureConvergenceReport.recommendationReason}</small>
            <small>
              Le même RHS et le même warm start sont utilisés pour tous les points. La pression est restaurée après le diagnostic ; la recommandation reste heuristique et propre à l’état simulé capturé.
            </small>
            {pressureConvergenceReport.warnings.slice(0, 5).map((warning) => (
              <small className="emitter-warning" key={warning}>{warning}</small>
            ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadPressureConvergenceDiagnosticReport(pressureConvergenceReport)}
              >
                Exporter JSON
              </button>
              <button
                className="text-button"
                type="button"
                onClick={onClearPressureConvergenceDiagnostic}
              >
                Effacer
              </button>
            </div>
          </div>
        )}
    </>
  );
}

function CollisionRuntimeStatus({ model }: { model: VolumeSolidsModel }) {
  const { metrics, profile, metricsStore } = model;
  return (
    <>
        <div className="collision-status" data-state={metrics.collisionStatus}>
          <span>Champ collision · {metrics.collisionStatus}</span>
          <strong>{metrics.collisionSolidVoxelCount.toLocaleString('fr-FR')} voxels solides</strong>
          <small>
            grille {(metrics.collisionGrid?.[0] ? metrics.collisionGrid : profile.collisionGrid).join('×')} ·
            {' '}{metrics.collisionTriangleCount.toLocaleString('fr-FR')} triangles ·
            {' '}{metrics.collisionSourceEmitterCount.toLocaleString('fr-FR')} source(s) ·
            {' '}{metrics.collisionNormalVoxelCount.toLocaleString('fr-FR')} normales ·
            {' '}{metrics.collisionBuildMilliseconds > 0 ? `${metrics.collisionBuildMilliseconds.toFixed(1)} ms total` : 'non construit'}
          </small>
          {metrics.collisionStatus === 'ready' && (
            <>
              <small>
                EDT euclidien · cellule min. {metrics.collisionMinimumCellSize.toFixed(3)} u ·
                {' '}bande {metrics.collisionDistanceBandWorld.toFixed(2)} u ·
                {' '}risque de fuite {metrics.collisionLeakRisk} ·
                {' '}faces partielles {metrics.collisionPartiallyOpenFaceCount.toLocaleString('fr-FR')}
              </small>
              <small>
                composantes : {metrics.collisionSolidComponentCount} solide(s), {metrics.collisionSurfaceComponentCount} surface(s), {metrics.collisionInteriorComponentCount} intérieur(s) ·
                {' '}cache {metrics.collisionCacheHit ? 'hit' : 'miss'} ({metrics.collisionCacheEntries} entrée(s), {metrics.collisionCacheMiB.toFixed(1)} / {metrics.collisionCacheBudgetMiB.toFixed(0)} Mio) · clé {metrics.collisionCacheKey ? metrics.collisionCacheKey.slice(0, 18) + '…' : '—'}
              </small>
              <small>
                extraction {metrics.collisionExtractionMilliseconds.toFixed(1)} ms · hash {metrics.collisionHashMilliseconds.toFixed(1)} ms ·
                {' '}restauration cache {metrics.collisionCacheRestoreMilliseconds.toFixed(2)} ms · voxelisation {metrics.collisionVoxelizationMilliseconds.toFixed(1)} ms · upload CPU {metrics.collisionUploadMilliseconds.toFixed(1)} ms
              </small>
              <small>
                apertures demandées {metrics.collisionFaceApertureRequestedMode} · actives {metrics.collisionFaceApertureMode} ·
                {' '}{metrics.collisionFaceApertureMethod} · {metrics.collisionFaceApertureSupersample}× ·
                {' '}ouverture moyenne {(metrics.collisionMeanFaceOpenFraction * 100).toFixed(1)} % ·
                {' '}fluidité moyenne {(metrics.collisionCoarseFluidVolumeFractionMean * 100).toFixed(1)} % ·
                {' '}petites cellules {metrics.collisionSmallFluidCellCount.toLocaleString('fr-FR')} · seuil {(metrics.collisionApertureMinimumFluidFraction * 100).toFixed(0)} % · stabilisation {metrics.collisionSmallCellStabilization}
              </small>
              <small>
                mouvement solide : demandé {metrics.collisionMotionRequestedMode} ·
                {' '}{metrics.collisionMotionActive ? 'actif' : 'inactif'} ·
                {' '}{metrics.collisionMotionMethod} · apertures {metrics.collisionMotionApertureMethod} ·
                {' '}paroi {(metrics.collisionMotionWallCoupling * 100).toFixed(0)} %
              </small>
              <RigidMotionLiveReadout metricsStore={metricsStore} />
              {metrics.collisionMotionRequestedMode === 'selected-rigid'
                && !metrics.collisionMotionActive
                && metrics.collisionMotionFallbackReason && (
                <small className="emitter-warning">
                  Solide rigide inactif : {metrics.collisionMotionFallbackReason}
                </small>
              )}
              {metrics.collisionFaceApertureFallbackApplied && (
                <small className="emitter-warning">
                  Fallback automatique vers {metrics.collisionFaceApertureMode} : {metrics.collisionFaceApertureFallbackReason ?? 'contours géométriques non fiables'}.
                </small>
              )}
              <small>
                champ partagé : {metrics.collisionFaceApertureVoxelCount.toLocaleString('fr-FR')} voxel(s) de construction ·
                {' '}{metrics.collisionFaceApertureCandidateTests.toLocaleString('fr-FR')} tests géométriques ·
                {' '}désaccords de symétrie {metrics.collisionFaceApertureSymmetryMismatchCount}
              </small>
              {metrics.collisionFaceApertureRequestedMode === 'geometric-cutcell' && (
                <small>
                  volumes cut-cell : {metrics.collisionGeometricCellVolumeReliable ? 'fiables' : 'non fiables'} ·
                  {' '}{metrics.collisionGeometricCellVolumePartialCellCount.toLocaleString('fr-FR')} cellule(s) partielle(s) ·
                  {' '}{metrics.collisionGeometricCellVolumeTriangleCellTests.toLocaleString('fr-FR')} tests triangle/cellule ·
                  {' '}écart axial moyen {(metrics.collisionGeometricCellVolumeMeanAxisSpread * 100).toFixed(3)} % ·
                  {' '}max. {(metrics.collisionGeometricCellVolumeMaximumAxisSpread * 100).toFixed(3)} % ·
                  {' '}erreur volume global {metrics.collisionGeometricCellVolumeRelativeError === null
                    ? '—'
                    : `${(metrics.collisionGeometricCellVolumeRelativeError * 100).toFixed(3)} %`}
                  {metrics.collisionGeometricCellVolumeOrientationFlipped ? ' · orientation corrigée' : ''}
                </small>
              )}
              {metrics.collisionFaceApertureRequestedMode === 'geometric-cutcell' && (
                <small>
                  faces booléennes : {metrics.collisionGeometricFacePolygonBooleanMethod} ·
                  {' '}{metrics.collisionGeometricFaceBooleanSegmentPairTests.toLocaleString('fr-FR')} tests segment/segment ·
                  {' '}{metrics.collisionGeometricFaceCoplanarOverlapFaceCount.toLocaleString('fr-FR')} face(s) avec recouvrement ·
                  {' '}double comptage supprimé {metrics.collisionGeometricFaceCoplanarUnionAreaSaved.toExponential(2)} u² ·
                  {' '}écart ancien max. {(metrics.collisionGeometricFaceLegacyMaximumDifference * 100).toFixed(3)} %
                </small>
              )}
              {metrics.collisionFaceApertureRequestedMode === 'geometric-cutcell' && (
                <small>
                  packing RGBA8 : {metrics.collisionGeometricPackedConsistencyReliable ? 'cohérent' : 'limité'} ·
                  {' '}erreur face max. {metrics.collisionGeometricPackedFaceMaximumError.toExponential(2)} ·
                  {' '}fraction fluide max. {metrics.collisionGeometricPackedFluidMaximumError.toExponential(2)} ·
                  {' '}oracle pression {metrics.collisionGeometricPackedPressureOracleExecuted
                    ? `${metrics.collisionGeometricPackedPressureOracleCellCount.toLocaleString('fr-FR')} cellules · L2 ${metrics.collisionGeometricPackedPressureResidualL2.toExponential(2)} · L∞ ${metrics.collisionGeometricPackedPressureResidualLInf.toExponential(2)}`
                    : `non exécuté (budget ${metrics.collisionGeometricPackedPressureOracleMaximumCells.toLocaleString('fr-FR')})`}
                </small>
              )}
            </>
          )}
          {metrics.collisionWarnings.slice(0, 3).map((warning) => (
            <small className="emitter-warning" key={warning}>{warning}</small>
          ))}
        </div>
    </>
  );
}

function CollisionValidationSection({ model }: { model: VolumeSolidsModel }) {
  const { collisionValidation, collisionValidationBusy, onRunCollisionValidation, onClearCollisionValidation, collisionValidationAvailable, collisionValidationStale } = model;
  return (
    <>
        <div className="collision-validation-actions" aria-label="Validation ponctuelle des collisions">
          <button
            className="secondary-button"
            type="button"
            disabled={!collisionValidationAvailable}
            onClick={() => onRunCollisionValidation(1)}
          >
            {collisionValidationBusy ? 'Mesure…' : 'Mesurer + 1 rebuild'}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!collisionValidationAvailable}
            onClick={() => onRunCollisionValidation(10)}
          >
            Valider ×10
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!collisionValidationAvailable}
            onClick={() => onRunCollisionValidation(50)}
          >
            Stress ×50
          </button>
        </div>
        {collisionValidation && (
          <div className="collision-validation-card" data-stale={collisionValidationStale ? 'true' : 'false'}>
            <div className="collision-validation-card__header">
              <div>
                <span>Validation collision</span>
                <strong>révision {collisionValidation.collisionRevision}</strong>
              </div>
              {collisionValidationStale && <small>Résultat obsolète : la géométrie collision a changé.</small>}
            </div>
            <dl className="collision-validation-grid">
              <div>
                <dt>Pénétration</dt>
                <dd>{(collisionValidation.boundary.penetrationSampleRatio * 100).toFixed(3)} %</dd>
              </div>
              <div>
                <dt>Vitesse entrante moyenne</dt>
                <dd>{collisionValidation.boundary.meanInwardNormalVelocity.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Vitesse entrante max.</dt>
                <dd>{collisionValidation.boundary.maximumInwardNormalVelocity.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Flux entrant estimé</dt>
                <dd>{collisionValidation.boundary.inwardNormalFluxEstimate.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Fumée dans solide</dt>
                <dd>{(collisionValidation.boundary.smokeInsideSolidRatio * 100).toFixed(4)} %</dd>
              </div>
              <div>
                <dt>Divergence interface L∞</dt>
                <dd>{collisionValidation.boundary.divergenceInterfaceLInf.toExponential(3)}</dd>
              </div>
              <div>
                <dt>Rebuild p50 / p95</dt>
                <dd>{collisionValidation.rebuild.totalMillisecondsP50.toFixed(1)} / {collisionValidation.rebuild.totalMillisecondsP95.toFixed(1)} ms</dd>
              </div>
              <div>
                <dt>Cache</dt>
                <dd>{collisionValidation.rebuild.cacheHits}/{collisionValidation.rebuild.completedIterations} hit(s)</dd>
              </div>
            </dl>
            <CollisionSmokeDistribution
              distribution={collisionValidation.boundary.smokeDistribution}
              capturedAtSimulationTime={collisionValidation.boundary.capturedAtSimulationTime}
            />
            {[...collisionValidation.boundary.warnings, ...collisionValidation.rebuild.warnings]
              .slice(0, 4)
              .map((warning) => (
                <small className="emitter-warning" key={warning}>{warning}</small>
              ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadCollisionValidationReport(collisionValidation)}
              >
                Exporter validation JSON
              </button>
              <button className="text-button" type="button" onClick={onClearCollisionValidation}>Effacer</button>
            </div>
          </div>
        )}
    </>
  );
}

function GeometricApertureSection({ model }: { model: VolumeSolidsModel }) {
  const { geometricApertureReport, geometricApertureBusy, onRunGeometricApertureReference, onClearGeometricApertureReference, geometricApertureAvailable, geometricApertureStale } = model;
  return (
    <>
        <div className="collision-validation-actions" aria-label="Référence géométrique des apertures">
          <button
            className="secondary-button"
            type="button"
            disabled={!geometricApertureAvailable}
            onClick={onRunGeometricApertureReference}
          >
            {geometricApertureBusy ? 'Assemblage géométrique…' : 'Comparer actif / référence géométrique'}
          </button>
        </div>
        {geometricApertureReport && (
          <div className="collision-validation-card" data-stale={geometricApertureStale ? 'true' : 'false'}>
            <div className="collision-validation-card__header">
              <div>
                <span>Référence géométrique</span>
                <strong>
                  {geometricApertureReport.geometric.reliableClosedManifoldReference
                    ? 'contours fermés fiables'
                    : 'référence qualitative'}
                </strong>
              </div>
              {geometricApertureStale && <small>Résultat obsolète : la géométrie collision a changé.</small>}
            </div>
            <dl className="collision-validation-grid">
              <div><dt>Mode demandé</dt><dd>{geometricApertureReport.activeSolver.requestedMode}</dd></div>
              <div><dt>Mode actif</dt><dd>{geometricApertureReport.activeSolver.activeMode}</dd></div>
              <div><dt>MAE champ actif</dt><dd>{(geometricApertureReport.activeSolverComparison.meanAbsoluteError * 100).toFixed(3)} %</dd></div>
              <div><dt>RMSE champ actif</dt><dd>{(geometricApertureReport.activeSolverComparison.rootMeanSquareError * 100).toFixed(3)} %</dd></div>
              <div><dt>MAE SDF de référence</dt><dd>{(geometricApertureReport.comparison.meanAbsoluteError * 100).toFixed(3)} %</dd></div>
              <div><dt>Dans ±5 %</dt><dd>{(geometricApertureReport.activeSolverComparison.withinFivePercentRatio * 100).toFixed(1)} %</dd></div>
              <div><dt>Faces géométriques partielles</dt><dd>{geometricApertureReport.geometric.partiallyOpenFaceCount.toLocaleString('fr-FR')}</dd></div>
              <div><dt>Faces actives partielles</dt><dd>{geometricApertureReport.activeSolverComparison.candidatePartialFaceCount.toLocaleString('fr-FR')}</dd></div>
              <div><dt>Boucles / chaînes ouvertes</dt><dd>{geometricApertureReport.geometric.closedLoopCount} / {geometricApertureReport.geometric.openChainComponentCount}</dd></div>
              <div><dt>Temps CPU</dt><dd>{geometricApertureReport.elapsedMilliseconds.toFixed(1)} ms</dd></div>
            </dl>
            {geometricApertureReport.activeSolver.fallbackApplied && (
              <small className="emitter-warning">
                Fallback : {geometricApertureReport.activeSolver.fallbackReason ?? 'raison non précisée'}.
              </small>
            )}
            {geometricApertureReport.warnings.slice(0, 4).map((warning) => (
              <small className="emitter-warning" key={warning}>{warning}</small>
            ))}
            <div className="collision-validation-card__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => downloadGeometricApertureReferenceReport(geometricApertureReport)}
              >
                Exporter référence JSON
              </button>
              <button className="text-button" type="button" onClick={onClearGeometricApertureReference}>Effacer</button>
            </div>
          </div>
        )}
    </>
  );
}

function CollisionNotes() {
  return (
    <p
      className="control-note control-note--compact"
      data-tip="Validation = readback GPU à la demande (flux normal, pénétration, fumée dans solide, divergence) — jamais par frame, pas cut-cell conservatif. Rotations auto gelées si collisions actives. Voxelisation coopérative + cache LRU SHA-256. Morpho/composantes = corrections discrètes. Glissement/fraction/redistrib. dans DialKit Solides."
    >
      Diagnostics collision · on-demand · non cut-cell
    </p>
  );
}

type SolidsSubTab = 'reglages' | 'mouvement' | 'mesures';

export function VolumeSolidsCategory(
  props: VolumeControlPanelFlatProps & { audienceMode?: 'creation' | 'lab' },
) {
  const model = useVolumeSolidsModel(props);
  const { controls, onChange } = model;
  const audienceMode = props.audienceMode ?? 'lab';
  const measuresAvailable = audienceMode === 'lab';
  const [subTab, setSubTab] = useState<SolidsSubTab>('reglages');
  const activeSubTab: SolidsSubTab = !measuresAvailable && subTab === 'mesures'
    ? 'reglages'
    : subTab;

  return (
     <ControlSection
        title="Solides et collisions"
        action={(
          <ResetButton
            label="Réinit."
            onClick={() => {
              applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.collisionsCore);
              applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.collisionsResponse);
            }}
          />
        )}
      >
        <div className="panel-subnav" role="tablist" aria-label="Sections solides">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'reglages'}
            data-active={activeSubTab === 'reglages' ? 'true' : 'false'}
            onClick={() => setSubTab('reglages')}
          >
            Réglages
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'mouvement'}
            data-active={activeSubTab === 'mouvement' ? 'true' : 'false'}
            onClick={() => setSubTab('mouvement')}
          >
            Mouvement
          </button>
          {measuresAvailable && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'mesures'}
              data-active={activeSubTab === 'mesures' ? 'true' : 'false'}
              onClick={() => setSubTab('mesures')}
            >
              Mesures
            </button>
          )}
        </div>

        {activeSubTab === 'reglages' && (
          <>
            {audienceMode === 'lab' && (
              <>
                <SolidsActivationControls model={model} />
                <SolidsGeometryControls model={model} />
              </>
            )}
            {audienceMode === 'creation' && (
              <p className="control-note control-note--compact">
                Activation, remplissage et glissement : onglet Sélection.
              </p>
            )}
            <CollisionRuntimeStatus model={model} />
            {audienceMode === 'creation' && (
              <p className="control-note control-note--compact">
                Diagnostics GPU → mode Labo · Mesures
              </p>
            )}
            {audienceMode === 'lab' && <CollisionNotes />}
          </>
        )}

        {activeSubTab === 'mouvement' && (
          <>
            {audienceMode === 'lab' ? (
            <label
              className="select-row"
              data-tip={
                controls.collisionMotionMode === 'selected-rigid'
                  ? 'Warp rigide expérimental (un seul solide). Mesures de paroi / campagne : Labo → Mesures.'
                  : 'Statique : toute transform de l’émetteur sélectionné invalide le champ et reconstruit.'
              }
            >
              <span>Mouvement du solide</span>
              <select
                value={controls.collisionMotionMode}
                disabled={!controls.collisionsEnabled}
                onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(
                  'collisionMotionMode',
                  event.currentTarget.value as VolumeControls['collisionMotionMode'],
                )}
              >
                <option value="static">Statique · reconstruction après transform</option>
                <option value="selected-rigid">Rigide sélectionné · warp expérimental</option>
              </select>
            </label>
            ) : (
              <p className="control-note control-note--compact">
                {controls.collisionMotionMode === 'selected-rigid'
                  ? 'Rigide sélectionné · réglage dans Sélection'
                  : 'Statique · réglage dans Sélection'}
              </p>
            )}
            {controls.collisionMotionMode === 'selected-rigid' && measuresAvailable && (
              <>
                <RigidMotionBoundarySection model={model} />
                <RigidMotionCampaignSection model={model} />
              </>
            )}
            {controls.collisionMotionMode === 'selected-rigid' && !measuresAvailable && (
              <p className="control-note control-note--compact">
                Warp rigide · mesures en Labo
              </p>
            )}
          </>
        )}

        {activeSubTab === 'mesures' && measuresAvailable && (
          <>
            {controls.collisionMotionMode === 'selected-rigid' && (
              <>
                <RigidMotionBoundarySection model={model} />
                <RigidMotionCampaignSection model={model} />
              </>
            )}
            {controls.collisionMotionMode !== 'selected-rigid'
              && (model.rigidMotionDiagnosticReport || model.rigidMotionCampaignReport) && (
              <>
                <p className="control-note control-note--compact" role="status">
                  Le warp rigide n’est plus actif. Les dernières mesures restent consultables
                  comme résultats historiques et ne décrivent pas nécessairement la scène courante.
                </p>
                {model.rigidMotionDiagnosticReport && (
                  <div className="control-subsection">
                    <span className="control-subsection__title">Dernière mesure de paroi</span>
                    <RigidMotionBoundarySection model={model} historyOnly />
                  </div>
                )}
                {model.rigidMotionCampaignReport && (
                  <RigidMotionCampaignSection model={model} historyOnly />
                )}
              </>
            )}
            <ApertureCalibrationSection model={model} />
            <SmallCellStudySection model={model} />
            <SmallCellGpuRhsSection model={model} />
            <OwnershipCsrSection model={model} />
            <PressureConvergenceSection model={model} />
            <CollisionValidationSection model={model} />
            <GeometricApertureSection model={model} />
            <CollisionNotes />
          </>
        )}
     </ControlSection>
  );
}
