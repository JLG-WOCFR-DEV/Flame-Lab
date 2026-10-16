import { useRef, useState } from 'react';
import type { VolumeCameraPose, VolumeControls, VolumeEmitterSceneInfo } from '../../types';
import { resolveEffectLibraryControls, type EffectLibraryEntry } from '../../workbench/effectLibrary';
import { EFFECT_LIBRARY_FRAMES } from '../../workbench/effectLibraryFrames';
import { EFFECT_RECIPE_FRAMING } from '../../workbench/effectRecipeFraming';
import { SOURCE_RECIPES, sourceRecipeEmitterId, type SourceRecipeId } from '../../workbench/sourceRecipes';
import type { SceneLibraryId } from '../../workbench/sceneLibrary';
import type { SceneLibraryPreparation } from '../../workbench/sceneLibraryPreparation';
import { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } from '../volumeControlConfig';
import { VolumeEffectLibrary } from './VolumeEffectLibrary';
import { VolumeSceneGuide, VolumeSceneLibrary } from './VolumeSceneLibrary';

const BASES = { default: DEFAULT_VOLUME_CONTROLS, torche: VOLUME_PRESETS.Torche, fumee: VOLUME_PRESETS.Fumée } as const;
function initialLibraryOpen(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 1100px)').matches;
}

export function VolumeLibraryPanel({ scene, busy, emissionEnabled, onExtinguish, onApplyEffect, onApplyReference, onApplyFrame, onAddGroundFlame, onApplyScene, onStartScene, onApplySourceRecipe, onStartSourceRecipe }: {
  scene: VolumeEmitterSceneInfo; busy: boolean;
  emissionEnabled: boolean; onExtinguish: (emitterId: string) => void;
  onApplyEffect: (controls: VolumeControls) => void;
  onApplyReference?: (entry: EffectLibraryEntry, controls: VolumeControls) => Promise<boolean>;
  onApplyFrame?: (frame: Omit<VolumeCameraPose, 'freeFly'>, recipeId?: string) => void;
  onAddGroundFlame: () => void;
  onApplyScene?: (id: SceneLibraryId, preparation?: SceneLibraryPreparation) => Promise<boolean>;
  onApplySourceRecipe?: (id: SourceRecipeId) => Promise<boolean>;
  onStartSourceRecipe?: () => void;
  onStartScene?: () => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(initialLibraryOpen);
  const [libraryKind, setLibraryKind] = useState<'effects' | 'scenes' | 'sources'>('effects');
  const [activeEffectId, setActiveEffectId] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeLibrary = () => {
    setLibraryOpen(false);
    toggleRef.current?.focus({ preventScroll: true });
    toggleRef.current?.closest('.volume-layers')?.scrollTo({ top: 0 });
  };
  const applyEffect = async (entry: EffectLibraryEntry) => {
    if (busy) return;
    if (EFFECT_RECIPE_FRAMING[entry.id]?.reference && onApplyReference) {
      if (await onApplyReference(entry, resolveEffectLibraryControls(entry, BASES))) {
        setActiveEffectId(entry.id); closeLibrary();
      }
      return;
    }
    setActiveEffectId(entry.id);
    closeLibrary();
    onApplyEffect(resolveEffectLibraryControls(entry, BASES));
    const frame = EFFECT_LIBRARY_FRAMES[entry.id];
    if (frame) onApplyFrame?.(frame, `effect:${entry.id}`);
    if (scene.emitters.length === 0 && entry.spawn === 'ground-flame') onAddGroundFlame();
  };
  const applyScene = async (id: SceneLibraryId, preparation?: SceneLibraryPreparation) => {
    if (busy || !onApplyScene) return;
    if (await onApplyScene(id, preparation)) { setActiveEffectId(null); closeLibrary(); }
  };
  const activeRecipe = SOURCE_RECIPES.find(recipe => scene.emitters.some(emitter => emitter.id === sourceRecipeEmitterId(recipe.id)));
  const applySourceRecipe = async (id: SourceRecipeId) => {
    if (busy || !onApplySourceRecipe) return;
    if (await onApplySourceRecipe(id)) { setActiveEffectId(null); closeLibrary(); }
  };
  return <>
    <button ref={toggleRef} type="button" className="text-button volume-fx-library-toggle"
      aria-expanded={libraryOpen} aria-controls="volume-effect-library" onClick={() => setLibraryOpen((value) => !value)}>
      {libraryOpen ? 'Replier la bibliothèque' : 'Ouvrir la bibliothèque'}
    </button>
    <div id="volume-effect-library">
      {libraryOpen && <>
        {(onApplyScene || onApplySourceRecipe) && <fieldset className="volume-library-kind">
          <legend className="visually-hidden">Type de bibliothèque</legend>
          {([['effects', 'Effets'], ['scenes', 'Scènes'], ['sources', 'Sources']] as const).map(([value, label]) => (
            <label key={value} data-active={libraryKind === value}>
              <input type="radio" name="volume-library-kind" checked={libraryKind === value}
                onChange={() => setLibraryKind(value)} />{label}
            </label>
          ))}
        </fieldset>}
        {libraryKind === 'effects'
          ? <VolumeEffectLibrary activeId={activeEffectId} onApply={applyEffect} disabled={busy} />
          : libraryKind === 'scenes' ? <VolumeSceneLibrary disabled={busy} onApply={(id) => { void applyScene(id); }} />
          : <section className="volume-source-recipes" aria-label="Recettes de sources">
            <h3>Recettes de sources</h3>
            {SOURCE_RECIPES.map(recipe => <button key={recipe.id} type="button" disabled={busy || !onApplySourceRecipe}
              onClick={() => { void applySourceRecipe(recipe.id); }}><strong>{recipe.label}</strong><small>{recipe.description}</small></button>)}
          </section>}
      </>}
    </div>
    {activeRecipe && onStartSourceRecipe && <section className="volume-source-recipes" aria-label="Recette active">
      <strong>{activeRecipe.label}</strong><small>{activeRecipe.description}</small>
      <button type="button" disabled={busy} onClick={onStartSourceRecipe}>Lancer la recette</button>
      <button type="button" disabled={busy} onClick={() => { void applySourceRecipe(activeRecipe.id); }}>Recommencer la recette</button>
    </section>}
    {onApplyScene && onStartScene && <VolumeSceneGuide scene={scene} disabled={busy}
      emissionEnabled={emissionEnabled} onCut={onExtinguish}
      onApplyFrame={onApplyFrame}
      onStart={onStartScene} onReplay={(id, preparation) => { void applyScene(id, preparation); }} />}
  </>;
}
