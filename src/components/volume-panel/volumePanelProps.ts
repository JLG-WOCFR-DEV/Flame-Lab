/**
 * Volume3D panel props, split by domain so categories do not import the
 * panel shell (breaks the type-only cycle with VolumeSolidsCategory).
 */
import type { VolumeBrowserBaselinePreset } from '../../diagnostics/browserBaseline';
import type { SceneHistoryState } from '../../scene/sceneHistory';
import type {
  SceneAssetGarbageCollectionReport,
  VolumeApertureCalibrationReport,
  VolumeBrowserBaselineFixture,
  VolumeBrowserBaselineReport,
  VolumeCollisionValidationReport,
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
  VolumeFieldMigrationMode,
  VolumeQuality,
} from '../../types';
import type { RuntimeMetricsStore } from '../../metrics/runtimeMetricsStore';
import type { GeometricApertureReferenceReport } from '../../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../../volume/smallCellGpuRhsDiagnostics';
import type { SmallCellOwnershipCsrDiagnosticReport } from '../../volume/smallCellOwnershipRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../../volume/rigidMotionBoundaryDiagnostics';
import type {
  RigidMotionCampaignReport,
  RigidMotionCampaignRuntimeProfile,
} from '../../volume/rigidMotionValidationCampaign';
import type { RigidMotionTrajectoryPreset } from '../../volume/rigidMotionTrajectory';
import type { VolumeDomainFields } from '../../volume/domain';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import type { ViewportAppearance } from '../../viewport/viewportAppearance';
import type { SurfaceMaterialAuthorState } from '../../interactions/materialPresets';
import type { LookImageComparisonController } from '../../hooks/useLookImageComparison';
import type { VolumeRealismResolution } from '../../interactions/realism';

