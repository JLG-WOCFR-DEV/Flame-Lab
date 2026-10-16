import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePanelShellWheelScroll } from '../hooks/usePanelShellWheelScroll';
// DialKit vendor + host CSS load once from main.tsx — do not re-import here.
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { IconButton, type PanelIconName } from './ControlPrimitives';
import { PanelCategoryBody, PanelCategoryNav } from './PanelChrome';
import { VOLUME_PANEL_CATEGORIES, type PanelCategoryId } from './panelCategories';
import { VOLUME_PRESETS } from './volumeControlConfig';
import { VolumeEmittersCategory } from './volume-panel/VolumeEmittersCategory';
import { VolumeLookCategory } from './volume-panel/VolumeLookCategory';
import { VolumePrincipalCategory } from './volume-panel/VolumePrincipalCategory';
import { VolumeDomainInspector } from './volume-panel/VolumeDomainInspector';
import { VolumeSelectionInspector } from './volume-panel/VolumeSelectionInspector';
import { VolumeRealismNotice } from './volume-panel/VolumeRealismNotice';
import { VolumeSimplePanel } from './volume-panel/VolumeSimplePanel';
import { VolumeSolidsInspector } from './volume-panel/VolumeSolidsInspector';
import { VolumeSimulationCategory } from './volume-panel/VolumeSimulationCategory';
import { VolumeSolidsCategory } from './volume-panel/VolumeSolidsCategory';
import { VolumeViewCategory } from './volume-panel/VolumeViewCategory';
import { VOLUME_QUALITY_OPTIONS } from './volumeQualityOptions';
import {
  flattenVolumePanelProps,
  type VolumeControlPanelFlatProps,
  type VolumeControlPanelProps,
} from './volume-panel/volumePanelProps';

const loadVolumeLabCategory = () => import('./volume-panel/VolumeLabCategory');
const VolumeLabCategory = lazy(async () => {
  const module = await loadVolumeLabCategory();
  return { default: module.VolumeLabCategory };
});

export type { VolumeControlPanelProps } from './volume-panel/volumePanelProps';

const VOLUME_PRESET_ICONS: Record<string, PanelIconName> = {
  Théière: 'cube',
  Torche: 'spark',
  Fumée: 'wind',
};


function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === 'range';
}

