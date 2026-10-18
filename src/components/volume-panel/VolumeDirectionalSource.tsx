import { useId, useState } from 'react';
import type { VolumeEmitterSettings } from '../../types';
import { createDirectionalSource, DIRECTIONAL_SWEEP_METHOD, parseDirectionalSource } from '../../volume/directionalSource';
import type { DirectionalEmitterSource, DirectionalSourceSweep } from '../../volume/directionalSource';

const DIRECTIONS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const LABELS = ['Droite', 'Gauche', 'Haut', 'Bas', 'Avant', 'Arrière'];

/** Prescribed nozzle inflow attached to this emitter, with an independent direction sweep. */
export function VolumeDirectionalSource({ settings, disabled = false, onChange }: {
  settings: VolumeEmitterSettings;
  disabled?: boolean;
  onChange: (patch: Partial<VolumeEmitterSettings>) => void;
}) {
  const help = useId(), errorId = useId();
  const [error, setError] = useState('');
  const source = settings.directionalSource;
  const incompatible = Boolean(settings.floorFilmSource || settings.woodVfxSource);
  const commit = (next: DirectionalEmitterSource | undefined) => {
    if (disabled || incompatible) return;
    try { onChange({ directionalSource: parseDirectionalSource(next) }); setError(''); }
    catch { setError('Valeur hors limites. Les réglages précédents sont conservés.'); }
  };
  const patch = (change: Partial<DirectionalEmitterSource>) => { if (source) commit({ ...source, ...change }); };
  const sweepPatch = (change: Partial<DirectionalSourceSweep>) => {
    if (source?.sweep) patch({ sweep: { ...source.sweep, ...change } });
  };
  const number = (label: string, key: 'radius' | 'length' | 'speed', min: number, max: number) => source && (
    <label className="select-row" key={key}><span>{label}</span>
      <input type="number" min={min} max={max} step={.05} value={source[key]} aria-describedby={errorId}
        onChange={event => patch({ [key]: event.currentTarget.valueAsNumber })} />
    </label>
  );
  return <fieldset className="directional-source" disabled={disabled} aria-describedby={help}>
    <legend>Jet directionnel</legend>
    <label className="select-row"><span>Source directionnelle</span>
      <input type="checkbox" checked={Boolean(source)} disabled={incompatible}
        onChange={event => commit(event.currentTarget.checked ? createDirectionalSource() : undefined)} />
    </label>
    <p id={help} className="control-note control-note--compact">{incompatible
      ? 'Le film de sol et le bois ont leur propre source. Ajoutez un autre émetteur pour créer un jet.'
      : 'La direction suit la pose de l’émetteur. Le balayage suit le temps simulé ; la pause le suspend.'}</p>
    {source && <>
      <label className="select-row"><span>Direction locale</span><select
        value={DIRECTIONS.findIndex(axis => axis.every((v, k) => Math.abs(v - source.directionLocal[k]) < 1e-6))}
        onChange={event => patch({ directionLocal: [...DIRECTIONS[Number(event.currentTarget.value)]] })}>
        <option value={-1} disabled>Direction de la scène</option>
        {LABELS.map((label, k) => <option key={label} value={k}>{label}</option>)}
      </select></label>
      <div className="directional-source-origin" role="group" aria-label="Origine locale du jet">
        {['X', 'Y', 'Z'].map((axis, k) => <label key={axis}><span>{axis}</span>
          <input type="number" value={source.originLocal[k]} min={-10000} max={10000} step={.1}
            aria-label={`Origine locale ${axis} du jet`} aria-describedby={errorId} onChange={event => {
              const originLocal: [number, number, number] = [...source.originLocal];
              originLocal[k] = event.currentTarget.valueAsNumber; patch({ originLocal });
            }} />
        </label>)}
      </div>
      {number('Rayon (m)', 'radius', .1, 4)}
      {number('Longueur (m)', 'length', .05, 4)}
      {number('Vitesse (m/s)', 'speed', 0, 20)}
      <label className="select-row"><span>Balayage animé</span><input type="checkbox" checked={Boolean(source.sweep)}
        onChange={event => patch({ sweep: event.currentTarget.checked ? {
          method: DIRECTIONAL_SWEEP_METHOD, axisLocal: Math.abs(source.directionLocal[1]) < .9 ? [0, 1, 0] : [0, 0, 1],
          amplitudeRadians: Math.PI / 6, periodSeconds: 4, startsAt: 0,
        } : null })} /></label>
      {source.sweep && <>
        <label className="select-row"><span>Axe du balayage</span><select
          value={['X', 'Y', 'Z'].findIndex((_, k) => Math.abs(source.sweep!.axisLocal[k] - 1) < 1e-6)}
          onChange={event => {
            const axisLocal: [number, number, number] = [0, 0, 0]; axisLocal[Number(event.currentTarget.value)] = 1;
            sweepPatch({ axisLocal });
          }}>
          <option value={-1} disabled>Axe de la scène</option>
          {['X', 'Y', 'Z'].map((axis, k) => <option key={axis} value={k}>{axis}</option>)}
        </select></label>
        <label className="select-row"><span>Amplitude (°)</span><input type="number" min={0} max={90} step={1}
          value={Number((source.sweep.amplitudeRadians * 180 / Math.PI).toFixed(4))} aria-describedby={errorId}
          onChange={event => sweepPatch({ amplitudeRadians: event.currentTarget.valueAsNumber * Math.PI / 180 })} /></label>
        <label className="select-row"><span>Période (s)</span><input type="number" min={.1} max={120} step={.1}
          value={source.sweep.periodSeconds} aria-describedby={errorId} onChange={event => sweepPatch({ periodSeconds: event.currentTarget.valueAsNumber })} /></label>
        <label className="select-row"><span>Début (s simulées)</span><input type="number" min={0} max={86400} step={.1}
          value={source.sweep.startsAt} aria-describedby={errorId} onChange={event => sweepPatch({ startsAt: event.currentTarget.valueAsNumber })} /></label>
      </>}
      <p className="control-note control-note--compact">Débit, densité et température règlent l’injection. Le balayage oriente le jet sans déplacer l’objet.</p>
    </>}
    <p id={errorId} role="status" className="control-note control-note--compact">{error}</p>
  </fieldset>;
}
