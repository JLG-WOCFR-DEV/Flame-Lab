import type { Dispatch, SetStateAction } from 'react';
import type {
  VolumePanelDiagnosticActions,
  VolumePanelSceneActions,
  VolumePanelSolidsActions,
} from '../components/volume-panel/volumePanelProps';
import {
  downloadApertureCalibrationArtifact,
  downloadBrowserBaselineArtifact,
  downloadRigidMotionCampaignArtifact,
} from '../hooks/useFlameLabTestApi';
import type {
  RuntimeDiagnosticReports,
  VolumeDiagnosticsActions,
} from '../hooks/useVolumeDiagnosticsController';
import type {
  VolumeLogicalHistoryActions,
  VolumeSceneWorkspaceActions,
} from '../hooks/useVolumeSceneWorkspace';
import type { VolumeBrowserBaselineArtifact, VolumeFieldMigrationMode } from '../types';
import type { RigidMotionCampaignRuntimeProfile } from '../volume/rigidMotionValidationCampaign';

export interface VolumePanelActionGroupInput {
  workspaceScene: VolumeSceneWorkspaceActions;
  workspaceDiagnostics: VolumeDiagnosticsActions;
  history: VolumeLogicalHistoryActions;
  reports: RuntimeDiagnosticReports;
  browserBaselineArtifact: VolumeBrowserBaselineArtifact | null;
  rigidMotionCampaignRuntimeProfile: RigidMotionCampaignRuntimeProfile;
  setFieldMigrationMode: Dispatch<SetStateAction<VolumeFieldMigrationMode>>;
  setCaptureToken: Dispatch<SetStateAction<number>>;
}

export interface VolumePanelActionGroups {
  sceneActions: VolumePanelSceneActions;
  diagnosticActions: VolumePanelDiagnosticActions;
  solidsActions: VolumePanelSolidsActions;
}

