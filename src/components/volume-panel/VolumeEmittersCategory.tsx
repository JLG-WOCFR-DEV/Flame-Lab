import {
  useState,
  type FormEvent,
} from 'react';
import type {
  VolumeControls,
  VolumeEmitterInstanceInfo,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
  VolumeQuality,
} from '../../types';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { ControlSection, ResetButton, Slider } from '../ControlPrimitives';
import {
  DEFAULT_VOLUME_CONTROLS,
  VOLUME_CONTROL_GROUPS,
} from '../volumeControlConfig';
import {
  applyVolumeControlGroup,
  formatVolumeArea,
  type VolumeControlChange,
} from '../volumePanelShared';

interface VolumeEmittersCategoryProps {
  controls: VolumeControls;
  quality: VolumeQuality;
  emitterScene: VolumeEmitterSceneInfo;
  audienceMode?: WorkbenchAudienceMode;
  onChange: VolumeControlChange;
  onLoadRegressionFixture: () => void;
  onRenameEmitter: (emitterId: string, name: string) => void;
  onEmitterSelectionChange: (emitterId: string, primitiveIds: string[]) => void;
  onEmitterSettingsChange: (emitterId: string, patch: Partial<VolumeEmitterSettings>) => void;
  onIgniteAll: () => void;
  onExtinguishAll: () => void;
  onRewindTimeline: () => void;
}

function SelectedSurfaceSection({
  selectedEmitter,
  onRenameEmitter,
  onEmitterSelectionChange,
}: {
  selectedEmitter: VolumeEmitterInstanceInfo;
  onRenameEmitter: (emitterId: string, name: string) => void;
  onEmitterSelectionChange: (emitterId: string, primitiveIds: string[]) => void;
}) {
  const emitter = selectedEmitter.model;
  const [emitterNameDraft, setEmitterNameDraft] = useState(emitter.name);
  const supportedPrimitives = emitter.primitives.filter((primitive) => primitive.supported);
  const selectedSet = new Set(emitter.selectedPrimitiveIds);
  const togglePrimitive = (primitiveId: string, checked: boolean) => {
    const next = new Set(emitter.selectedPrimitiveIds);
    if (checked) next.add(primitiveId);
    else next.delete(primitiveId);
    onEmitterSelectionChange(selectedEmitter.id, [...next]);
  };
  const submitEmitterRename = () => {
    const nextName = emitterNameDraft.replace(/\s+/g, ' ').trim();
    if (!nextName || nextName === emitter.name) return;
    onRenameEmitter(selectedEmitter.id, nextName);
  };
  return (
    <ControlSection title="Surface sélectionnée">
      <form className="emitter-rename-row" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); submitEmitterRename(); }}>
        <label htmlFor="selected-emitter-name">Nom de l’émetteur</label>
        <div>
          <input
            id="selected-emitter-name"
            type="text"
            maxLength={240}
            value={emitterNameDraft}
            onChange={(event) => setEmitterNameDraft(event.currentTarget.value)}
            onBlur={() => { if (!emitterNameDraft.trim()) setEmitterNameDraft(emitter.name); }}
          />
          <button className="secondary-button" type="submit" disabled={!emitterNameDraft.trim() || emitterNameDraft.trim() === emitter.name}>Renommer</button>
        </div>
      </form>
      <div className="emitter-summary">
        <span className="emitter-summary__source">
          Émetteur {selectedEmitter.slot + 1} · {
            emitter.source === 'imported'
              ? 'import local'
              : emitter.source === 'teapot'
                ? 'fixture'
                : emitter.source === 'ground-flame'
                  ? 'disque sol'
                  : emitter.source
          }
        </span>
        <strong title={emitter.name}>{emitter.name}</strong>
        <small>
          Aire {formatVolumeArea(emitter.selectedArea)} · {emitter.selectedTriangles.toLocaleString('fr-FR')} triangles ·
          {' '}{selectedEmitter.allocatedSampleCount.toLocaleString('fr-FR')} points alloués
        </small>
      </div>
      {emitter.fileNames.length > 0 && <p className="emitter-files">{emitter.fileNames.join(', ')}</p>}
      {emitter.warnings.map((warning) => <p className="emitter-warning" key={warning}>{warning}</p>)}
      <div className="emitter-selection-toolbar">
        <span>{emitter.selectedPrimitiveIds.length}/{supportedPrimitives.length} surfaces</span>
        <div>
          <button type="button" aria-pressed={supportedPrimitives.length > 0 && selectedSet.size === supportedPrimitives.length} onClick={() => onEmitterSelectionChange(selectedEmitter.id, supportedPrimitives.map((primitive) => primitive.id))}>Tout</button>
          <button type="button" aria-pressed={selectedSet.size === 0} onClick={() => onEmitterSelectionChange(selectedEmitter.id, [])}>Aucune</button>
        </div>
      </div>
      <div className="emitter-primitive-list" aria-label="Surfaces combustibles">
        {emitter.primitives.map((primitive) => (
          <label className="emitter-primitive" data-supported={primitive.supported} key={primitive.id}>
            <input type="checkbox" checked={primitive.supported && selectedSet.has(primitive.id)} disabled={!primitive.supported} onChange={(event) => togglePrimitive(primitive.id, event.currentTarget.checked)} />
            <span>
              <strong>{primitive.label}</strong>
              <small>{primitive.supported ? `${primitive.triangleCount.toLocaleString('fr-FR')} tri · aire ${formatVolumeArea(primitive.area)}` : primitive.reason ?? 'Primitive non prise en charge'}</small>
            </span>
          </label>
        ))}
      </div>
    </ControlSection>
  );
}

