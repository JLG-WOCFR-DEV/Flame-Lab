import type {
  VolumeEmitterInstanceInfo,
  VolumeEmitterSettings,
  VolumeQuality,
} from '../../types';
import {
  createSurfaceMaterialAuthorState,
  resolveSurfaceMaterialCoefficients,
  surfaceMaterialAllowsCombustibleSolid,
  surfaceMaterialPreset,
  SURFACE_MATERIAL_PRESETS,
  type SurfaceMaterialAuthorState,
  type SurfaceMaterialCoefficientOverrideKey,
} from '../../interactions/materialPresets';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { IconButton, Slider } from '../ControlPrimitives';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import { VolumeDirectionalSource } from './VolumeDirectionalSource';
import { emitterSourcePresentation } from '../../workbench/emitterSourcePresentation';
import {VolumeMaterialConsumption} from './VolumeMaterialConsumption';

export interface VolumeSelectionInspectorProps {
  emitter: VolumeEmitterInstanceInfo | null;
  quality: VolumeQuality;
  disabled?: boolean;
  audienceMode: WorkbenchAudienceMode;
  onEmitterSettingsChange: (emitterId: string, patch: Partial<VolumeEmitterSettings>) => void;
  onEmitterMaterialChange: (emitterId: string, patch: Partial<SurfaceMaterialAuthorState>) => void;
  onIgniteEmitter: (emitterId: string) => void;
  onExtinguishEmitter: (emitterId: string) => void;
}

