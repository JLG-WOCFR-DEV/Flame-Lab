import { useId, useState } from 'react';
import type { VolumeFloorFilmSource } from '../../types';
import { sanitizeFloorFilmSource } from '../../interactions/floorFilmSource';
import { floorFilmIgnitionPlacement, type SceneLibraryPreparation } from '../../workbench/sceneLibraryPreparation';
import { Slider } from '../ControlPrimitives';

/** Keyed by applied author intent, so live stock updates never discard an editing draft. */
export function VolumeFloorFilmPreparation({ source, disabled, onPrepare }: {
  source: VolumeFloorFilmSource; disabled: boolean;
  onPrepare: (preparation: SceneLibraryPreparation) => void;
}) {
  const [draft, setDraft] = useState(() => sanitizeFloorFilmSource(source)!);
  const noteId = useId(), placementId = useId();
  const dirty = JSON.stringify(draft) !== JSON.stringify(source);
  const placement = floorFilmIgnitionPlacement(draft);
  const update = (patch: Partial<VolumeFloorFilmSource>) => setDraft(current => ({ ...current, ...patch }));
  return <details className="volume-film-preparation">
    <summary>Préparer la nappe</summary>
    <form onSubmit={event => { event.preventDefault(); if (!disabled) onPrepare({ floorFilmSource: sanitizeFloorFilmSource(draft) }); }}>
      <fieldset disabled={disabled} aria-describedby={noteId}>
        <legend className="visually-hidden">Réglages de la prochaine nappe</legend>
        <Slider label="Largeur de la nappe" value={draft.radiiXZ[0] * 2} min={Math.min(.5, source.radiiXZ[0] * 2)} max={Math.max(5, source.radiiXZ[0] * 2)} step={.1} digits={1} unit="u"
          onChange={value => update({ radiiXZ: [value / 2, draft.radiiXZ[1]] })} disabled={disabled} />
        <Slider label="Profondeur de la nappe" value={draft.radiiXZ[1] * 2} min={Math.min(.5, source.radiiXZ[1] * 2)} max={Math.max(4, source.radiiXZ[1] * 2)} step={.1} digits={1} unit="u"
          onChange={value => update({ radiiXZ: [draft.radiiXZ[0], value / 2] })} disabled={disabled} />
        <Slider label="Réserve initiale" value={draft.fuelAmount * 100} min={Math.min(10, source.fuelAmount * 100)} max={100} step={5} digits={source.fuelAmount * 100 < 10 ? 2 : 0} unit="%"
          onChange={value => update({ fuelAmount: value / 100 })} disabled={disabled} />
        <label className="volume-film-preparation__placement" htmlFor={placementId}>Point d’allumage
          <select id={placementId} value={placement} onChange={event => {
            if (event.target.value !== 'custom') update({ ignitionOffset: event.target.value === 'center' ? [0, 0] : [-.7, 0] });
          }}>
            <option value="edge">Un bord</option><option value="center">Au centre</option>
            {placement === 'custom' && <option value="custom">Point enregistré</option>}
          </select>
        </label>
        <Slider label="Rayon d’allumage" value={draft.ignitionRadius} min={.05} max={3} step={.01} digits={2} unit="u"
          onChange={value => update({ ignitionRadius: value })} disabled={disabled} />
        <p id={noteId}>Repart à froid et réinitialise le panache. Annuler restaure les réglages précédents.</p>
        {dirty && <p>Modifications non appliquées</p>}
        <div className="volume-scene-guide__actions">
          <button type="submit" className="secondary-button">Repréparer la nappe</button>
          {dirty && <button type="button" className="text-button" onClick={() => setDraft(sanitizeFloorFilmSource(source)!)}>Rétablir</button>}
        </div>
      </fieldset>
    </form>
  </details>;
}