export function createVolumePanelActionGroups(
  input: VolumePanelActionGroupInput,
): VolumePanelActionGroups {
  const {
    workspaceScene,
    workspaceDiagnostics,
    history,
    reports,
    browserBaselineArtifact,
    rigidMotionCampaignRuntimeProfile,
    setFieldMigrationMode,
    setCaptureToken,
  } = input;

  const sceneActions: VolumePanelSceneActions = {
    onSwitchBackend: (next) => { void workspaceScene.changeBackend(next); },
    onQualityChange: (nextQuality) => { void workspaceScene.changeQuality(nextQuality); },
    onFieldMigrationModeChange: (mode) => {
      history.record('Changer le mode de migration', 'field-migration-mode');
      setFieldMigrationMode(mode);
    },
    onPreset: workspaceScene.applyPreset,
    onReset: () => {
      workspaceDiagnostics.setCollisionValidation(null);
      workspaceDiagnostics.setGeometricApertureReport(null);
      workspaceDiagnostics.setSmallCellStudyReport(null);
      workspaceDiagnostics.setSmallCellGpuRhsReport(null);
      workspaceDiagnostics.setPressureConvergenceReport(null);
      workspaceDiagnostics.setRigidMotionDiagnosticReport(null);
      workspaceDiagnostics.setRigidMotionCampaignArtifact(null);
      workspaceScene.resetRuntime();
    },
    onRestore: () => { void workspaceScene.restoreDefaults(); },
    onCapture: () => setCaptureToken((token) => token + 1),
    onExportScene: (includeFields) => { void workspaceScene.exportSceneBundle(includeFields); },
    onImportScene: (file) => { void workspaceScene.importSceneBundle(file); },
    onSaveSceneLocal: () => { void workspaceScene.saveSceneLocally(); },
    onRestoreSceneLocal: () => { void workspaceScene.restoreSceneLocally(); },
    onClearSceneLocal: workspaceScene.clearLocalScene,
    onPurgeSceneAssets: () => { void workspaceScene.purgeOrphanedSceneAssets(); },
    onUndoScene: () => { void history.navigate('undo'); },
    onRedoScene: () => { void history.navigate('redo'); },
    onHistoryGestureStart: history.beginGesture,
    onHistoryGestureEnd: history.endGesture,
    onNewScene: workspaceScene.createDefaultScene,
    onImportFiles: (files) => { void workspaceScene.requestEmitterImport(files); },
    onAddGroundFlame: () => workspaceScene.issueEmitterCommand(
      { kind: 'add-ground-flame' },
      { label: 'Ajouter une flamme au sol', key: 'emitter:add-ground-flame' },
    ),
    onAddTeapot: () => workspaceScene.issueEmitterCommand(
      { kind: 'add-teapot' },
      { label: 'Ajouter une théière', key: 'emitter:add-teapot' },
    ),
    onAddPrimitive: (shape: 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus') => workspaceScene.issueEmitterCommand(
      { kind: 'add-primitive', shape },
      { label: `Ajouter ${shape}`, key: `emitter:add-primitive:${shape}` },
    ),
    onLoadRegressionFixture: () => { void workspaceScene.requestRegressionFixture(); },
    onSelectEmitter: (emitterId) => workspaceScene.issueEmitterCommand({ kind: 'select', emitterId }),
    onRemoveEmitter: (emitterId) => workspaceScene.issueEmitterCommand(
      { kind: 'remove', emitterId },
      { label: 'Retirer un émetteur', key: `emitter:${emitterId}:remove` },
    ),
    onDuplicateEmitter: (emitterId) => workspaceScene.issueEmitterCommand(
      { kind: 'duplicate', emitterId },
      { label: 'Dupliquer un émetteur', key: `emitter:${emitterId}:duplicate` },
    ),
    onRenameEmitter: (emitterId, name) => workspaceScene.issueEmitterCommand(
      { kind: 'rename', emitterId, name },
      { label: 'Renommer un émetteur', key: `emitter:${emitterId}:rename` },
    ),
    onEmitterSelectionChange: (emitterId, primitiveIds) => workspaceScene.issueEmitterCommand({
      kind: 'set-surfaces',
      emitterId,
      primitiveIds,
    }, {
      label: 'Modifier les surfaces combustibles',
      key: `emitter:${emitterId}:surfaces`,
      coalesceMs: 400,
    }),
    onEmitterSettingsChange: (emitterId, patch) => workspaceScene.issueEmitterCommand({
      kind: 'update-settings',
      emitterId,
      patch,
    }, {
      label: 'Modifier les paramètres d’un émetteur',
      key: `emitter:${emitterId}:settings:${Object.keys(patch).sort().join('+')}`,
      coalesceMs: 500,
    }),
    onEmitterMaterialChange: (emitterId, patch) => workspaceScene.issueEmitterCommand({
      kind: 'update-material',
      emitterId,
      patch,
    }, {
      label: 'Modifier la matière d’un objet',
      key: `emitter:${emitterId}:material:${Object.keys(patch).sort().join('+')}`,
      coalesceMs: 500,
    }),
    onIgniteEmitter: (emitterId) => workspaceScene.issueEmitterCommand(
      { kind: 'ignite', emitterId },
      { label: 'Allumer un émetteur', key: `emitter:${emitterId}:ignite` },
    ),
    onExtinguishEmitter: (emitterId) => workspaceScene.issueEmitterCommand(
      { kind: 'extinguish', emitterId },
      { label: 'Couper la source VFX', key: `emitter:${emitterId}:extinguish` },
    ),
    onIgniteAll: () => workspaceScene.issueEmitterCommand(
      { kind: 'ignite-all' },
      { label: 'Allumer tous les émetteurs', key: 'emitters:ignite-all' },
    ),
    onExtinguishAll: () => workspaceScene.issueEmitterCommand(
      { kind: 'extinguish-all' },
      { label: 'Couper toutes les sources VFX', key: 'emitters:extinguish-all' },
    ),
    onRewindTimeline: () => workspaceScene.issueEmitterCommand(
      { kind: 'rewind-timeline' },
      { label: 'Rembobiner la timeline', key: 'timeline:rewind' },
    ),
    onDomainChange: workspaceScene.applyDomain,
    onFitDomainToEmitter: workspaceScene.fitDomainToEmitter,
  };

  const diagnosticActions: VolumePanelDiagnosticActions = {
    onRunPressureConvergenceDiagnostic: () => {
      void workspaceDiagnostics.runPressureConvergenceDiagnostic().catch(() => undefined);
    },
    onClearPressureConvergenceDiagnostic: () => workspaceDiagnostics.setPressureConvergenceReport(null),
    onBrowserBaselineFixtureChange: workspaceDiagnostics.setBrowserBaselineFixture,
    onRunBrowserBaseline: (preset) => { void workspaceDiagnostics.runBrowserBaselinePreset(preset); },
    onExportBrowserBaseline: () => {
      if (browserBaselineArtifact) {
        downloadBrowserBaselineArtifact(browserBaselineArtifact);
      }
    },
    onClearBrowserBaseline: () => workspaceDiagnostics.setBrowserBaselineArtifact(null),
  };

  const solidsActions: VolumePanelSolidsActions = {
    onRunCollisionValidation: (iterations) => { void workspaceDiagnostics.runCollisionValidation(iterations); },
    onClearCollisionValidation: () => workspaceDiagnostics.setCollisionValidation(null),
    onRunApertureCalibration: () => { void workspaceDiagnostics.runApertureCalibration(); },
    onExportApertureCalibration: () => {
      if (reports.apertureCalibrationArtifact) {
        downloadApertureCalibrationArtifact(reports.apertureCalibrationArtifact);
      }
    },
    onClearApertureCalibration: () => workspaceDiagnostics.setApertureCalibrationArtifact(null),
    onRunGeometricApertureReference: () => {
      void workspaceDiagnostics.runGeometricApertureReference().catch(() => undefined);
    },
    onClearGeometricApertureReference: () => workspaceDiagnostics.setGeometricApertureReport(null),
    onRunSmallCellStudy: () => {
      void workspaceDiagnostics.runSmallCellConservationStudy().catch(() => undefined);
    },
    onClearSmallCellStudy: () => workspaceDiagnostics.setSmallCellStudyReport(null),
    onRunSmallCellGpuRhsDiagnostic: () => {
      void workspaceDiagnostics.runSmallCellGpuRhsDiagnostic().catch(() => undefined);
    },
    onClearSmallCellGpuRhsDiagnostic: () => workspaceDiagnostics.setSmallCellGpuRhsReport(null),
    onRunOwnershipCsrDiagnostic: () => {
      void workspaceDiagnostics.runSmallCellOwnershipCsrDiagnostic().catch(() => undefined);
    },
    onClearOwnershipCsrDiagnostic: () => workspaceDiagnostics.setOwnershipCsrReport(null),
    onRunRigidMotionBoundaryDiagnostic: () => {
      void workspaceDiagnostics.runRigidMotionBoundaryDiagnostic().catch(() => undefined);
    },
    onClearRigidMotionBoundaryDiagnostic: () => workspaceDiagnostics.setRigidMotionDiagnosticReport(null),
    onRigidMotionCampaignPresetChange: workspaceDiagnostics.setRigidMotionCampaignPreset,
    onRigidMotionCampaignRuntimeProfileChange: workspaceDiagnostics.setRigidMotionCampaignRuntimeProfile,
    onRunRigidMotionCampaign: () => {
      void workspaceDiagnostics.runRigidMotionCampaign({
        runtimeProfile: rigidMotionCampaignRuntimeProfile,
      }).catch(() => undefined);
    },
    onExportRigidMotionCampaign: () => {
      if (reports.rigidMotionCampaignArtifact) {
        downloadRigidMotionCampaignArtifact(reports.rigidMotionCampaignArtifact);
      }
    },
    onClearRigidMotionCampaign: () => workspaceDiagnostics.setRigidMotionCampaignArtifact(null),
  };

  return { sceneActions, diagnosticActions, solidsActions };
}