/** Selected-emitter inspector. Lives only on the Sélection tab. */
export function VolumeSelectionInspector({
  emitter,
  quality,
  disabled = false,
  audienceMode,
  onEmitterSettingsChange,
  onEmitterMaterialChange,
  onIgniteEmitter,
  onExtinguishEmitter,
}: VolumeSelectionInspectorProps) {
  if (!emitter) {
    return (
      <section className="selection-inspector selection-inspector--empty" aria-label="Sélection">
        <span>Aucun émetteur sélectionné</span>
      </section>
    );
  }

  const profile = VOLUME_QUALITY_PROFILES[quality];
  const settings = emitter.settings;
  const material = emitter.material;
  const materialPreset = surfaceMaterialPreset(material.presetId);
  const combustibleSolid = surfaceMaterialAllowsCombustibleSolid(material.presetId);
  const inertSolidReasonId = 'selection-material-inert-solid';
  const resolvedMaterial = resolveSurfaceMaterialCoefficients(material);
  const sourcePresentation = emitterSourcePresentation(emitter);
  const wood = Boolean(emitter.settings.woodVfxSource);
  const lifecycle = sourcePresentation.label;
  const update = (patch: Partial<VolumeEmitterSettings>) => {
    onEmitterSettingsChange(emitter.id, patch);
  };
  const updateMaterial = (patch: Partial<SurfaceMaterialAuthorState>) => {
    onEmitterMaterialChange(emitter.id, patch);
  };
  const updateOverride = (
    key: SurfaceMaterialCoefficientOverrideKey,
    value: number,
  ) => updateMaterial({
    overrides: {
      ...material.overrides,
      [key]: value,
    },
  });
  const burning = sourcePresentation.burning;

  return (
    <section className="selection-inspector" aria-label="Inspecteur sélection">
      <header className="selection-inspector__header">
        <div>
          <strong title={emitter.id}>{emitter.model.name}</strong>
          <small>{lifecycle} · {emitter.allocatedSampleCount} samples alloués</small>
        </div>
        <div className="selection-inspector__actions">
          <IconButton
            icon={burning ? 'flame-off' : 'flame'}
            label={sourcePresentation.action}
            disabled={sourcePresentation.ignitionUnavailable}
            iconOnly
            tone={burning ? 'danger' : 'primary'}
            onClick={() => (burning ? onExtinguishEmitter(emitter.id) : onIgniteEmitter(emitter.id))}
          />
        </div>
      </header>
      <section className="selection-inspector__section selection-inspector__source" aria-labelledby="selection-source-title">
        <div className="selection-inspector__section-heading">
          <h3 id="selection-source-title">Source VFX</h3>
          <span>Visuel actif</span>
        </div>
        <p className="selection-inspector__description">
          Ces réglages pilotent le panache actuel ; ils ne décrivent pas la matière de l’objet.
        </p>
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
            disabled={Boolean(settings.directionalSource)}
            label="Samples"
            value={Math.min(settings.surfaceSampleCount, profile.maxSurfaceSamples)}
            min={128}
            max={profile.maxSurfaceSamples}
            step={128}
            digits={0}
            onChange={(value) => update({ surfaceSampleCount: value })}
          />
        </div>
      </section>
      <VolumeDirectionalSource key={emitter.id} settings={settings} disabled={disabled} onChange={update} />
      <details
        key={audienceMode}
        className="selection-inspector__material"
        open={audienceMode === 'lab' ? true : undefined}
      >
        <summary>
          <span>Matière</span>
          <small>{materialPreset.label} · {wood ? 'séquence VFX' : 'non simulée'}</small>
        </summary>
        <div className="selection-inspector__material-content">
          <label className="selection-inspector__preset">
            <span>Preset</span>
            <select
              value={material.presetId}
              aria-describedby="selection-material-description selection-material-runtime-note"
              onChange={(event) => {
                const next = SURFACE_MATERIAL_PRESETS.find(
                  (candidate) => candidate.id === event.currentTarget.value,
                );
                if (next) updateMaterial(createSurfaceMaterialAuthorState(next.id));
              }}
            >
              {SURFACE_MATERIAL_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
          </label>
          <p id="selection-material-description" className="selection-inspector__description">
            {materialPreset.description}
          </p>
          <div className="selection-inspector__material-state">
            <strong>{materialPreset.combustible ? 'Combustible préparé' : 'Non combustible'}</strong>
            <span>
              Charge {Math.round(material.initialFuelLoad * 100)} % · humidité {Math.round(material.initialMoisture * 100)} %
            </span>
          </div>
          <p id="selection-material-runtime-note" className="selection-inspector__runtime-note">
            {wood ? 'La charge fixe la réserve VFX. Humidité et réponse thermique restent non simulées. Modifier la matière demande de repréparer la séquence.'
              : 'Configuration sauvegardée, non simulée tant que le moteur Matériau reste indisponible.'}
          </p>
          <VolumeMaterialConsumption emitter={emitter} disabled={disabled} onChange={update}/>
          {!combustibleSolid && (
            <p id={inertSolidReasonId} className="selection-inspector__runtime-note">
              Le support reste inerte : pas de fuel solide ni de pyrolyse. Passez à
              Personnalisé pour le rendre combustible. Un film liquide déposé sur
              ce support reste distinct.
            </p>
          )}
          <div className="selection-inspector__sliders selection-inspector__sliders--material">
            <Slider
              label="Charge initiale"
              value={material.initialFuelLoad}
              min={0}
              max={1}
              step={0.01}
              digits={2}
              unit=" rel."
              disabled={!combustibleSolid}
              describedBy={combustibleSolid ? undefined : inertSolidReasonId}
              onChange={(value) => updateMaterial({ initialFuelLoad: value })}
            />
            <Slider
              label="Humidité initiale"
              value={material.initialMoisture}
              min={0}
              max={1}
              step={0.01}
              digits={2}
              unit=" rel."
              onChange={(value) => updateMaterial({ initialMoisture: value })}
            />
          </div>
          {audienceMode === 'lab' && (
            <details className="selection-inspector__advanced">
              <summary>Réponse au feu · avancé</summary>
              <p>Coefficients réduits, bornés et non calibrés.</p>
              <div className="selection-inspector__sliders">
                <Slider
                  label="Seuil d’allumage"
                  value={resolvedMaterial.ignitionThreshold}
                  min={0}
                  max={1}
                  step={0.01}
                  digits={2}
                  unit=" rel."
                  disabled={!combustibleSolid}
                  describedBy={combustibleSolid ? undefined : inertSolidReasonId}
                  onChange={(value) => updateOverride('ignitionThreshold', value)}
                />
                <Slider
                  label="Vitesse pyrolyse"
                  value={resolvedMaterial.pyrolysisRatePerSecond}
                  min={0}
                  max={4}
                  step={0.01}
                  digits={2}
                  unit=" /s"
                  disabled={!combustibleSolid}
                  describedBy={combustibleSolid ? undefined : inertSolidReasonId}
                  onChange={(value) => updateOverride('pyrolysisRatePerSecond', value)}
                />
                <Slider
                  label="Inertie thermique"
                  value={resolvedMaterial.heatCapacity}
                  min={0.1}
                  max={5}
                  step={0.05}
                  digits={2}
                  unit=" rel."
                  onChange={(value) => updateOverride('heatCapacity', value)}
                />
                <Slider
                  label="Effet de l’eau"
                  value={resolvedMaterial.waterCooling}
                  min={0}
                  max={4}
                  step={0.01}
                  digits={2}
                  unit=" rel."
                  onChange={(value) => updateOverride('waterCooling', value)}
                />
              </div>
              <button
                type="button"
                className="text-button selection-inspector__material-reset"
                disabled={Object.keys(material.overrides).length === 0}
                onClick={() => updateMaterial({ overrides: {} })}
              >
                Réinitialiser les coefficients
              </button>
            </details>
          )}
        </div>
      </details>
    </section>
  );
}
