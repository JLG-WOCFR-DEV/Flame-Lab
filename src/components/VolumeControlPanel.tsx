import {
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { usePanelShellWheelScroll } from '../hooks/usePanelShellWheelScroll';
// DialKit vendor + host CSS load once from main.tsx — do not re-import here.
import { FLAME_LAB_VERSION } from '../version';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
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
import {
  flattenVolumePanelProps,
  type VolumeControlPanelFlatProps,
  type VolumeControlPanelProps,
} from './volume-panel/volumePanelProps';

export type { VolumeControlPanelProps } from './volume-panel/volumePanelProps';

const VOLUME_PRESET_ICONS: Record<string, PanelIconName> = {
  Théière: 'scene',
  Torche: 'spark',
  Fumée: 'wind',
};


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
  VolumeControlPanelFlatProps,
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

export function VolumeControlPanel(rawProps: VolumeControlPanelProps) {
  const props = flattenVolumePanelProps(rawProps);
  const audienceMode = props.audienceMode ?? 'creation';
  const [panelCategory, setPanelCategory] = useState<PanelCategoryId>('principal');
  const [seenSelectionId, setSeenSelectionId] = useState(props.emitterScene.selectedEmitterId);
  const panelCategories = useMemo(
    () => (audienceMode === 'creation'
      ? VOLUME_PANEL_CATEGORIES.filter((category) => category.id !== 'lab')
      : VOLUME_PANEL_CATEGORIES),
    [audienceMode],
  );

  const selectedEmitterId = props.emitterScene.selectedEmitterId;
  const selectionJustChanged = selectedEmitterId !== seenSelectionId;
  if (selectionJustChanged) {
    setSeenSelectionId(selectedEmitterId);
    if (audienceMode === 'creation' && selectedEmitterId) {
      setPanelCategory('emitters');
    }
  }
  const visibleCategory = audienceMode === 'creation' && panelCategory === 'lab'
    ? 'principal'
    : audienceMode === 'creation' && selectionJustChanged && selectedEmitterId
      ? 'emitters'
      : panelCategory;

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
        panelCategory={visibleCategory}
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
        controls={props.controls}
        onChange={props.onChange}
        onSelectEmittersCategory={() => setPanelCategory('emitters')}
        onEmitterSettingsChange={props.onEmitterSettingsChange}
        onIgniteEmitter={props.onIgniteEmitter}
        onExtinguishEmitter={props.onExtinguishEmitter}
      />
      <div className="panel-shell__scroll">
        <PanelCategoryBody active={visibleCategory}>
          {visibleCategory === 'principal' && (
            <VolumePrincipalCategory {...props} audienceMode={audienceMode} />
          )}
          {visibleCategory === 'solids' && <VolumeSolidsCategory {...props} audienceMode={audienceMode} />}
          {visibleCategory === 'emitters' && <VolumeEmittersCategory {...props} />}
          {visibleCategory === 'look' && <VolumeLookCategory {...props} audienceMode={audienceMode} />}
          {visibleCategory === 'lab' && audienceMode === 'lab' && (
            <VolumeLabCategory
              {...props}
              cellAnisotropy={cellAnisotropy}
              operationBusy={props.sceneBusy || props.collisionValidationBusy || props.apertureCalibrationBusy || props.geometricApertureBusy || props.smallCellStudyBusy || props.smallCellGpuRhsBusy || props.ownershipCsrBusy || props.pressureConvergenceBusy || props.rigidMotionCampaignBusy || props.rigidMotionDiagnosticBusy || props.browserBaselineBusy}
            />
          )}
        </PanelCategoryBody>
        {visibleCategory === 'simulation' && (
          <VolumeSimulationCategory {...props} audienceMode={audienceMode} />
        )}
      </div>
    </div>
  );
}
