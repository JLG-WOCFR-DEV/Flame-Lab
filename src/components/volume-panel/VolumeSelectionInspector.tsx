import type {
  VolumeControls,
  VolumeEmitterInstanceInfo,
  VolumeEmitterSettings,
  VolumeQuality,
} from '../../types';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { IconButton, Slider } from '../ControlPrimitives';
import { VOLUME_LOOK_PRESETS } from '../volumeControlConfig';
import type { VolumeControlChange } from '../volumePanelShared';

const LIFECYCLE_LABELS = {
  off: 'Éteint',
  igniting: 'Allumage',
  burning: 'Actif',
  extinguishing: 'Extinction',
} as const;

export interface VolumeSelectionInspectorProps {
  emitter: VolumeEmitterInstanceInfo | null;
  quality: VolumeQuality;
  controls: VolumeControls;
  onChange: VolumeControlChange;
  onSelectEmittersCategory?: () => void;
  onEmitterSettingsChange: (emitterId: string, patch: Partial<VolumeEmitterSettings>) => void;
  onIgniteEmitter: (emitterId: string) => void;
  onExtinguishEmitter: (emitterId: string) => void;
}

/**
 * Compact selection-first inspector for the selected emitter.
 * Full emitter list remains under the Émetteurs category.
 */
export function VolumeSelectionInspector({
  emitter,
  quality,
  controls,
  onChange,
  onSelectEmittersCategory,
  onEmitterSettingsChange,
  onIgniteEmitter,
  onExtinguishEmitter,
}: VolumeSelectionInspectorProps) {
  if (!emitter) {
    return (
      <section className="selection-inspector selection-inspector--empty" aria-label="Sélection">
        <span>Aucun émetteur sélectionné</span>
        {onSelectEmittersCategory && (
          <button type="button" className="text-button" onClick={onSelectEmittersCategory}>
            Ouvrir Émetteurs
          </button>
        )}
      </section>
    );
  }

  const profile = VOLUME_QUALITY_PROFILES[quality];
  const settings = emitter.settings;
  const lifecycle = LIFECYCLE_LABELS[emitter.lifecycle] ?? emitter.lifecycle;
  const update = (patch: Partial<VolumeEmitterSettings>) => {
    onEmitterSettingsChange(emitter.id, patch);
  };
  const burning = emitter.lifecycle === 'burning' || emitter.lifecycle === 'igniting';

  return (
    <section className="selection-inspector" aria-label="Inspecteur sélection">
      <header className="selection-inspector__header">
        <div>
          <p className="selection-inspector__kicker">Sélection</p>
          <strong title={emitter.id}>{emitter.model.name}</strong>
          <small>{lifecycle} · {emitter.allocatedSampleCount} samples</small>
        </div>
        <div className="selection-inspector__actions">
          <IconButton
            icon={burning ? 'flame-off' : 'flame'}
            label={burning ? 'Éteindre' : 'Allumer'}
            iconOnly
            tone={burning ? 'danger' : 'primary'}
            onClick={() => (burning ? onExtinguishEmitter(emitter.id) : onIgniteEmitter(emitter.id))}
          />
          {onSelectEmittersCategory && (
            <button
              type="button"
              className="text-button"
              title="Tous les émetteurs"
              onClick={onSelectEmittersCategory}
            >
              Liste
            </button>
          )}
        </div>
      </header>
      <div className="selection-inspector__sliders">
        <Slider
          label="Débit"
          value={settings.surfaceEmissionRate}
          min={0}
          max={2}
          step={0.01}
          onChange={(value) => update({ surfaceEmissionRate: value })}
        />
        <Slider
          label="Densité"
          value={settings.smokeDensity}
          min={0}
          max={20}
          step={0.05}
          onChange={(value) => update({ smokeDensity: value })}
        />
        <Slider
          label="Température"
          value={settings.temperature}
          min={0}
          max={12}
          step={0.05}
          onChange={(value) => update({ temperature: value })}
        />
        <Slider
          label="Samples"
          value={Math.min(settings.surfaceSampleCount, profile.maxSurfaceSamples)}
          min={128}
          max={profile.maxSurfaceSamples}
          step={128}
          digits={0}
          onChange={(value) => update({ surfaceSampleCount: value })}
        />
      </div>
      <div className="selection-inspector__look" aria-label="Look rapide">
        <p className="selection-inspector__kicker">Look rapide</p>
        <div className="preset-row preset-row--three" role="group" aria-label="Presets look">
          {VOLUME_LOOK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-look-preset={preset.id}
              data-tip={preset.hint}
              onClick={() => {
                for (const [key, value] of Object.entries(preset.patch)) {
                  onChange(key as keyof VolumeControls, value as never);
                }
              }}
            >
              <span>{preset.label}</span>
            </button>
          ))}
        </div>
        <Slider
          label="Intensité feu"
          value={controls.fireIntensity}
          min={0}
          max={80}
          step={0.5}
          onChange={(value) => onChange('fireIntensity', value)}
        />
        <Slider
          label="Saturation"
          value={controls.saturation}
          min={0}
          max={2}
          step={0.01}
          onChange={(value) => onChange('saturation', value)}
        />
        <Slider
          label="Bloom"
          value={controls.bloomStrength}
          min={0}
          max={3}
          step={0.01}
          onChange={(value) => onChange('bloomStrength', value)}
        />
      </div>
    </section>
  );
}
