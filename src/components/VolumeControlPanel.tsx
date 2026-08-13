import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { usePanelShellWheelScroll } from '../hooks/usePanelShellWheelScroll';
import 'dialkit/styles.css';
import type { VolumeBrowserBaselinePreset } from '../diagnostics/browserBaseline';
import type { SceneHistoryState } from '../scene/sceneHistory';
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
} from '../types';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import { FLAME_LAB_VERSION } from '../version';
import type { GeometricApertureReferenceReport } from '../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../volume/smallCellGpuRhsDiagnostics';
import type { SmallCellOwnershipCsrDiagnosticReport } from '../volume/smallCellOwnershipRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import type {
  RigidMotionCampaignReport,
  RigidMotionCampaignRuntimeProfile,
} from '../volume/rigidMotionValidationCampaign';
import type { RigidMotionTrajectoryPreset } from '../volume/rigidMotionTrajectory';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import type { VolumeDomainFields } from '../volume/domain';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import { IconButton, type PanelIconName } from './ControlPrimitives';
import { PanelCategoryBody, PanelCategoryNav } from './PanelChrome';
import { VOLUME_PANEL_CATEGORIES, type PanelCategoryId } from './panelCategories';
import { VOLUME_PRESETS } from './volumeControlConfig';
import { VolumeEmittersCategory } from './volume-panel/VolumeEmittersCategory';
import { VolumeLabCategory } from './volume-panel/VolumeLabCategory';
import { VolumeLookCategory } from './volume-panel/VolumeLookCategory';
import { VolumePrincipalCategory } from './volume-panel/VolumePrincipalCategory';
import { VolumeSelectionInspector } from './volume-panel/VolumeSelectionInspector';
import { VolumeSimulationCategory } from './volume-panel/VolumeSimulationCategory';
import { VolumeSolidsCategory } from './volume-panel/VolumeSolidsCategory';
import type { ViewportAppearance } from '../viewport/viewportAppearance';

const VOLUME_PRESET_ICONS: Record<string, PanelIconName> = {
  Théière: 'scene',
  Torche: 'spark',
  Fumée: 'wind',
};

export interface VolumeControlPanelProps {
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
  /** Création hides research diagnostics; Labo shows the full lab surface. */
  audienceMode?: WorkbenchAudienceMode;
  onChange: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void;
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
  onIgniteEmitter: (emitterId: string) => void;
  onExtinguishEmitter: (emitterId: string) => void;
  onIgniteAll: () => void;
  onExtinguishAll: () => void;
  onRewindTimeline: () => void;
  onDomainChange: (domain: VolumeDomainFields, reset?: boolean) => void;
  onFitDomainToEmitter: () => void;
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
  onRunPressureConvergenceDiagnostic: () => void;
  onClearPressureConvergenceDiagnostic: () => void;
  onRunRigidMotionBoundaryDiagnostic: () => void;
  onClearRigidMotionBoundaryDiagnostic: () => void;
  onRigidMotionCampaignPresetChange: (preset: RigidMotionTrajectoryPreset) => void;
  onRigidMotionCampaignRuntimeProfileChange: (profile: RigidMotionCampaignRuntimeProfile) => void;
  onRunRigidMotionCampaign: () => void;
  onExportRigidMotionCampaign: () => void;
  onClearRigidMotionCampaign: () => void;
  onBrowserBaselineFixtureChange: (fixture: VolumeBrowserBaselineFixture) => void;
  onRunBrowserBaseline: (preset: VolumeBrowserBaselinePreset) => void;
  onExportBrowserBaseline: () => void;
  onClearBrowserBaseline: () => void;
}

function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === 'range';
}

function VolumePanelChrome({
  controls,
  emitterScene,
  audienceMode,
  panelCategories,
  panelCategory,
  setPanelCategory,
  onPreset,
  onIgniteAll,
}: Pick<
  VolumeControlPanelProps,
  | 'controls'
  | 'emitterScene'
  | 'onPreset'
  | 'onIgniteAll'
> & {
  audienceMode: WorkbenchAudienceMode;
  panelCategories: typeof VOLUME_PANEL_CATEGORIES;
  panelCategory: PanelCategoryId;
  setPanelCategory: Dispatch<SetStateAction<PanelCategoryId>>;
}) {
  return (
    <div className="panel-shell__chrome panel-shell__chrome--compact">
      <div className="panel-intro panel-intro--compact">
        <p
          className="panel-kicker"
          data-tip={`${FLAME_LAB_VERSION} · ${audienceMode === 'creation' ? 'Création' : 'Labo'}`}
        >
          3D · {audienceMode === 'creation' ? 'Créa.' : 'Labo'}
        </p>
        <div
          className="emission-state emission-state--inline"
          role="status"
          aria-label={
            controls.emissionEnabled
              ? (emitterScene.activeEmitterCount > 0
                ? `Flamme active · ${emitterScene.activeEmitterCount} sur ${emitterScene.emitters.length}`
                : `Injection prête · ${emitterScene.emitters.length} émetteur(s)`)
              : 'Injection coupée'
          }
          data-active={controls.emissionEnabled && emitterScene.activeEmitterCount > 0}
          data-tip={`${emitterScene.activeEmitterCount}/${emitterScene.emitters.length} allumé(s) · injection barre app`}
        >
          <span className="emission-state__dot" aria-hidden="true" />
          <strong aria-hidden="true">
            {controls.emissionEnabled
              ? (emitterScene.activeEmitterCount > 0 ? 'Flamme' : 'Prêt')
              : 'Coupe'}
          </strong>
        </div>
      </div>

      {/* Scene look presets only — Pause / vitesse / inject live in the app bar. */}
      <div className="action-row panel-sticky-actions panel-sticky-actions--compact" role="group" aria-label="Presets scène">
        <IconButton
          icon="spark"
          label="Allumer"
          iconOnly
          title="Allumer tous les émetteurs"
          onClick={onIgniteAll}
        />
        {Object.entries(VOLUME_PRESETS).map(([name, preset]) => (
          <IconButton
            key={name}
            icon={VOLUME_PRESET_ICONS[name] ?? 'spark'}
            label={name}
            iconOnly
            title={`Preset ${name}`}
            onClick={() => onPreset(preset)}
          />
        ))}
      </div>

      <PanelCategoryNav categories={panelCategories} active={panelCategory} onChange={setPanelCategory} />
    </div>
  );
}