export interface VolumePanelSceneActions {
  onQualityChange: (quality: VolumeQuality) => void;
  onFieldMigrationModeChange: (mode: VolumeFieldMigrationMode) => void;
  onPreset: (preset: VolumeControls) => void;
  onSwitchBackend?: (backend: 'planar2d' | 'volume3d') => void;
  onReset: () => void;
  onRestore: () => void;
  onCapture: () => void;
  onExportScene: (includeFields: boolean) => void;
  onImportScene: (file: File) => void;
  onSaveSceneLocal: () => void;
  onRestoreSceneLocal: () => void;
  onClearSceneLocal: () => void;
  onPurgeSceneAssets: () => void;
  onUndoScene: () => void;
  onRedoScene: () => void;
  onHistoryGestureStart?: () => void;
  onHistoryGestureEnd?: () => void;
  onNewScene: () => void;
  onImportFiles: (files: File[]) => void;
  onAddTeapot: () => void;
  onAddGroundFlame?: () => void;
  onAddPrimitive?: (shape: 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus') => void;
  onLoadRegressionFixture: () => void;
  onSelectEmitter: (emitterId: string) => void;
  onRemoveEmitter: (emitterId: string) => void;
  onDuplicateEmitter: (emitterId: string) => void;
  onRenameEmitter: (emitterId: string, name: string) => void;
  onEmitterSelectionChange: (emitterId: string, primitiveIds: string[]) => void;
  onEmitterSettingsChange: (emitterId: string, patch: Partial<VolumeEmitterSettings>) => void;
  onEmitterMaterialChange: (emitterId: string, patch: Partial<SurfaceMaterialAuthorState>) => void;
  onIgniteEmitter: (emitterId: string) => void;
  onExtinguishEmitter: (emitterId: string) => void;
  onIgniteAll: () => void;
  onExtinguishAll: () => void;
  onRewindTimeline: () => void;
  onDomainChange: (domain: VolumeDomainFields, reset?: boolean) => void;
  onFitDomainToEmitter: () => void;
}

export interface VolumePanelDiagnosticActions {
  onRunPressureConvergenceDiagnostic: () => void;
  onClearPressureConvergenceDiagnostic: () => void;
  onBrowserBaselineFixtureChange: (fixture: VolumeBrowserBaselineFixture) => void;
  onRunBrowserBaseline: (preset: VolumeBrowserBaselinePreset) => void;
  onExportBrowserBaseline: () => void;
  onClearBrowserBaseline: () => void;
}

export interface VolumePanelSolidsActions {
  onRunCollisionValidation: (iterations: number) => void;
  onClearCollisionValidation: () => void;
  onRunApertureCalibration: () => void;
  onExportApertureCalibration: () => void;
  onClearApertureCalibration: () => void;
  onRunGeometricApertureReference: () => void;
  onClearGeometricApertureReference: () => void;
  onRunSmallCellStudy: () => void;
  onClearSmallCellStudy: () => void;
  onRunSmallCellGpuRhsDiagnostic: () => void;
  onClearSmallCellGpuRhsDiagnostic: () => void;
  onRunOwnershipCsrDiagnostic: () => void;
  onClearOwnershipCsrDiagnostic: () => void;
  onRunRigidMotionBoundaryDiagnostic: () => void;
  onClearRigidMotionBoundaryDiagnostic: () => void;
  onRigidMotionCampaignPresetChange: (preset: RigidMotionTrajectoryPreset) => void;
  onRigidMotionCampaignRuntimeProfileChange: (profile: RigidMotionCampaignRuntimeProfile) => void;
  onRunRigidMotionCampaign: () => void;
  onExportRigidMotionCampaign: () => void;
  onClearRigidMotionCampaign: () => void;
}

export interface VolumePanelState {
  expertMode?: boolean;
  realism?: VolumeRealismResolution;
  controls: VolumeControls;
  quality: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  emitterScene: VolumeEmitterSceneInfo;
  fieldMigrationMode: VolumeFieldMigrationMode;
  sceneBusy: boolean;
  sceneStatus: string;
  historyState: SceneHistoryState;
  assetGarbageCollection: SceneAssetGarbageCollectionReport | null;
  collisionValidation: VolumeCollisionValidationReport | null;
  collisionValidationBusy: boolean;
  apertureCalibrationReport: VolumeApertureCalibrationReport | null;
  apertureCalibrationBusy: boolean;
  geometricApertureReport: GeometricApertureReferenceReport | null;
  geometricApertureBusy: boolean;
  smallCellStudyReport: VolumeSmallCellStudyReport | null;
  smallCellStudyBusy: boolean;
  smallCellGpuRhsReport: VolumeSmallCellGpuRhsDiagnosticReport | null;
  smallCellGpuRhsBusy: boolean;
  ownershipCsrReport: SmallCellOwnershipCsrDiagnosticReport | null;
  ownershipCsrBusy: boolean;
  pressureConvergenceReport: VolumePressureConvergenceDiagnosticReport | null;
  pressureConvergenceBusy: boolean;
  rigidMotionDiagnosticReport: VolumeRigidMotionBoundaryDiagnosticReport | null;
  rigidMotionDiagnosticBusy: boolean;
  rigidMotionCampaignReport: RigidMotionCampaignReport | null;
  rigidMotionCampaignBusy: boolean;
  rigidMotionCampaignPreset: RigidMotionTrajectoryPreset;
  rigidMotionCampaignRuntimeProfile: RigidMotionCampaignRuntimeProfile;
  browserBaselineFixture: VolumeBrowserBaselineFixture;
  browserBaselineReport: VolumeBrowserBaselineReport | null;
  browserBaselineBusy: boolean;
  viewportAppearance: ViewportAppearance;
  onViewportAppearanceChange: (appearance: ViewportAppearance) => void;
  audienceMode?: WorkbenchAudienceMode;
  onChange: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void;
  lookImageComparison?: LookImageComparisonController;
}

export interface VolumeControlPanelProps extends VolumePanelState {
  sceneActions: VolumePanelSceneActions;
  diagnosticActions: VolumePanelDiagnosticActions;
  solidsActions: VolumePanelSolidsActions;
}

export type VolumeControlPanelFlatProps =
  & VolumePanelState
  & VolumePanelSceneActions
  & VolumePanelDiagnosticActions
  & VolumePanelSolidsActions;

export function flattenVolumePanelProps(
  props: VolumeControlPanelProps,
): VolumeControlPanelFlatProps {
  const { sceneActions, diagnosticActions, solidsActions, ...state } = props;
  return {
    ...state,
    ...sceneActions,
    ...diagnosticActions,
    ...solidsActions,
  };
}
