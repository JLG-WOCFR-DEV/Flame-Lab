import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { VolumeCameraPose, VolumeControls, VolumeEmitterSceneInfo } from '../../types';
import type { SourceRecipeId } from '../../workbench/sourceRecipes';
import type { SceneLibraryId } from '../../workbench/sceneLibrary';
import type { SceneLibraryPreparation } from '../../workbench/sceneLibraryPreparation';
import { emitterSourcePresentation } from '../../workbench/emitterSourcePresentation';
import { PanelIcon } from '../ControlPrimitives';
import { VolumeLibraryPanel } from './VolumeLibraryPanel';
import type { EffectLibraryEntry } from '../../workbench/effectLibrary';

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
  initiallyCollapsed?:boolean;
  scene: VolumeEmitterSceneInfo;
  audienceMode?: 'creation' | 'lab';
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
  onApplyReference?: (entry: EffectLibraryEntry, controls: VolumeControls) => Promise<boolean>;
  onApplyFrame?: (frame: Omit<VolumeCameraPose, 'freeFly'>, recipeId?: string) => void;
  busy?: boolean;
  emissionEnabled?: boolean;
  onApplyScene?: (id: SceneLibraryId, preparation?: SceneLibraryPreparation) => Promise<boolean>;
  onApplySourceRecipe?: (id: SourceRecipeId) => Promise<boolean>;
  onStartSourceRecipe?: () => void;
  onStartScene?: () => void;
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
  initiallyCollapsed=false,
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
  onApplyReference,
  onApplyFrame,
  busy = false,
  emissionEnabled = true,
  onApplyScene,
  onApplySourceRecipe,
  onStartSourceRecipe,
  onStartScene,
}: VolumeEmitterLayersProps) {
  const [open, setOpen] = useState(()=>initiallyCollapsed?false:loadOpen());
  const panelToggleRef = useRef<HTMLButtonElement | null>(null);
  const focusPanelToggleRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const directoryInputRef = useRef<HTMLInputElement | null>(null);
  const objectMenuRef = useRef<HTMLDetailsElement | null>(null);
  const objectMenuSummaryRef = useRef<HTMLElement | null>(null);
  const full = busy || scene.emitters.length >= scene.maxEmitters;

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYERS_OPEN_KEY, open ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (focusPanelToggleRef.current) {
      panelToggleRef.current?.focus({ preventScroll: true });
      focusPanelToggleRef.current = false;
    }
  }, [open]);

  const togglePanel = (nextOpen: boolean) => {
    focusPanelToggleRef.current = true;
    setOpen(nextOpen);
  };

  const startSourceRecipe = () => {
    if (busy || !onStartSourceRecipe) return;
    onStartSourceRecipe();
    togglePanel(false);
  };

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = '';
    if (objectMenuRef.current) objectMenuRef.current.open = false;
    if (!busy && files.length > 0) onImportFiles(files);
  };

  const runObjectAction = (action: () => void) => {
    if (busy) return;
    if (objectMenuRef.current) objectMenuRef.current.open = false;
    action();
  };

  if (!open) {
    return (
      <aside className="volume-layers volume-layers--collapsed">
        <button
          type="button"
          ref={panelToggleRef}
          className="volume-layers__chip"
          aria-expanded={false}
          aria-controls="volume-layers-panel"
          aria-label={`Afficher la bibliothèque, ${scene.emitters.length} sur ${scene.maxEmitters}`}
          data-tip="Afficher la bibliothèque"
          onClick={() => togglePanel(true)}
        >
          <PanelIcon name="flame" size={14} />
          <span>Bibliothèque</span>
          <small>{scene.emitters.length}/{scene.maxEmitters}</small>
        </button>
      </aside>
    );
  }

  return (
    <aside className={`volume-layers${onApplyEffect ? ' volume-layers--library' : ''}`} id="volume-layers-panel" aria-label="Scène — objets et émetteurs">
      <header className="volume-layers__header">
        <div>
          <h2>Bibliothèque</h2>
          <p>{scene.emitters.length}/{scene.maxEmitters} objets</p>
        </div>
        <button
          type="button"
          className="text-button"
          ref={panelToggleRef}
          aria-expanded={true}
          aria-controls="volume-layers-panel"
          onClick={() => togglePanel(false)}
        >
          Masquer
        </button>
      </header>

      {onApplyEffect && <VolumeLibraryPanel scene={scene} busy={busy}
        emissionEnabled={emissionEnabled} onExtinguish={onExtinguish}
        onApplyEffect={onApplyEffect} onApplyReference={onApplyReference} onApplyFrame={onApplyFrame} onAddGroundFlame={onAddGroundFlame}
        onApplyScene={onApplyScene} onStartScene={onStartScene}
        onApplySourceRecipe={onApplySourceRecipe} onStartSourceRecipe={onStartSourceRecipe ? startSourceRecipe : undefined} />}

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
          const source = emitterSourcePresentation(item);
          const burning = source.burning;
          return (
            <article
              className="emitter-instance"
              data-selected={item.id === scene.selectedEmitterId}
              key={item.id}
            >
              <button className="emitter-instance__select" type="button" disabled={busy} onClick={() => onSelect(item.id)}>
                <span className="emitter-instance__index">{item.slot + 1}</span>
                <span>
                  <strong>{item.model.name}</strong>
                  <small>{source.meta}</small>
                </span>
                <span className="lifecycle-badge" data-state={source.state}>
                  {source.label}
                </span>
              </button>
              <div className="emitter-instance__actions">
                <button
                  type="button"
                  data-tip={source.action}
                  aria-label={source.action}
                  disabled={busy || source.ignitionUnavailable}
                  onClick={() => (burning ? onExtinguish(item.id) : onIgnite(item.id))}
                >
                  <PanelIcon name={burning ? 'flame-off' : 'flame'} size={12} />
                  <span className="visually-hidden">{source.action}</span>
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
                  disabled={busy}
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