export function VolumeControlPanel(props: VolumeControlPanelProps) {
  const audienceMode = props.audienceMode ?? 'creation';
  const [panelCategory, setPanelCategory] = useState<PanelCategoryId>('principal');
  const panelCategories = useMemo(
    () => (audienceMode === 'creation'
      ? VOLUME_PANEL_CATEGORIES.filter((category) => category.id !== 'lab')
      : VOLUME_PANEL_CATEGORIES),
    [audienceMode],
  );

  useEffect(() => {
    if (audienceMode === 'creation' && panelCategory === 'lab') {
      setPanelCategory('principal');
    }
  }, [audienceMode, panelCategory]);

  const profile = VOLUME_QUALITY_PROFILES[props.quality];
  const requestedCellWorldSize = [
    props.controls.domainWidth / profile.grid[0],
    props.controls.domainHeight / profile.grid[1],
    props.controls.domainDepth / profile.grid[2],
  ];
  const cellAnisotropy = Math.max(...requestedCellWorldSize)
    / Math.max(Math.min(...requestedCellWorldSize), 1e-6);
  const finishHistoryGesture = (target: EventTarget | null) => {
    if (isRangeInput(target)) props.onHistoryGestureEnd?.();
  };
  const panelShellRef = useRef<HTMLDivElement | null>(null);
  usePanelShellWheelScroll(panelShellRef);

  return (
    <div
      ref={panelShellRef}
      className="panel-shell"
      data-audience={audienceMode}
      aria-busy={props.sceneBusy}
      onPointerDownCapture={(event) => {
        if (isRangeInput(event.target)) props.onHistoryGestureStart?.();
      }}
      onPointerUpCapture={(event) => finishHistoryGesture(event.target)}
      onPointerCancelCapture={(event) => finishHistoryGesture(event.target)}
      onBlurCapture={(event) => finishHistoryGesture(event.target)}
      onKeyDownCapture={(event) => {
        if (isRangeInput(event.target)) props.onHistoryGestureStart?.();
      }}
      onKeyUpCapture={(event) => finishHistoryGesture(event.target)}
    >
      <VolumePanelChrome
        {...props}
        audienceMode={audienceMode}
        panelCategories={panelCategories}
        panelCategory={panelCategory}
        setPanelCategory={setPanelCategory}
      />
      <VolumeSelectionInspector
        emitter={
          props.emitterScene.emitters.find(
            (item) => item.id === props.emitterScene.selectedEmitterId,
          )
          ?? props.emitterScene.emitters[0]
          ?? null
        }
        quality={props.quality}
        onSelectEmittersCategory={() => setPanelCategory('emitters')}
        onEmitterSettingsChange={props.onEmitterSettingsChange}
        onIgniteEmitter={props.onIgniteEmitter}
        onExtinguishEmitter={props.onExtinguishEmitter}
      />
      <div className="panel-shell__scroll">
        <PanelCategoryBody active={panelCategory}>
          {panelCategory === 'principal' && (
            <VolumePrincipalCategory {...props} audienceMode={audienceMode} />
          )}
          {panelCategory === 'solids' && <VolumeSolidsCategory {...props} audienceMode={audienceMode} />}
          {panelCategory === 'emitters' && <VolumeEmittersCategory {...props} />}
          {panelCategory === 'look' && <VolumeLookCategory {...props} audienceMode={audienceMode} />}
          {panelCategory === 'lab' && audienceMode === 'lab' && (
            <VolumeLabCategory
              {...props}
              cellAnisotropy={cellAnisotropy}
              operationBusy={props.sceneBusy || props.collisionValidationBusy || props.apertureCalibrationBusy || props.geometricApertureBusy || props.smallCellStudyBusy || props.smallCellGpuRhsBusy || props.ownershipCsrBusy || props.pressureConvergenceBusy || props.rigidMotionCampaignBusy || props.rigidMotionDiagnosticBusy || props.browserBaselineBusy}
            />
          )}
        </PanelCategoryBody>
        {panelCategory === 'simulation' && (
          <VolumeSimulationCategory {...props} audienceMode={audienceMode} />
        )}
      </div>
    </div>
  );
}
