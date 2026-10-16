import type { VolumeCameraPose, VolumeEmitterSceneInfo } from '../../types';
import type { SceneLibraryPreparation } from '../../workbench/sceneLibraryPreparation';
import { VolumeFloorFilmPreparation } from './VolumeFloorFilmPreparation';
import { sceneLibraryViews } from '../../workbench/sceneLibraryViews';
import {
  SCENE_LIBRARY, activeSceneLibraryEntry, sceneLibraryPhase,
  sceneLibraryEmitterId,
  type SceneLibraryId,
} from '../../workbench/sceneLibrary';

export function VolumeSceneLibrary({ disabled, onApply }: {
  disabled: boolean; onApply: (id: SceneLibraryId) => void;
}) {
  return (
    <section className="volume-scene-library" aria-label="Scènes guidées" aria-busy={disabled}>
      <p className="volume-fx-library__lede">Un décor, un cadrage et un allumage. La scène actuelle sera remplacée ; Annuler la restaure.</p>
      <div className="volume-scene-library__list">
        {SCENE_LIBRARY.map((entry) => (
          <button key={entry.id} type="button" className="volume-scene-library__entry" disabled={disabled}
            onClick={() => onApply(entry.id)}>
            <span><strong>{entry.label}</strong><small>VFX</small></span>
            <span>{entry.description}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const PHASE_LABELS = { ready: 'Prête à allumer', igniting: 'Allumage', burning: 'Émission active', decay: 'Sources en décroissance', embers: 'Braises', finished: 'Sources coupées' } as const;

export function VolumeSceneGuide({ scene, disabled, emissionEnabled, onStart, onReplay, onCut, onApplyFrame }: {
  scene: VolumeEmitterSceneInfo; disabled: boolean; onStart: () => void;
  emissionEnabled: boolean; onCut: (emitterId: string) => void;
  onReplay: (id: SceneLibraryId, preparation?: SceneLibraryPreparation) => void;
  onApplyFrame?: (frame: Omit<VolumeCameraPose, 'freeFly'>) => void;
}) {
  const entry = activeSceneLibraryEntry(scene);
  if (!entry) return null;
  const phase = sceneLibraryPhase(scene, entry);
  const emitter = scene.emitters.find((item) => item.id === sceneLibraryEmitterId(entry.id, entry.assetVersion));
  const film = Boolean(emitter?.settings.floorFilmSource);
  const wood = Boolean(emitter?.settings.woodVfxSource);
  const unavailable = (film && emitter?.floorFilmSourceState === 'unavailable')
    || (wood && emitter?.woodVfxPhase === 'unavailable');
  const active = phase === 'burning' || phase === 'igniting';
  const cutTime = (emitter?.settings.extinguishAt ?? entry.duration).toLocaleString('fr-FR');
  return (
    <section className="volume-scene-guide" aria-label={`Parcours ${entry.label}`}>
      <div className="volume-scene-guide__title"><strong>{entry.label}</strong><small>VFX</small></div>
      <p role="status">{unavailable ? wood ? 'Bois indisponible · Repréparer pour reprendre' : 'Film indisponible dans ce runtime'
        : active && !emissionEnabled ? 'Injection suspendue'
          : wood && active ? 'Chauffe progressive'
            : wood && phase === 'finished' ? emitter?.woodVfxPhase === 'spent' ? 'Bois refroidi' : 'Chauffe arrêtée'
          : film && phase === 'burning' ? 'Front local actif'
            : film && phase === 'finished' ? 'Front arrêté' : PHASE_LABELS[phase]}</p>
      <p>{wood ? phase === 'ready'
        ? 'La première bûche s’allume, puis les suivantes. Le bois noircit et laisse des braises.'
        : 'Pause fige la séquence. Arrêter la chauffe conserve la réserve restante ; les braises refroidissent.'
        : film ? phase === 'ready'
        ? 'L’allumage chauffe localement la nappe. Le front avance avec le temps simulé et utilise le stock restant.'
        : 'Pause fige le front. Le stock ne se recharge pas ; le panache continue de se dissiper après le passage du feu.'
        : phase === 'ready'
        ? `L’allumage démarre la timeline. Coupure des sources prévue à ${cutTime} s simulées.`
        : 'Pause fige le temps simulé. Après la coupure, le panache continue de se dissiper.'}</p>
      {wood && !unavailable && <p>Réserve VFX {Math.round((emitter?.woodVfxStockFraction ?? 0) * 100)} %</p>}
      {film && !unavailable && emitter?.floorFilmStockFraction !== undefined
        && <p>Réserve VFX {Math.round(emitter.floorFilmStockFraction * 100)} %</p>}
      <div className="volume-scene-guide__actions">
        {phase === 'ready' && <button type="button" className="primary-button" disabled={disabled || unavailable} onClick={onStart}>{entry.sourceLabel}</button>}
        {active && <button type="button" className="secondary-button" disabled={disabled} onClick={() => onCut(sceneLibraryEmitterId(entry.id))}>{wood ? 'Arrêter la chauffe' : film ? 'Arrêter le front' : 'Couper les sources'}</button>}
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => onReplay(entry.id,
          film ? { floorFilmSource: emitter?.settings.floorFilmSource } : undefined)}>Repréparer</button>
      </div>
      {onApplyFrame && <div className="volume-scene-guide__actions" role="group" aria-label={`Cadrages ${entry.label}`}>
        {sceneLibraryViews(entry).map(view => <button key={view.label} type="button" className="secondary-button"
          disabled={disabled} aria-label={`Cadrage ${view.label} — ${entry.label}`}
          onClick={() => { if (!disabled) onApplyFrame(view); }}>{view.label}</button>)}
      </div>}
      {entry.id === 'nappe' && emitter?.settings.floorFilmSource && <>
        <VolumeFloorFilmPreparation key={JSON.stringify(emitter.settings.floorFilmSource)} source={emitter.settings.floorFilmSource}
          disabled={disabled} onPrepare={preparation => onReplay(entry.id, preparation)} />
        <p>La nappe reste fixe au sol. Transformer le décor ne déplace ni ne redimensionne son stock.</p>
      </>}
      <details><summary>Ce qui est simulé</summary><p>{entry.id === 'nappe' && !film
        ? 'Ancienne recette : source uniforme de surface. Repréparer charge la nappe à stock fini.'
        : entry.id === 'bois' && !wood ? 'Ancienne recette : source uniforme. Repréparer charge la séquence de bois à réserve finie.'
        : entry.limitation} La fin d’émission ne prouve pas une extinction physique.</p>
        {film && <p>La réserve compare le stock partagé dans cette empreinte au dépôt initial, avec un maximum de 100 %. Les dépôts ajoutés et nappes superposées partagent le même champ.</p>}
      </details>
    </section>
  );
}
