import {
  lazy,
  Suspense,
  useMemo,
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  clearPlanarControls,
} from '../components/planarControlPersistence';
import type { PlanarLabMode } from '../components/LiquidLab';
import { DEFAULT_PLANAR_CONTROLS } from '../components/planarControlPresets';
import type { VolumeControlPanelProps } from '../components/volume-panel/volumePanelProps';
import type { VolumeDiagnosticsController } from '../hooks/useVolumeDiagnosticsController';
import { createVolumePanelActionGroups } from './volumePanelActionGroups';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
import type { LookImageComparisonController } from '../hooks/useLookImageComparison';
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
  expertMode: boolean;
  isVolume: boolean;
  planarLabMode: PlanarLabMode;
  appearance: ViewportAppearance;
  onAppearanceChange: (appearance: ViewportAppearance) => void;
  audienceMode: WorkbenchAudienceMode;
  presentationActive?: boolean;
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
    lookImageComparison?: LookImageComparisonController;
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
  expertMode,
  model,
  operationBusy,
  appearance,
  onAppearanceChange,
  audienceMode,
}: {
  expertMode: boolean;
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
  const { state: scene, actions: workspaceScene, history } = workspace;
  const { state: diagnosticState, actions: workspaceDiagnostics } = diagnostics;
  const { reports } = diagnosticState;

  const { sceneActions, diagnosticActions, solidsActions } = useMemo(
    () => createVolumePanelActionGroups({
      workspaceScene,
      workspaceDiagnostics,
      history,
      reports,
      browserBaselineArtifact: diagnosticState.browserBaselineArtifact,
      rigidMotionCampaignRuntimeProfile: diagnosticState.rigidMotionCampaignRuntimeProfile,
      setFieldMigrationMode,
      setCaptureToken,
    }),
    [
      diagnosticState.browserBaselineArtifact,
      diagnosticState.rigidMotionCampaignRuntimeProfile,
      history,
      reports,
      setCaptureToken,
      setFieldMigrationMode,
      workspaceDiagnostics,
      workspaceScene,
    ],
  );

  const panelProps: VolumeControlPanelProps = {
    expertMode,
    controls,
    quality,
    metricsStore,
    emitterScene: scene.emitterScene,
    realism: scene.realism,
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
    onChange: updateControl,
    lookImageComparison: model.lookImageComparison,
    sceneActions,
    diagnosticActions,
    solidsActions,
  };

  return <VolumeControlPanel {...panelProps} />;
}

export function AppControlWorkspace({
  expertMode,
  isVolume,
  planarLabMode,
  appearance,
  onAppearanceChange,
  audienceMode,
  presentationActive = false,
  operation,
  planar,
  volume,
}: AppControlWorkspaceProps) {
  const operationBlocksSurface = operation.busy.any;
  return (
    <aside
      className="control-panel"
      data-baseline-busy={operationBlocksSurface ? 'true' : 'false'}
      data-audience={audienceMode}
      hidden={presentationActive}
      inert={presentationActive ? true : undefined}
    >
      <Suspense fallback={<ControlPanelFallback />}>
        {isVolume ? (
          <VolumePanelAdapter
            expertMode={expertMode}
            model={volume}
            operationBusy={operation.busy}
            appearance={appearance}
            onAppearanceChange={onAppearanceChange}
            audienceMode={audienceMode}
          />
        ) : planarLabMode === 'liquid' ? null : (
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
