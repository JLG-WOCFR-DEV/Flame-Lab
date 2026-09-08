import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { VolumeControls, VolumeEmitterSceneInfo } from '../../types';
import {
  resolveEffectLibraryControls,
  type EffectLibraryEntry,
} from '../../workbench/effectLibrary';
import { PanelIcon } from '../ControlPrimitives';
import { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } from '../volumeControlConfig';
import { VolumeEffectLibrary } from './VolumeEffectLibrary';

const EFFECT_LIBRARY_BASES = {
  default: DEFAULT_VOLUME_CONTROLS,
  torche: VOLUME_PRESETS.Torche,
  fumee: VOLUME_PRESETS.Fumée,
} as const;

const LIFECYCLE_LABELS = {
  off: 'Éteint',
  igniting: 'Allumage',
  burning: 'Actif',
  extinguishing: 'Décroissance',
} as const;

const LAYERS_OPEN_KEY = 'flame-lab-layers-open-v1';

type PrimitiveShape = 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus';

const PRIMITIVES: Array<{ shape: PrimitiveShape; label: string }> = [
  { shape: 'sphere', label: 'Sphère' },
  { shape: 'box', label: 'Cube' },
  { shape: 'cylinder', label: 'Cylindre' },
  { shape: 'cone', label: 'Cône' },
  { shape: 'torus', label: 'Tore' },
];

export interface VolumeEmitterLayersProps {
  scene: VolumeEmitterSceneInfo;
  onSelect: (emitterId: string) => void;
  onIgnite: (emitterId: string) => void;
  onExtinguish: (emitterId: string) => void;
  onDuplicate: (emitterId: string) => void;
  onRemove: (emitterId: string) => void;
  onAddGroundFlame: () => void;
  onAddTeapot: () => void;
  onAddPrimitive: (shape: PrimitiveShape) => void;
  onImportFiles: (files: File[]) => void;
  onApplyEffect?: (controls: VolumeControls) => void;
}

function loadOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(LAYERS_OPEN_KEY);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch {
    /* ignore */
  }
  return true;
}

