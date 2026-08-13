import type { VolumeControls, VolumeDebugView } from '../types';

/** Native debug-view select kept outside DialKit (Labo · Rendu). */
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
  );
}
