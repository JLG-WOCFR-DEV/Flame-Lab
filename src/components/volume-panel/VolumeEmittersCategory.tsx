import {
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import type {
  VolumeControls,
  VolumeEmitterInstanceInfo,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
  VolumeQuality,
} from '../../types';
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

const LIFECYCLE_LABELS = {
  off: 'Éteint',
  igniting: 'Allumage',
  burning: 'Actif',
  extinguishing: 'Extinction',
} as const;

type BuiltinPrimitiveShape = 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus';

const BUILTIN_PRIMITIVES: Array<{ shape: BuiltinPrimitiveShape; label: string; tip: string }> = [
  { shape: 'sphere', label: 'Sphère', tip: 'Sphère combustible au sol' },
  { shape: 'box', label: 'Cube', tip: 'Cube combustible au sol' },
  { shape: 'cylinder', label: 'Cylindre', tip: 'Cylindre combustible' },
  { shape: 'cone', label: 'Cône', tip: 'Cône combustible' },
  { shape: 'torus', label: 'Tore', tip: 'Anneau au sol' },
];

interface VolumeEmittersCategoryProps {
  controls: VolumeControls;
  quality: VolumeQuality;
  emitterScene: VolumeEmitterSceneInfo;
  onChange: VolumeControlChange;
  onImportFiles: (files: File[]) => void;
  onAddTeapot: () => void;
  onAddGroundFlame?: () => void;
  onAddPrimitive?: (shape: BuiltinPrimitiveShape) => void;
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
}

interface EmitterSceneSectionProps extends Pick<
  VolumeEmittersCategoryProps,
  | 'emitterScene'
  | 'onAddGroundFlame'
  | 'onAddTeapot'
  | 'onAddPrimitive'
  | 'onLoadRegressionFixture'
  | 'onSelectEmitter'
  | 'onRemoveEmitter'
  | 'onDuplicateEmitter'
  | 'onIgniteEmitter'
  | 'onExtinguishEmitter'
> {
  fileInputRef: MutableRefObject<HTMLInputElement | null>;
  directoryInputRef: MutableRefObject<HTMLInputElement | null>;
  onFileSelection: (event: ChangeEvent<HTMLInputElement>) => void;
}

function EmitterSceneSection({
  emitterScene,
  fileInputRef,
  directoryInputRef,
  onFileSelection,
  onAddGroundFlame,
  onAddTeapot,
  onAddPrimitive,
  onLoadRegressionFixture,
  onSelectEmitter,
  onRemoveEmitter,
  onDuplicateEmitter,
  onIgniteEmitter,
  onExtinguishEmitter,
}: EmitterSceneSectionProps) {
  const sampleBudgetRatio = emitterScene.sampleCapacity > 0
    ? emitterScene.allocatedSamples / emitterScene.sampleCapacity
    : 0;
  const full = emitterScene.emitters.length >= emitterScene.maxEmitters;
  return (
    <ControlSection title="Émetteurs de la scène">
      <input ref={fileInputRef} className="visually-hidden" type="file" multiple aria-label="Importer des fichiers d’émetteur" accept=".glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.avif" onChange={onFileSelection} />
      <input
        ref={(node) => {
          directoryInputRef.current = node;
          node?.setAttribute('webkitdirectory', '');
          node?.setAttribute('directory', '');
        }}
        className="visually-hidden"
        type="file"
        multiple
        aria-label="Importer un dossier d’émetteur"
        onChange={onFileSelection}
      />
      <div className="emitter-actions emitter-actions--multi">
        <button className="primary-button" type="button" disabled={full || !onAddGroundFlame} onClick={() => onAddGroundFlame?.()} data-tip="Disque d’émission au sol">+ Flamme sol</button>
        <button className="secondary-button" type="button" disabled={full} onClick={onAddTeapot} data-tip="Fixture de régression (théière)">+ Théière</button>
        <button className="secondary-button" type="button" disabled={full} onClick={() => fileInputRef.current?.click()}>+ GLB / GLTF</button>
        <button className="secondary-button" type="button" disabled={full} onClick={() => directoryInputRef.current?.click()}>+ Dossier</button>
      </div>
      <div className="preset-row preset-row--primitives" aria-label="Primitives 3D">
        {BUILTIN_PRIMITIVES.map((item) => (
          <button
            key={item.shape}
            type="button"
            className="secondary-button"
            disabled={full || !onAddPrimitive}
            data-tip={item.tip}
            onClick={() => onAddPrimitive?.(item.shape)}
          >
            + {item.label}
          </button>
        ))}
      </div>
      <button className="text-button" type="button" disabled={full} onClick={onLoadRegressionFixture}>Ajouter la fixture 2 / 126 triangles</button>
      <div className="sample-budget" data-over={emitterScene.requestedSamples > emitterScene.sampleCapacity}>
        <div><span>Budget GPU partagé</span><strong>{emitterScene.allocatedSamples.toLocaleString('fr-FR')} / {emitterScene.sampleCapacity.toLocaleString('fr-FR')}</strong></div>
        <progress max={1} value={Math.min(1, sampleBudgetRatio)} />
        <small>
          {emitterScene.requestedSamples.toLocaleString('fr-FR')} points demandés · allocation déterministe par remplissage équitable ·
          même accumulateur atomique pour tous les émetteurs.
        </small>
      </div>
      {emitterScene.warnings.map((warning) => <p className="emitter-warning" key={warning}>{warning}</p>)}
      <div className="emitter-instance-list" aria-label="Émetteurs actifs">
        {emitterScene.emitters.map((item) => (
          <article className="emitter-instance" data-selected={item.id === emitterScene.selectedEmitterId} key={item.id}>
            <button className="emitter-instance__select" type="button" onClick={() => onSelectEmitter(item.id)}>
              <span className="emitter-instance__index">{item.slot + 1}</span>
              <span><strong>{item.model.name}</strong><small>{item.allocatedSampleCount.toLocaleString('fr-FR')} pts · {item.model.selectedTriangles.toLocaleString('fr-FR')} tri</small></span>
              <span className="lifecycle-badge" data-state={item.lifecycle}>{LIFECYCLE_LABELS[item.lifecycle]} · {Math.round(item.envelope * 100)}%</span>
            </button>
            <div className="emitter-instance__actions">
              <button type="button" onClick={() => onIgniteEmitter(item.id)}>Allumer</button>
              <button type="button" onClick={() => onExtinguishEmitter(item.id)}>Éteindre</button>
              <button type="button" disabled={full} onClick={() => onDuplicateEmitter(item.id)}>Dupliquer</button>
              <button type="button" className="remove-button" onClick={() => onRemoveEmitter(item.id)}>Retirer</button>
            </div>
          </article>
        ))}
        {emitterScene.emitters.length === 0 && <p className="empty-state">Ajoutez une flamme sol, une primitive ou un modèle local.</p>}
      </div>
    </ControlSection>
  );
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
  onChange,
  onEmitterSettingsChange,
}: Pick<VolumeEmittersCategoryProps, 'controls' | 'onChange' | 'onEmitterSettingsChange'> & {
  profile: (typeof VOLUME_QUALITY_PROFILES)[VolumeQuality];
  selectedEmitter: VolumeEmitterInstanceInfo;
}) {
  const settings = selectedEmitter.settings;
  const update = (patch: Partial<VolumeEmitterSettings>) => onEmitterSettingsChange(selectedEmitter.id, patch);
  return (
    <ControlSection
      title="Paramètres de l’émetteur sélectionné"
      hint="Meshes 3D : seed volumétrique (ellipsoïde) + atomiques de surface. Panache faible → monter débit/température ou allumer l’émetteur. Couper l’injection n’est pas une extinction physique."
      action={(
        <ResetButton
          label="Réinit."
          onClick={() => {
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
      <Slider label="Échantillons demandés" value={Math.min(settings.surfaceSampleCount, profile.maxSurfaceSamples)} min={128} max={profile.maxSurfaceSamples} step={128} digits={0} onChange={(value) => update({ surfaceSampleCount: value })} />
      <Slider label="Débit par unité d’aire" value={settings.surfaceEmissionRate} min={0} max={2} step={0.01} onChange={(value) => update({ surfaceEmissionRate: value })} />
      <Slider label="Densité fumée" value={settings.smokeDensity} min={0} max={20} step={0.05} onChange={(value) => update({ smokeDensity: value })} />
      <Slider label="Température" value={settings.temperature} min={0} max={12} step={0.05} onChange={(value) => update({ temperature: value })} />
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
  onChange,
  onEmitterSettingsChange,
  onIgniteAll,
  onExtinguishAll,
  onRewindTimeline,
}: Pick<VolumeEmittersCategoryProps, 'controls' | 'emitterScene' | 'onChange' | 'onEmitterSettingsChange' | 'onIgniteAll' | 'onExtinguishAll' | 'onRewindTimeline'> & {
  selectedEmitter: VolumeEmitterInstanceInfo | null;
}) {
  const settings = selectedEmitter?.settings ?? null;
  const update = (patch: Partial<VolumeEmitterSettings>) => {
    if (selectedEmitter) onEmitterSettingsChange(selectedEmitter.id, patch);
  };
  return (
    <ControlSection title="Timeline d’allumage" defaultOpen action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.timeline)} />}>
      <label className="toggle-row"><span>Activer la timeline globale</span><input type="checkbox" checked={controls.timelineEnabled} onChange={(event) => onChange('timelineEnabled', event.currentTarget.checked)} /></label>
      <div className="timeline-toolbar">
        <button type="button" onClick={onIgniteAll}>Allumer tout</button>
        <button type="button" onClick={onExtinguishAll}>Éteindre tout</button>
        <button type="button" onClick={onRewindTimeline}>Revenir à 0 s</button>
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
          <Slider label="Extinction à" value={settings.extinguishAt} min={0.1} max={90} step={0.1} unit=" s" onChange={(value) => update({ extinguishAt: value })} />
          <Slider label="Durée d’allumage" value={settings.ignitionDuration} min={0.05} max={10} step={0.05} unit=" s" onChange={(value) => update({ ignitionDuration: value })} />
          <Slider label="Durée d’extinction" value={settings.extinctionDuration} min={0.05} max={15} step={0.05} unit=" s" onChange={(value) => update({ extinctionDuration: value })} />
        </div>
      )}
    </ControlSection>
  );
}

export function VolumeEmittersCategory(props: VolumeEmittersCategoryProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const directoryInputRef = useRef<HTMLInputElement | null>(null);
  const selectedEmitter = props.emitterScene.emitters.find((item) => item.id === props.emitterScene.selectedEmitterId)
    ?? props.emitterScene.emitters[0]
    ?? null;
  const profile = VOLUME_QUALITY_PROFILES[props.quality];

  const handleFileSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = '';
    if (files.length > 0) props.onImportFiles(files);
  };

  return (
    <>
      <EmitterSceneSection {...props} fileInputRef={fileInputRef} directoryInputRef={directoryInputRef} onFileSelection={handleFileSelection} />
      {selectedEmitter && (
        <>
          <SelectedSurfaceSection
            key={`${selectedEmitter.id}:${selectedEmitter.model.name}`}
            selectedEmitter={selectedEmitter}
            onRenameEmitter={props.onRenameEmitter}
            onEmitterSelectionChange={props.onEmitterSelectionChange}
          />
          <SelectedEmitterSettingsSection {...props} selectedEmitter={selectedEmitter} profile={profile} />
        </>
      )}
      <TimelineSection {...props} selectedEmitter={selectedEmitter} />
    </>
  );
}