function SelectedEmitterSettingsSection({
  controls,
  profile,
  selectedEmitter,
  audienceMode = 'creation',
  onChange,
  onEmitterSettingsChange,
}: Pick<VolumeEmittersCategoryProps, 'controls' | 'audienceMode' | 'onChange' | 'onEmitterSettingsChange'> & {
  profile: (typeof VOLUME_QUALITY_PROFILES)[VolumeQuality];
  selectedEmitter: VolumeEmitterInstanceInfo;
}) {
  const settings = selectedEmitter.settings;
  const creation = audienceMode === 'creation';
  const update = (patch: Partial<VolumeEmitterSettings>) => onEmitterSettingsChange(selectedEmitter.id, patch);
  const resetMotionAndSampling = () => {
    update({
      motionBoost: DEFAULT_VOLUME_CONTROLS.motionBoost,
      windStrength: DEFAULT_VOLUME_CONTROLS.windStrength,
      autoRotate: false,
    });
    applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.surfaceSampling);
  };
  return (
    <ControlSection
      title={creation ? 'Mouvement et sampling' : 'Paramètres de l’émetteur sélectionné'}
      hint={creation
        ? 'Débit, densité, température et samples sont dans Source VFX. Ici : vent, jitter et décalage de surface. Couper l’injection n’est pas une extinction physique.'
        : 'Meshes 3D : seed volumétrique (ellipsoïde) + atomiques de surface. Panache faible → monter débit/température ou allumer l’émetteur. Couper l’injection n’est pas une extinction physique.'}
      defaultOpen={!creation}
      action={(
        <ResetButton
          label="Réinit."
          onClick={() => {
            if (creation) {
              resetMotionAndSampling();
              return;
            }
            update({
              smokeDensity: DEFAULT_VOLUME_CONTROLS.smokeDensity,
              temperature: DEFAULT_VOLUME_CONTROLS.temperature,
              surfaceEmissionRate: Math.max(DEFAULT_VOLUME_CONTROLS.surfaceEmissionRate, 1.0),
              surfaceSampleCount: Math.min(profile.defaultSurfaceSamples, profile.maxSurfaceSamples),
              motionBoost: DEFAULT_VOLUME_CONTROLS.motionBoost,
              windStrength: DEFAULT_VOLUME_CONTROLS.windStrength,
              autoRotate: false,
            });
            applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.surfaceSampling);
          }}
        />
      )}
    >
      {!creation && (
        <>
          <Slider label="Échantillons demandés" value={Math.min(settings.surfaceSampleCount, profile.maxSurfaceSamples)} min={128} max={profile.maxSurfaceSamples} step={128} digits={0} onChange={(value) => update({ surfaceSampleCount: value })} />
          <Slider label="Débit par unité d’aire" value={settings.surfaceEmissionRate} min={0} max={2} step={0.01} onChange={(value) => update({ surfaceEmissionRate: value })} />
          <Slider label="Densité fumée" value={settings.smokeDensity} min={0} max={20} step={0.05} onChange={(value) => update({ smokeDensity: value })} />
          <Slider label="Température" value={settings.temperature} min={0} max={12} step={0.05} onChange={(value) => update({ temperature: value })} />
        </>
      )}
      <Slider label="Boost mouvement" value={settings.motionBoost} min={0} max={0.5} step={0.01} onChange={(value) => update({ motionBoost: value })} />
      <Slider label="Vent du déplacement" value={settings.windStrength} min={0} max={50} step={0.1} onChange={(value) => update({ windStrength: value })} />
      <label className="toggle-row"><span>Rotation automatique</span><input type="checkbox" checked={settings.autoRotate} onChange={(event) => update({ autoRotate: event.currentTarget.checked })} /></label>
      <Slider label="Jitter global" value={controls.surfaceJitter} min={0} max={0.2} step={0.0025} onChange={(value) => onChange('surfaceJitter', value)} />
      <Slider label="Décalage normale global" value={controls.surfaceNormalOffset} min={-0.1} max={0.25} step={0.005} onChange={(value) => onChange('surfaceNormalOffset', value)} />
    </ControlSection>
  );
}

