import type { ChangeEvent } from 'react';
import type { VolumeControls } from '../../types';
import { Slider } from '../ControlPrimitives';
import type { VolumeControlChange } from '../volumePanelShared';

export interface VolumeSolidsInspectorProps {
  controls: VolumeControls;
  onChange: VolumeControlChange;
}

/** Création collision essentials. Lab diagnostics stay on the Solides tab. */
export function VolumeSolidsInspector({
  controls,
  onChange,
}: VolumeSolidsInspectorProps) {
  const enabled = controls.collisionsEnabled;
  return (
    <section className="selection-inspector" aria-label="Inspecteur collision">
      <header className="selection-inspector__header">
        <div>
          <strong>Collision</strong>
          <small>{enabled ? 'Champ solide actif' : 'Inerte · fluide seul'}</small>
        </div>
      </header>
      <div className="selection-inspector__section">
        <p className="selection-inspector__description">
          Voxelisation statique par défaut. Pas des cut-cells conservatifs.
        </p>
        <label className="toggle-row">
          <span>Activer le champ solide</span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              onChange('collisionsEnabled', event.currentTarget.checked);
            }}
          />
        </label>
        <label className="select-row">
          <span>Géométrie utilisée</span>
          <select
            value={controls.collisionSourceMode}
            disabled={!enabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => {
              onChange(
                'collisionSourceMode',
                event.currentTarget.value as VolumeControls['collisionSourceMode'],
              );
            }}
          >
            <option value="all">Tous les meshes compatibles</option>
            <option value="combustible">Surfaces combustibles seulement</option>
            <option value="selected-emitter">Émetteur sélectionné seulement</option>
          </select>
        </label>
        <label className="select-row">
          <span>Remplissage</span>
          <select
            value={controls.collisionFillMode}
            disabled={!enabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => {
              onChange(
                'collisionFillMode',
                event.currentTarget.value as VolumeControls['collisionFillMode'],
              );
            }}
          >
            <option value="closed">Volume fermé + coque</option>
            <option value="shell">Coque uniquement</option>
          </select>
        </label>
        <div className="selection-inspector__sliders">
          <Slider
            label="Glissement tangentiel"
            value={controls.collisionSlip}
            min={0}
            max={1}
            step={0.05}
            disabled={!enabled}
            onChange={(value) => onChange('collisionSlip', value)}
          />
        </div>
        <label
          className="select-row"
          data-tip={
            controls.collisionMotionMode === 'selected-rigid'
              ? 'Warp rigide expérimental (un seul solide). Mesures : Solides · Labo.'
              : 'Statique : une transform de l’émetteur sélectionné reconstruit le champ.'
          }
        >
          <span>Mouvement du solide</span>
          <select
            value={controls.collisionMotionMode}
            disabled={!enabled}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => {
              onChange(
                'collisionMotionMode',
                event.currentTarget.value as VolumeControls['collisionMotionMode'],
              );
            }}
          >
            <option value="static">Statique · reconstruction après transform</option>
            <option value="selected-rigid">Rigide sélectionné · warp expérimental</option>
          </select>
        </label>
      </div>
    </section>
  );
}