/** Translucent left overlay: add / pick / ignite emitters. Not a compositing stack. */
export function VolumeEmitterLayers({
  scene,
  onSelect,
  onIgnite,
  onExtinguish,
  onDuplicate,
  onRemove,
  onAddGroundFlame,
  onAddTeapot,
  onAddPrimitive,
  onImportFiles,
  onApplyEffect,
}: VolumeEmitterLayersProps) {
  const [open, setOpen] = useState(loadOpen);
  const [activeEffectId, setActiveEffectId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const directoryInputRef = useRef<HTMLInputElement | null>(null);
  const objectMenuRef = useRef<HTMLDetailsElement | null>(null);
  const objectMenuSummaryRef = useRef<HTMLElement | null>(null);
  const full = scene.emitters.length >= scene.maxEmitters;

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYERS_OPEN_KEY, open ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [open]);

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = '';
    if (objectMenuRef.current) objectMenuRef.current.open = false;
    if (files.length > 0) onImportFiles(files);
  };

  const runObjectAction = (action: () => void) => {
    if (objectMenuRef.current) objectMenuRef.current.open = false;
    action();
  };

  const applyLibraryEntry = (entry: EffectLibraryEntry) => {
    if (!onApplyEffect) return;
    setActiveEffectId(entry.id);
    onApplyEffect(resolveEffectLibraryControls(entry, EFFECT_LIBRARY_BASES));
    if (scene.emitters.length === 0 && entry.spawn === 'ground-flame') {
      onAddGroundFlame();
    }
  };

  if (!open) {
    return (
      <aside className="volume-layers volume-layers--collapsed">
        <button
          type="button"
          className="volume-layers__chip"
          aria-expanded={false}
          aria-controls="volume-layers-panel"
          aria-label={`Afficher les effets, ${scene.emitters.length} sur ${scene.maxEmitters}`}
          data-tip="Afficher la bibliothèque d’effets"
          onClick={() => setOpen(true)}
        >
          <PanelIcon name="flame" size={14} />
          <span>Effets</span>
          <small>{scene.emitters.length}/{scene.maxEmitters}</small>
        </button>
      </aside>
    );
  }

  return (
    <aside className={`volume-layers${onApplyEffect ? ' volume-layers--library' : ''}`} id="volume-layers-panel" aria-label="Scène — objets et émetteurs">
      <header className="volume-layers__header">
        <div>
          <h2>Effets</h2>
          <p>{scene.emitters.length}/{scene.maxEmitters} objets</p>
        </div>
        <button
          type="button"
          className="text-button"
          aria-expanded={true}
          aria-controls="volume-layers-panel"
          onClick={() => setOpen(false)}
        >
          Masquer
        </button>
      </header>

      {onApplyEffect && (
        <VolumeEffectLibrary activeId={activeEffectId} onApply={applyLibraryEntry} />
      )}

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        multiple
        aria-label="Importer des fichiers d’émetteur"
        accept=".glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.avif"
        onChange={handleFiles}
      />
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
        onChange={handleFiles}
      />

      <div className="volume-layers__add" role="group" aria-label="Ajouter à la scène">
        <button type="button" className="primary-button" disabled={full} onClick={onAddGroundFlame} data-tip="Disque d’émission au sol">
          + Flamme
        </button>
        <details
          ref={objectMenuRef}
          className="volume-layers__more volume-layers__object-menu"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !event.currentTarget.open) return;
            event.preventDefault();
            event.currentTarget.open = false;
            objectMenuSummaryRef.current?.focus();
          }}
        >
          <summary
            ref={objectMenuSummaryRef}
            className="secondary-button"
            aria-disabled={full ? 'true' : undefined}
            tabIndex={full ? -1 : 0}
            onClick={(event) => {
              if (full) event.preventDefault();
            }}
          >
            <span>+ Objet</span>
            <span aria-hidden="true">⌄</span>
          </summary>
          <div className="volume-layers__object-menu-panel">
            <button
              type="button"
              className="secondary-button"
              onClick={() => runObjectAction(() => fileInputRef.current?.click())}
            >
              Importer GLB / GLTF…
            </button>
            <div className="volume-layers__primitives" role="group" aria-label="Primitives 3D">
              {PRIMITIVES.map((item) => (
                <button
                  key={item.shape}
                  type="button"
                  className="text-button"
                  onClick={() => runObjectAction(() => onAddPrimitive(item.shape))}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="volume-layers__object-menu-secondary" role="group" aria-label="Autres sources d’objet">
              <button type="button" className="text-button" onClick={() => runObjectAction(onAddTeapot)} data-tip="Fixture de régression">
                Théière test
              </button>
              <button type="button" className="text-button" onClick={() => runObjectAction(() => directoryInputRef.current?.click())}>
                Importer un dossier…
              </button>
            </div>
          </div>
        </details>
      </div>

      <div className="emitter-instance-list" aria-label="Objets et émetteurs actifs">
        {scene.emitters.map((item) => {
          const burning = item.lifecycle === 'burning' || item.lifecycle === 'igniting';
          return (
            <article
              className="emitter-instance"
              data-selected={item.id === scene.selectedEmitterId}
              key={item.id}
            >
              <button className="emitter-instance__select" type="button" onClick={() => onSelect(item.id)}>
                <span className="emitter-instance__index">{item.slot + 1}</span>
                <span>
                  <strong>{item.model.name}</strong>
                  <small>{item.allocatedSampleCount.toLocaleString('fr-FR')} pts</small>
                </span>
                <span className="lifecycle-badge" data-state={item.lifecycle}>
                  {LIFECYCLE_LABELS[item.lifecycle]}
                </span>
              </button>
              <div className="emitter-instance__actions">
                <button
                  type="button"
                  data-tip={burning ? 'Couper la source VFX' : 'Allumer'}
                  aria-label={burning ? 'Couper la source VFX' : 'Allumer'}
                  onClick={() => (burning ? onExtinguish(item.id) : onIgnite(item.id))}
                >
                  <PanelIcon name={burning ? 'flame-off' : 'flame'} size={12} />
                  <span className="visually-hidden">{burning ? 'Couper la source VFX' : 'Allumer'}</span>
                </button>
                <button
                  type="button"
                  disabled={full}
                  data-tip="Dupliquer"
                  aria-label="Dupliquer"
                  onClick={() => onDuplicate(item.id)}
                >
                  <PanelIcon name="copy" size={12} />
                  <span className="visually-hidden">Dupliquer</span>
                </button>
                <button
                  type="button"
                  className="remove-button"
                  data-tip="Retirer"
                  aria-label="Retirer"
                  onClick={() => onRemove(item.id)}
                >
                  <PanelIcon name="trash" size={12} />
                  <span className="visually-hidden">Retirer</span>
                </button>
              </div>
            </article>
          );
        })}
        {scene.emitters.length === 0 && (
          <p className="empty-state">Choisissez un effet, ou + Flamme.</p>
        )}
      </div>

      <footer
        className="sample-budget volume-layers__budget"
        data-over={scene.requestedSamples > scene.sampleCapacity}
        data-tip={`${scene.requestedSamples.toLocaleString('fr-FR')} points demandés · allocation déterministe par remplissage équitable · même accumulateur atomique pour tous les émetteurs.`}
      >
        <div>
          <span>Budget GPU partagé</span>
          <strong>
            {scene.allocatedSamples.toLocaleString('fr-FR')} / {scene.sampleCapacity.toLocaleString('fr-FR')}
          </strong>
        </div>
        <progress max={1} value={Math.min(1, scene.sampleCapacity > 0 ? scene.allocatedSamples / scene.sampleCapacity : 0)} />
        <small className="visually-hidden">
          {scene.requestedSamples.toLocaleString('fr-FR')} points demandés · allocation déterministe par remplissage équitable ·
          même accumulateur atomique pour tous les émetteurs.
        </small>
      </footer>
      {scene.warnings.map((warning) => <p className="emitter-warning" key={warning}>{warning}</p>)}
    </aside>
  );
}
