import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { ReactivePropId } from '../core/sim/reactiveProps.ts';
import type { FloorMode } from './usePourInput.ts';

type Workshop = NonNullable<FlameEngine['workshop']>;

const PROPS: readonly { id: Exclude<ReactivePropId, 'bidon'>; label: string; hint: string }[] = [
  { id: 'cloche', label: 'Cloche', hint: 'Étouffe le feu ; la soulever le fait repartir d’un coup.' },
  { id: 'plaque', label: 'Plaque', hint: 'Acier qui rougit là où la flamme la lèche, puis refroidit lentement.' },
];

const heatLabel = (t: number) => t < 0.25 ? 'froide' : t < 0.5 ? 'rouge sombre' : t < 0.8 ? 'orange' : 'jaune';

/** Gasoline trail and reactive props. A floor mode (pour, put canisters) owns the left button while on. */
export function WorkshopPanel({ open, onClose, coreRef, ready, mode, onMode }: {
  open: boolean; onClose: () => void; coreRef: RefObject<FlameEngine | null>; ready: boolean; mode: FloorMode | null; onMode: (mode: FloorMode | null) => void;
}) {
  const [state, setState] = useState<Workshop | null>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
  useEffect(() => {
    const core = coreRef.current;
    if (!open || !ready || !core) return;
    let last = '';
    const read = () => {
      const next = core.workshop;
      if (!next) return;
      const key = JSON.stringify({ ...next, bidonHeat: Math.round(next.bidonHeat * 10), smother: Math.round(next.smother * 10), plateHeat: Math.round(next.plateHeat * 10) });
      if (key !== last) { last = key; setState(next); }
    };
    read();
    return core.onMetrics(read);
  }, [open, ready, coreRef]);
  // Three canisters stand: the click mode has nothing left to put down.
  const full = (state?.bidons ?? 0) >= 3;
  useEffect(() => { if (mode === 'bidon' && full) onMode(null); }, [mode, full, onMode]);
  if (!open) return null;
  const core = coreRef.current;
  const pouring = mode === 'pour', placing = mode === 'bidon';
  const bidons = state?.bidons ?? 0;
  const status = (id: Exclude<ReactivePropId, 'bidon'>) => {
    if (!state) return '';
    if (id === 'cloche') return state.cloche === 'present' ? (state.smother > 0.95 ? 'air épuisé' : `air ${Math.round((1 - state.smother) * 100)} %`) : '';
    return state.plaque === 'present' ? heatLabel(state.plateHeat) : '';
  };
  return <section id="workshop-panel" className="pyro-panel workshop-panel surface" aria-label="Atelier">
    <div className="inspector-heading"><strong>Atelier</strong>
      <button type="button" aria-label="Fermer l’atelier" onClick={onClose}>×</button>
    </div>
    <p className="pyro-caption">Traînée d’essence</p>
    <div className="workshop-row">
      <button type="button" className={`workshop-pour${pouring ? ' is-on' : ''}`} aria-pressed={pouring} disabled={!ready} onClick={() => onMode(pouring ? null : 'pour')}>
        {pouring ? 'Verser : glissez au sol' : 'Verser de l’essence'}
      </button>
      <button type="button" disabled={!ready || !state?.puddles} onClick={() => core?.clearFuelTrail?.()}>Effacer</button>
    </div>
    <p className="field-note" aria-live="polite">
      {state?.full ? 'Bidon vide : effacez pour verser à nouveau.' : state?.burning ? `${state.burning} flaques en feu.` : 'Versez dans la zone simulée : la traînée s’enflamme au contact des flammes, d’une étincelle, du lance-flammes ou d’une explosion, et le feu passe d’un trait à l’autre là où ils se touchent.'}
    </p>
    <p className="pyro-caption">Bidons sous pression · {bidons}/3{bidons ? ` · chauffe ${Math.round((state?.bidonHeat ?? 0) * 100)} %` : ''}</p>
    <div className="workshop-row workshop-row--three">
      <button type="button" className={`workshop-pour${placing ? ' is-on' : ''}`} aria-pressed={placing} disabled={!ready || (full && !placing)} onClick={() => onMode(placing ? null : 'bidon')}
        title="Cliquez au sol pour poser un bidon, par exemple au bout d’une traînée : un bidon qui éclate fait sauter ses voisins.">
        {placing ? 'Cliquez au sol' : 'Poser au clic'}
      </button>
      <button type="button" disabled={!ready || full} title="Pose un bidon à côté du feu" onClick={() => core?.setReactiveProp?.('bidon', true)}>Près du feu</button>
      <button type="button" disabled={!ready || !bidons} onClick={() => core?.setReactiveProp?.('bidon', false)}>Retirer</button>
    </div>
    <p className="pyro-caption">Objets près du feu</p>
    <div className="workshop-props">
      {PROPS.map(prop => {
        const on = state ? state[prop.id] !== 'absent' : false;
        const label = prop.id === 'cloche' && on ? 'Soulever la cloche' : on ? `Retirer ${prop.label.toLowerCase()}` : prop.label;
        return <button key={prop.id} type="button" aria-pressed={on} disabled={!ready || state?.cloche === 'lifting' && prop.id === 'cloche'} title={prop.hint}
          onClick={() => core?.setReactiveProp?.(prop.id, !on)}>
          <span className={`workshop-icon workshop-icon--${prop.id}`} aria-hidden="true" />
          <span>{label}<small>{status(prop.id) || prop.hint}</small></span>
        </button>;
      })}
    </div>
    <p className="field-note">Effets visuels stylisés : ni pression ni température réelles.</p>
  </section>;
}
