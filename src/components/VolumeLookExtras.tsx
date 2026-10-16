import type { VolumeControls, VolumeDebugView } from '../types';

/** Native output-curve and diagnostic selects in the Expert rendering panel. */
export function VolumeLookExtras({
  controls,
  onChange,
}: {
  controls: VolumeControls;
  onChange: <Key extends keyof VolumeControls>(
    key: Key,
    value: VolumeControls[Key],
  ) => void;
}) {
  return (
    <>
      <label className="select-row">
        <span>Rendu des couleurs</span>
        <select aria-label="Rendu des couleurs" value={controls.toneMapper}
          disabled={controls.debugView !== 'beauty'}
          onChange={event => onChange('toneMapper', event.currentTarget.value === 'agx' ? 'agx' : 'aces')}>
          <option value="aces">ACES · historique</option>
          <option value="agx">AgX · hautes lumières douces</option>
        </select>
      </label>
      <label className="select-row">
        <span>Vue de debug</span>
        <select
          value={controls.debugView}
          onChange={(event) =>
            onChange('debugView', event.currentTarget.value as VolumeDebugView)
          }
        >
          <option value="beauty">Rendu final</option>
          <option value="density">Densité de fumée</option>
          <option value="temperature">Température</option>
          <option value="velocity">Vitesse</option>
          <option value="pressure">Pression</option>
          <option value="solid">Occupation solide</option>
          <option value="solid-aperture">Ouverture des faces</option>
        </select>
      </label>
    </>
  );
}