function TimelineSection({
  controls,
  selectedEmitter,
  emitterScene,
  audienceMode = 'creation',
  onChange,
  onEmitterSettingsChange,
  onIgniteAll,
  onExtinguishAll,
  onRewindTimeline,
}: Pick<VolumeEmittersCategoryProps, 'controls' | 'audienceMode' | 'emitterScene' | 'onChange' | 'onEmitterSettingsChange' | 'onIgniteAll' | 'onExtinguishAll' | 'onRewindTimeline'> & {
  selectedEmitter: VolumeEmitterInstanceInfo | null;
}) {
  const creation = audienceMode === 'creation';
  const settings = selectedEmitter?.settings ?? null;
  const update = (patch: Partial<VolumeEmitterSettings>) => {
    if (selectedEmitter) onEmitterSettingsChange(selectedEmitter.id, patch);
  };
  return (
    <ControlSection title="Timeline d’allumage" defaultOpen={!creation} action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.timeline)} />}>
      <label className="toggle-row"><span>Activer la timeline globale</span><input type="checkbox" checked={controls.timelineEnabled} onChange={(event) => onChange('timelineEnabled', event.currentTarget.checked)} /></label>
      <div className="timeline-toolbar">
        <button type="button" data-tip="Allumer tous les émetteurs" onClick={onIgniteAll}>Allumer tout</button>
        <button type="button" data-tip="Couper toutes les sources VFX" onClick={onExtinguishAll}>Couper toutes les sources</button>
        <button type="button" data-tip="Revenir à 0 s de timeline" onClick={onRewindTimeline}>Revenir à 0 s</button>
      </div>
      <div className="timeline-readout">
        <span>Temps</span><strong>{emitterScene.timelineTime.toFixed(2)} s</strong>
        <small>{emitterScene.timelineClearTriggered ? 'Événement de nettoyage déjà exécuté.' : 'La timeline avance avec le temps simulé, pas le temps écran.'}</small>
      </div>
      <label className="toggle-row"><span>Vider le volume sur événement</span><input type="checkbox" checked={controls.timelineClearEnabled} onChange={(event) => onChange('timelineClearEnabled', event.currentTarget.checked)} /></label>
      <Slider label="Nettoyage à" value={controls.timelineClearAt} min={0.1} max={60} step={0.1} unit=" s" onChange={(value) => onChange('timelineClearAt', value)} />
      {selectedEmitter && settings && (
        <div className="timeline-emitter-settings">
          <strong>{selectedEmitter.model.name}</strong>
          <label className="toggle-row"><span>Programmer cet émetteur</span><input type="checkbox" checked={settings.timelineEnabled} onChange={(event) => update({ timelineEnabled: event.currentTarget.checked })} /></label>
          <Slider label="Allumage à" value={settings.igniteAt} min={0} max={60} step={0.1} unit=" s" onChange={(value) => update({ igniteAt: value })} />
          <Slider label="Couper la source à" value={settings.extinguishAt} min={0.1} max={90} step={0.1} unit=" s" onChange={(value) => update({ extinguishAt: value })} />
          <Slider label="Durée d’allumage" value={settings.ignitionDuration} min={0.05} max={10} step={0.05} unit=" s" onChange={(value) => update({ ignitionDuration: value })} />
          <Slider label="Durée de décroissance" value={settings.extinctionDuration} min={0.05} max={15} step={0.05} unit=" s" onChange={(value) => update({ extinctionDuration: value })} />
        </div>
      )}
    </ControlSection>
  );
}

export function VolumeEmittersCategory(props: VolumeEmittersCategoryProps) {
  const selectedEmitter = props.emitterScene.emitters.find((item) => item.id === props.emitterScene.selectedEmitterId)
    ?? props.emitterScene.emitters[0]
    ?? null;
  const profile = VOLUME_QUALITY_PROFILES[props.quality];

  const full = props.emitterScene.emitters.length >= props.emitterScene.maxEmitters;
  return (
    <>
      <button
        className="text-button"
        type="button"
        disabled={full}
        onClick={props.onLoadRegressionFixture}
      >
        Ajouter la fixture 2 / 126 triangles
      </button>
      {selectedEmitter && (
        <>
          <SelectedSurfaceSection
            key={`${selectedEmitter.id}:${selectedEmitter.model.name}`}
            selectedEmitter={selectedEmitter}
            onRenameEmitter={props.onRenameEmitter}
            onEmitterSelectionChange={props.onEmitterSelectionChange}
          />
          <SelectedEmitterSettingsSection
            key={props.audienceMode ?? 'creation'}
            {...props}
            selectedEmitter={selectedEmitter}
            profile={profile}
          />
        </>
      )}
      <TimelineSection
        key={props.audienceMode ?? 'creation'}
        {...props}
        selectedEmitter={selectedEmitter}
      />
    </>
  );
}
