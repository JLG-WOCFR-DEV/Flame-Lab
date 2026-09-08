import type {
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeQuality,
} from '../../types';
import {
  VOLUME_DOMAIN_LIMITS,
  VOLUME_DOMAIN_PRESETS,
  type VolumeDomainFields,
} from '../../volume/domain';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { ControlSection, ResetButton, Slider } from '../ControlPrimitives';
import { VOLUME_CONTROL_GROUPS } from '../volumeControlConfig';
import {
  applyVolumeControlGroup,
  type VolumeControlChange,
} from '../volumePanelShared';

export interface VolumeDomainInspectorProps {
  variant: 'compact' | 'full';
  controls: VolumeControls;
  quality: VolumeQuality;
  emitterScene: VolumeEmitterSceneInfo;
  onChange: VolumeControlChange;
  onDomainChange: (domain: VolumeDomainFields, reset?: boolean) => void;
  onFitDomainToEmitter: () => void;
}

function domainMetrics(controls: VolumeControls, quality: VolumeQuality) {
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const requestedCellWorldSize = [
    controls.domainWidth / profile.grid[0],
    controls.domainHeight / profile.grid[1],
    controls.domainDepth / profile.grid[2],
  ] as const;
  const smallestCell = Math.min(...requestedCellWorldSize);
  const largestCell = Math.max(...requestedCellWorldSize);
  const cellAnisotropy = largestCell / Math.max(smallestCell, 1e-6);
  return { requestedCellWorldSize, cellAnisotropy };
}

function fitBoundsAvailable(emitterScene: VolumeEmitterSceneInfo): boolean {
  const selectedEmitter = emitterScene.emitters.find((item) => item.id === emitterScene.selectedEmitterId)
    ?? emitterScene.emitters[0]
    ?? null;
  return selectedEmitter?.worldBoundsSize.some((value) => value > 0)
    ?? emitterScene.combinedBoundsSize.some((value) => value > 0);
}

function DomainPresets({
  onDomainChange,
}: Pick<VolumeDomainInspectorProps, 'onDomainChange'>) {
  return (
    <div className="preset-row preset-row--domain" aria-label="Préréglages du domaine volumétrique">
      {Object.entries(VOLUME_DOMAIN_PRESETS).map(([key, preset]) => (
        <button
          key={key}
          type="button"
          data-tip={preset.description}
          onClick={() => onDomainChange(preset.values, true)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  );
}

function DomainSizeSliders({
  controls,
  onChange,
}: Pick<VolumeDomainInspectorProps, 'controls' | 'onChange'>) {
  return (
    <>
      <Slider
        label="Largeur monde X"
        value={controls.domainWidth}
        min={VOLUME_DOMAIN_LIMITS.width.min}
        max={VOLUME_DOMAIN_LIMITS.width.max}
        step={0.5}
        unit=" u"
        onChange={(value) => onChange('domainWidth', value)}
      />
      <Slider
        label="Hauteur monde Y"
        value={controls.domainHeight}
        min={VOLUME_DOMAIN_LIMITS.height.min}
        max={VOLUME_DOMAIN_LIMITS.height.max}
        step={0.5}
        unit=" u"
        onChange={(value) => onChange('domainHeight', value)}
      />
      <Slider
        label="Profondeur monde Z"
        value={controls.domainDepth}
        min={VOLUME_DOMAIN_LIMITS.depth.min}
        max={VOLUME_DOMAIN_LIMITS.depth.max}
        step={0.5}
        unit=" u"
        onChange={(value) => onChange('domainDepth', value)}
      />
    </>
  );
}

function DomainCellSummary({
  requestedCellWorldSize,
  cellAnisotropy,
}: {
  requestedCellWorldSize: readonly [number, number, number];
  cellAnisotropy: number;
}) {
  return (
    <div
      className="domain-resolution-summary"
      data-state={cellAnisotropy <= 1.5 ? 'balanced' : 'anisotropic'}
      data-tip="Drag souris : plancher verrouillé (Y). Mode solide rigide sélectionné = 3D libre."
    >
      <span>Cellule monde</span>
      <strong>{requestedCellWorldSize.map((value) => value.toFixed(3)).join(' × ')} u</strong>
      <small>Anisotropie {cellAnisotropy.toFixed(2)}× · projection pondérée par axe.</small>
    </div>
  );
}

/** Domain extents. Compact lives on Sélection; full stays in Qualité Labo. */
export function VolumeDomainInspector({
  variant,
  controls,
  quality,
  emitterScene,
  onChange,
  onDomainChange,
  onFitDomainToEmitter,
}: VolumeDomainInspectorProps) {
  const { requestedCellWorldSize, cellAnisotropy } = domainMetrics(controls, quality);
  const canFit = fitBoundsAvailable(emitterScene);
  const fitButton = (
    <button
      className="secondary-button domain-fit-button"
      type="button"
      disabled={!canFit}
      onClick={onFitDomainToEmitter}
    >
      Ajuster à l’émetteur sélectionné
    </button>
  );

  if (variant === 'compact') {
    return (
      <section className="selection-inspector" aria-label="Inspecteur domaine">
        <header className="selection-inspector__header">
          <div>
            <strong>Domaine de simulation</strong>
            <small>
              {controls.domainWidth.toFixed(1)} × {controls.domainHeight.toFixed(1)} × {controls.domainDepth.toFixed(1)} u
            </small>
          </div>
        </header>
        <div className="selection-inspector__section">
          <DomainPresets onDomainChange={onDomainChange} />
          {fitButton}
          <div className="selection-inspector__sliders">
            <DomainSizeSliders controls={controls} onChange={onChange} />
          </div>
          <DomainCellSummary
            requestedCellWorldSize={requestedCellWorldSize}
            cellAnisotropy={cellAnisotropy}
          />
        </div>
      </section>
    );
  }

  return (
    <ControlSection
      title="Domaine de simulation"
      defaultOpen
      action={(
        <ResetButton
          label="Réinit."
          onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.domain)}
        />
      )}
    >
      <DomainPresets onDomainChange={onDomainChange} />
      {fitButton}
      <DomainSizeSliders controls={controls} onChange={onChange} />
      <Slider
        label="Centre X"
        value={controls.domainCenterX}
        min={VOLUME_DOMAIN_LIMITS.centerX.min}
        max={VOLUME_DOMAIN_LIMITS.centerX.max}
        step={0.25}
        unit=" u"
        onChange={(value) => onChange('domainCenterX', value)}
      />
      <Slider
        label="Centre Z"
        value={controls.domainCenterZ}
        min={VOLUME_DOMAIN_LIMITS.centerZ.min}
        max={VOLUME_DOMAIN_LIMITS.centerZ.max}
        step={0.25}
        unit=" u"
        onChange={(value) => onChange('domainCenterZ', value)}
      />
      <Slider
        label="Altitude de base"
        value={controls.domainBottomOffset}
        min={VOLUME_DOMAIN_LIMITS.bottomOffset.min}
        max={VOLUME_DOMAIN_LIMITS.bottomOffset.max}
        step={0.1}
        unit=" u"
        onChange={(value) => onChange('domainBottomOffset', value)}
      />
      <DomainCellSummary
        requestedCellWorldSize={requestedCellWorldSize}
        cellAnisotropy={cellAnisotropy}
      />
    </ControlSection>
  );
}