function VolumePanelChrome({
  panelCategories,
  panelCategory,
  onPreset,
  controls,
  quality,
  sceneBusy,
  realism,
  onQualityChange,
  audienceMode = 'creation',
}: Pick<
  VolumeControlPanelFlatProps,
  'controls' | 'quality' | 'sceneBusy' | 'realism' | 'onPreset' | 'onQualityChange' | 'audienceMode'
> & {
  panelCategories: typeof VOLUME_PANEL_CATEGORIES;
  panelCategory: PanelCategoryId;
}) {
  const activeCategory = panelCategories.find((category) => category.id === panelCategory)
    ?? panelCategories[0];
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const option = VOLUME_QUALITY_OPTIONS.find((item) => item.id === quality);
  const creation = audienceMode === 'creation';
  return (
    <div className="panel-shell__chrome panel-shell__chrome--compact">
      <div className="panel-intro panel-intro--compact">
        <h2 className="panel-shell__title">{activeCategory?.label ?? 'Panneau'}</h2>
      </div>
      <VolumeRealismNotice realism={realism} />
      <section
        className="panel-quality-switcher"
        aria-label={creation ? 'Qualité 3D active' : 'Qualité du volume 3D'}
      >
        <div className="panel-quality-switcher__summary">
          <strong>Qualité 3D</strong>
          {creation ? (
            <p className="panel-quality-switcher__bar-hint">
              {option?.label ?? profile.label}
              <span>réglage dans la barre</span>
            </p>
          ) : (
            <label className="panel-quality-switcher__select">
              <span className="visually-hidden">Choisir la qualité 3D</span>
              <select
                value={quality}
                disabled={sceneBusy}
                aria-label="Choisir la qualité 3D"
                onChange={(event) => {
                  const next = VOLUME_QUALITY_OPTIONS.find(
                    (option) => option.id === event.currentTarget.value,
                  );
                  if (next) onQualityChange(next.id);
                }}
              >
                {VOLUME_QUALITY_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!creation && (
          <span className="panel-quality-switcher__metrics">
            {controls.raySteps} pas · rendu {Math.round(controls.renderScale * 100)} %
            {' · '}grille {profile.grid.join('×')}
          </span>
        )}
      </section>
      {panelCategory === 'principal' && (
        <div className="panel-sticky-actions panel-sticky-actions--compact" role="group" aria-label="Presets scène">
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
      )}
    </div>
  );
}

export function VolumeControlPanel(rawProps: VolumeControlPanelProps) {
  return rawProps.expertMode
    ? <VolumeExpertControlPanel {...rawProps} audienceMode="lab" />
    : <VolumeSimplePanel {...flattenVolumePanelProps(rawProps)} />;
}

/** The full inspector remains available, including all existing diagnostics. */
function VolumeExpertControlPanel(rawProps: VolumeControlPanelProps) {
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

  useEffect(() => {
    if (audienceMode === 'lab') void loadVolumeLabCategory();
  }, [audienceMode]);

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
      <PanelCategoryNav
        categories={panelCategories}
        active={visibleCategory}
        onChange={setPanelCategory}
      />
      <div className="panel-shell__main">
      <VolumePanelChrome
        onPreset={props.onPreset}
        controls={props.controls}
        quality={props.quality}
        sceneBusy={props.sceneBusy}
        realism={props.realism}
        onQualityChange={props.onQualityChange}
        audienceMode={audienceMode}
        panelCategories={panelCategories}
        panelCategory={visibleCategory}
      />
      <div className="panel-shell__scroll">
        <PanelCategoryBody active={visibleCategory}>
          {visibleCategory === 'principal' && (
            <VolumePrincipalCategory {...props} audienceMode={audienceMode} />
          )}
          {visibleCategory === 'view' && (
            <VolumeViewCategory
              controls={props.controls}
              onChange={props.onChange}
              viewportAppearance={props.viewportAppearance}
              onViewportAppearanceChange={props.onViewportAppearanceChange}
            />
          )}
          {visibleCategory === 'solids' && <VolumeSolidsCategory {...props} audienceMode={audienceMode} />}
          {visibleCategory === 'emitters' && (
            <>
              <VolumeSelectionInspector
                disabled={props.sceneBusy}
                emitter={
                  props.emitterScene.emitters.find(
                    (item) => item.id === props.emitterScene.selectedEmitterId,
                  )
                  ?? props.emitterScene.emitters[0]
                  ?? null
                }
                quality={props.quality}
                audienceMode={audienceMode}
                onEmitterSettingsChange={props.onEmitterSettingsChange}
                onEmitterMaterialChange={props.onEmitterMaterialChange}
                onIgniteEmitter={props.onIgniteEmitter}
                onExtinguishEmitter={props.onExtinguishEmitter}
              />
              <VolumeDomainInspector
                variant="compact"
                controls={props.controls}
                quality={props.quality}
                emitterScene={props.emitterScene}
                onChange={props.onChange}
                onDomainChange={props.onDomainChange}
                onFitDomainToEmitter={props.onFitDomainToEmitter}
              />
              <VolumeSolidsInspector
                controls={props.controls}
                onChange={props.onChange}
              />
              <VolumeEmittersCategory {...props} />
            </>
          )}
          {visibleCategory === 'look' && <VolumeLookCategory {...props} audienceMode={audienceMode} />}
          {visibleCategory === 'lab' && audienceMode === 'lab' && (
            <Suspense fallback={(
              <p className="panel-lazy-status" role="status" aria-live="polite">
                Chargement des outils Labo…
              </p>
            )}>
              <VolumeLabCategory
                {...props}
                cellAnisotropy={cellAnisotropy}
                operationBusy={props.sceneBusy || props.collisionValidationBusy || props.apertureCalibrationBusy || props.geometricApertureBusy || props.smallCellStudyBusy || props.smallCellGpuRhsBusy || props.ownershipCsrBusy || props.pressureConvergenceBusy || props.rigidMotionCampaignBusy || props.rigidMotionDiagnosticBusy || props.browserBaselineBusy}
              />
            </Suspense>
          )}
        </PanelCategoryBody>
        {visibleCategory === 'simulation' && (
          <VolumeSimulationCategory {...props} audienceMode={audienceMode} disabled={props.sceneBusy || props.collisionValidationBusy || props.apertureCalibrationBusy || props.geometricApertureBusy || props.smallCellStudyBusy || props.smallCellGpuRhsBusy || props.ownershipCsrBusy || props.pressureConvergenceBusy || props.rigidMotionCampaignBusy || props.rigidMotionDiagnosticBusy || props.browserBaselineBusy} />
        )}
      </div>
      </div>
    </div>
  );
}
