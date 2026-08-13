import {
  lazy,
  Suspense,
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  clearPlanarControls,
} from '../components/planarControlPersistence';
import { DEFAULT_PLANAR_CONTROLS } from '../components/planarControlPresets';
import type { VolumeControlPanelProps } from '../components/VolumeControlPanel';
import {
  downloadApertureCalibrationArtifact,
  downloadBrowserBaselineArtifact,
  downloadRigidMotionCampaignArtifact,
} from '../hooks/useFlameLabTestApi';
import type { VolumeDiagnosticsController } from '../hooks/useVolumeDiagnosticsController';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
import { usePlanarMetrics, type RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type { VolumeOperationToken } from '../operations/volumeOperationCoordinator';
import type {
  FlameControls,
  VolumeControls,
  VolumeFieldMigrationMode,
  VolumeQuality,
} from '../types';
import type { ViewportAppearance } from '../viewport/viewportAppearance';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';

const PlanarControlPanel = lazy(async () => {
  const module = await import('../components/PlanarControlPanel');
  return { default: module.PlanarControlPanel };
});

const VolumeControlPanel = lazy(async () => {
  const module = await import('../components/VolumeControlPanel');
  return { default: module.VolumeControlPanel };
});

export interface AppControlWorkspaceProps {
  isVolume: boolean;
  appearance: ViewportAppearance;
  onAppearanceChange: (appearance: ViewportAppearance) => void;
  audienceMode: WorkbenchAudienceMode;
  operation: {
    active: VolumeOperationToken | null;
    busy: VolumeOperationBusyState;
  };
  planar: {
    controls: FlameControls;
    metricsStore: RuntimeMetricsStore;
    setControls: Dispatch<SetStateAction<FlameControls>>;
    setResetToken: Dispatch<SetStateAction<number>>;
    updateControl: <Key extends keyof FlameControls>(key: Key, value: FlameControls[Key]) => void;
    switchBackend(): Promise<void>;
  };
  volume: {
    controls: VolumeControls;
    quality: VolumeQuality;
    metricsStore: RuntimeMetricsStore;
    fieldMigrationMode: VolumeFieldMigrationMode;
    setFieldMigrationMode: Dispatch<SetStateAction<VolumeFieldMigrationMode>>;
    setCaptureToken: Dispatch<SetStateAction<number>>;
    updateControl: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void;
    workspace: VolumeSceneWorkspace;
    diagnostics: VolumeDiagnosticsController;
  };
}

function ControlPanelFallback() {
  return <p role="status">Chargement des contrôles…</p>;
}

type PlanarMetricsPanelProps = Omit<
  ComponentProps<typeof PlanarControlPanel>,
  'metrics'
> & { metricsStore: RuntimeMetricsStore };

function PlanarMetricsPanel({ metricsStore, ...props }: PlanarMetricsPanelProps) {
  const metrics = usePlanarMetrics(metricsStore);
  return <PlanarControlPanel {...props} metrics={metrics} />;
}

function VolumePanelAdapter({
  model,
  operationBusy,
  appearance,
  onAppearanceChange,
  audienceMode,
}: {
  model: AppControlWorkspaceProps['volume'];
  operationBusy: VolumeOperationBusyState;
  appearance: ViewportAppearance;
  onAppearanceChange: (appearance: ViewportAppearance) => void;
  audienceMode: WorkbenchAudienceMode;
}) {
  const {
    controls,
    quality,
    metricsStore,
    fieldMigrationMode,
    setFieldMigrationMode,
    setCaptureToken,
    updateControl,
    workspace,
    diagnostics,
  } = model;
  const { state: scene, actions: sceneActions, history } = workspace;
  const { state: diagnosticState, actions: diagnosticActions } = diagnostics;
  const { reports } = diagnosticState;

  const panelProps: VolumeControlPanelProps = {
    controls,
    quality,
    metricsStore,
    emitterScene: scene.emitterScene,
    fieldMigrationMode,
    sceneBusy: operationBusy.scene,
    sceneStatus: scene.sceneStatus,
    historyState: scene.history,
    assetGarbageCollection: scene.assetGarbageCollection,
    audienceMode,
    collisionValidation: reports.collisionValidation,
    collisionValidationBusy: operationBusy.collisionValidation,
    apertureCalibrationReport: reports.apertureCalibrationArtifact?.report ?? null,
    apertureCalibrationBusy: operationBusy.apertureCalibration,
    geometricApertureReport: reports.geometricApertureReport,
    geometricApertureBusy: operationBusy.geometricAperture,
    smallCellStudyReport: reports.smallCellStudyReport,
    smallCellStudyBusy: operationBusy.smallCellStudy,
    smallCellGpuRhsReport: reports.smallCellGpuRhsReport,
    smallCellGpuRhsBusy: operationBusy.smallCellGpuRhs,
    ownershipCsrReport: reports.ownershipCsrReport,
    ownershipCsrBusy: operationBusy.ownershipCsr,
    pressureConvergenceReport: reports.pressureConvergenceReport,
    pressureConvergenceBusy: operationBusy.pressureConvergence,
    rigidMotionDiagnosticReport: reports.rigidMotionDiagnosticReport,
    rigidMotionDiagnosticBusy: operationBusy.rigidMotionDiagnostic,
    rigidMotionCampaignReport: reports.rigidMotionCampaignArtifact?.report ?? null,
    rigidMotionCampaignBusy: operationBusy.rigidMotionCampaign,
    rigidMotionCampaignPreset: diagnosticState.rigidMotionCampaignPreset,
    rigidMotionCampaignRuntimeProfile: diagnosticState.rigidMotionCampaignRuntimeProfile,
    browserBaselineFixture: diagnosticState.browserBaselineFixture,
    browserBaselineReport: diagnosticState.browserBaselineArtifact?.report ?? null,
    browserBaselineBusy: operationBusy.browserBaseline,
    viewportAppearance: appearance,
    onViewportAppearanceChange: onAppearanceChange,
    onSwitchBackend: (next) => { void sceneActions.changeBackend(next); },
    onRunCollisionValidation: (iterations) => { void diagnosticActions.runCollisionValidation(iterations); },
    onClearCollisionValidation: () => diagnosticActions.setCollisionValidation(null),
    onRunApertureCalibration: () => { void diagnosticActions.runApertureCalibration(); },
    onExportApertureCalibration: () => {
      if (reports.apertureCalibrationArtifact) {
        downloadApertureCalibrationArtifact(reports.apertureCalibrationArtifact);
      }
    },
    onClearApertureCalibration: () => diagnosticActions.setApertureCalibrationArtifact(null),
    onRunGeometricApertureReference: () => {
      void diagnosticActions.runGeometricApertureReference().catch(() => undefined);
    },
    onClearGeometricApertureReference: () => diagnosticActions.setGeometricApertureReport(null),
    onRunSmallCellStudy: () => {
      void diagnosticActions.runSmallCellConservationStudy().catch(() => undefined);
    },
    onClearSmallCellStudy: () => diagnosticActions.setSmallCellStudyReport(null),
    onRunSmallCellGpuRhsDiagnostic: () => {
      void diagnosticActions.runSmallCellGpuRhsDiagnostic().catch(() => undefined);
    },
    onClearSmallCellGpuRhsDiagnostic: () => diagnosticActions.setSmallCellGpuRhsReport(null),
    onRunOwnershipCsrDiagnostic: () => {
      void diagnosticActions.runSmallCellOwnershipCsrDiagnostic().catch(() => undefined);
    },
    onClearOwnershipCsrDiagnostic: () => diagnosticActions.setOwnershipCsrReport(null),
    onRunPressureConvergenceDiagnostic: () => {
      void diagnosticActions.runPressureConvergenceDiagnostic().catch(() => undefined);
    },
    onClearPressureConvergenceDiagnostic: () => diagnosticActions.setPressureConvergenceReport(null),
    onRunRigidMotionBoundaryDiagnostic: () => {
      void diagnosticActions.runRigidMotionBoundaryDiagnostic().catch(() => undefined);
    },
    onClearRigidMotionBoundaryDiagnostic: () => diagnosticActions.setRigidMotionDiagnosticReport(null),
    onRigidMotionCampaignPresetChange: diagnosticActions.setRigidMotionCampaignPreset,
    onRigidMotionCampaignRuntimeProfileChange: diagnosticActions.setRigidMotionCampaignRuntimeProfile,
    onRunRigidMotionCampaign: () => {
      void diagnosticActions.runRigidMotionCampaign({
        runtimeProfile: diagnosticState.rigidMotionCampaignRuntimeProfile,
      }).catch(() => undefined);
    },
    onExportRigidMotionCampaign: () => {
      if (reports.rigidMotionCampaignArtifact) {
        downloadRigidMotionCampaignArtifact(reports.rigidMotionCampaignArtifact);
      }
    },
    onClearRigidMotionCampaign: () => diagnosticActions.setRigidMotionCampaignArtifact(null),
    onBrowserBaselineFixtureChange: diagnosticActions.setBrowserBaselineFixture,
    onRunBrowserBaseline: (preset) => { void diagnosticActions.runBrowserBaselinePreset(preset); },
    onExportBrowserBaseline: () => {
      if (diagnosticState.browserBaselineArtifact) {
        downloadBrowserBaselineArtifact(diagnosticState.browserBaselineArtifact);
      }
    },
    onClearBrowserBaseline: () => diagnosticActions.setBrowserBaselineArtifact(null),
    onChange: updateControl,
    onQualityChange: (nextQuality) => { void sceneActions.changeQuality(nextQuality); },
    onFieldMigrationModeChange: (mode) => {
      history.record('Changer le mode de migration', 'field-migration-mode');
      setFieldMigrationMode(mode);
    },
    onPreset: sceneActions.applyPreset,
    onReset: () => {
      diagnosticActions.setCollisionValidation(null);
      diagnosticActions.setGeometricApertureReport(null);
      diagnosticActions.setSmallCellStudyReport(null);
      diagnosticActions.setSmallCellGpuRhsReport(null);
      diagnosticActions.setPressureConvergenceReport(null);
      diagnosticActions.setRigidMotionDiagnosticReport(null);
      diagnosticActions.setRigidMotionCampaignArtifact(null);
      sceneActions.resetRuntime();
    },
    onRestore: () => { void sceneActions.restoreDefaults(); },
    onCapture: () => setCaptureToken((token) => token + 1),
    onExportScene: (includeFields) => { void sceneActions.exportSceneBundle(includeFields); },
    onImportScene: (file) => { void sceneActions.importSceneBundle(file); },
    onSaveSceneLocal: () => { void sceneActions.saveSceneLocally(); },
    onRestoreSceneLocal: () => { void sceneActions.restoreSceneLocally(); },
    onClearSceneLocal: sceneActions.clearLocalScene,
    onPurgeSceneAssets: () => { void sceneActions.purgeOrphanedSceneAssets(); },
    onUndoScene: () => { void history.navigate('undo'); },
    onRedoScene: () => { void history.navigate('redo'); },
    onHistoryGestureStart: history.beginGesture,
    onHistoryGestureEnd: history.endGesture,
    onNewScene: sceneActions.createDefaultScene,
    onImportFiles: (files) => { void sceneActions.requestEmitterImport(files); },
    onAddGroundFlame: () => sceneActions.issueEmitterCommand(
      { kind: 'add-ground-flame' },
      { label: 'Ajouter une flamme au sol', key: 'emitter:add-ground-flame' },
    ),
    onAddTeapot: () => sceneActions.issueEmitterCommand(
      { kind: 'add-teapot' },
      { label: 'Ajouter une théière', key: 'emitter:add-teapot' },
    ),
    onAddPrimitive: (shape: 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus') => sceneActions.issueEmitterCommand(
      { kind: 'add-primitive', shape },
      { label: `Ajouter ${shape}`, key: `emitter:add-primitive:${shape}` },
    ),
    onLoadRegressionFixture: () => { void sceneActions.requestRegressionFixture(); },
    onSelectEmitter: (emitterId) => sceneActions.issueEmitterCommand({ kind: 'select', emitterId }),
    onRemoveEmitter: (emitterId) => sceneActions.issueEmitterCommand(
      { kind: 'remove', emitterId },
      { label: 'Retirer un émetteur', key: `emitter:${emitterId}:remove` },
    ),
    onDuplicateEmitter: (emitterId) => sceneActions.issueEmitterCommand(
      { kind: 'duplicate', emitterId },
      { label: 'Dupliquer un émetteur', key: `emitter:${emitterId}:duplicate` },
    ),
    onRenameEmitter: (emitterId, name) => sceneActions.issueEmitterCommand(
      { kind: 'rename', emitterId, name },
      { label: 'Renommer un émetteur', key: `emitter:${emitterId}:rename` },
    ),
    onEmitterSelectionChange: (emitterId, primitiveIds) => sceneActions.issueEmitterCommand({
      kind: 'set-surfaces',
      emitterId,
      primitiveIds,
    }, {
      label: 'Modifier les surfaces combustibles',
      key: `emitter:${emitterId}:surfaces`,
      coalesceMs: 400,
    }),
    onEmitterSettingsChange: (emitterId, patch) => sceneActions.issueEmitterCommand({
      kind: 'update-settings',
      emitterId,
      patch,
    }, {
      label: 'Modifier les paramètres d’un émetteur',
      key: `emitter:${emitterId}:settings:${Object.keys(patch).sort().join('+')}`,
      coalesceMs: 500,
    }),
    onIgniteEmitter: (emitterId) => sceneActions.issueEmitterCommand(
      { kind: 'ignite', emitterId },
      { label: 'Allumer un émetteur', key: `emitter:${emitterId}:ignite` },
    ),
    onExtinguishEmitter: (emitterId) => sceneActions.issueEmitterCommand(
      { kind: 'extinguish', emitterId },
      { label: 'Éteindre un émetteur', key: `emitter:${emitterId}:extinguish` },
    ),
    onIgniteAll: () => sceneActions.issueEmitterCommand(
      { kind: 'ignite-all' },
      { label: 'Allumer tous les émetteurs', key: 'emitters:ignite-all' },
    ),
    onExtinguishAll: () => sceneActions.issueEmitterCommand(
      { kind: 'extinguish-all' },
      { label: 'Éteindre tous les émetteurs', key: 'emitters:extinguish-all' },
    ),
    onRewindTimeline: () => sceneActions.issueEmitterCommand(
      { kind: 'rewind-timeline' },
      { label: 'Rembobiner la timeline', key: 'timeline:rewind' },
    ),
    onDomainChange: sceneActions.applyDomain,
    onFitDomainToEmitter: sceneActions.fitDomainToEmitter,
  };

  return <VolumeControlPanel {...panelProps} />;
}

export function AppControlWorkspace({
  isVolume,
  appearance,
  onAppearanceChange,
  audienceMode,
  operation,
  planar,
  volume,
}: AppControlWorkspaceProps) {
  const operationBlocksSurface = operation.busy.any && operation.active?.kind !== 'scene';
  return (
    <aside
      className="control-panel"
      data-baseline-busy={operationBlocksSurface ? 'true' : 'false'}
      data-audience={audienceMode}
    >
      <Suspense fallback={<ControlPanelFallback />}>
        {isVolume ? (
          <VolumePanelAdapter
            model={volume}
            operationBusy={operation.busy}
            appearance={appearance}
            onAppearanceChange={onAppearanceChange}
            audienceMode={audienceMode}
          />
        ) : (
          <PlanarMetricsPanel
            controls={planar.controls}
            metricsStore={planar.metricsStore}
            audienceMode={audienceMode}
            viewportAppearance={appearance}
            onViewportAppearanceChange={onAppearanceChange}
            onChange={planar.updateControl}
            onPreset={(preset) => {
              planar.setControls({ ...preset });
              planar.setResetToken((token) => token + 1);
            }}
            onSwitchBackend={() => { void planar.switchBackend(); }}
            onReset={() => planar.setResetToken((token) => token + 1)}
            onRestore={() => {
              clearPlanarControls();
              planar.setControls({ ...DEFAULT_PLANAR_CONTROLS });
              planar.setResetToken((token) => token + 1);
            }}
          />
        )}
      </Suspense>
    </aside>
  );
}
