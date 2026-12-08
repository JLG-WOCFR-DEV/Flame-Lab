import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { ReactivePropId } from '../core/sim/reactiveProps.ts';

type Workshop = NonNullable<FlameEngine['workshop']>;

const PROPS: readonly { id: ReactivePropId; label: string; hint: string }[] = [
  { id: 'bidon', label: 'Bidon', hint: 'Chauffe près du feu, gonfle, puis éclate.' },
  { id: 'cloche', label: 'Cloche', hint: 'Étouffe le feu ; la soulever le fait repartir d’un coup.' },
  { id: 'plaque', label: 'Plaque', hint: 'Acier qui rougit à la chaleur, puis refroidit lentement.' },
];

const heatLabel = (t: number) => t < 0.25 ? 'froide' : t < 0.5 ? 'rouge sombre' : t < 0.8 ? 'orange' : 'jaune';

/** Gasoline trail and reactive props. Pouring owns the left drag while on. */
export function WorkshopPanel({ open, onClose, coreRef, ready, pouring, onPouring }: {
  open: boolean; onClose: () => void; coreRef: RefObject<FlameEngine | null>; ready: boolean; pouring: boolean; onPouring: (on: boolean) => void;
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
  if (!open) return null;
  const core = coreRef.current;
  const placed = (id: ReactivePropId) => state ? state[id] !== 'absent' : false;
  const status = (id: ReactivePropId) => {
    if (!state) return '';
    if (id === 'bidon') return state.bidon === 'burst' ? 'a éclaté' : state.bidon === 'present' ? `chauffe ${Math.round(state.bidonHeat * 100)} %` : '';
    if (id === 'cloche') return state.cloche === 'present' ? (state.smother > 0.95 ? 'air épuisé' : `air ${Math.round((1 - state.smother) * 100)} %`) : '';
    return state.plaque === 'present' ? heatLabel(state.plateHeat) : '';
  };
  return <section id="workshop-panel" className="pyro-panel workshop-panel surface" aria-label="Atelier">
    <div className="inspector-heading"><strong>Atelier</strong>
      <button type="button" aria-label="Fermer l’atelier" onClick={onClose}>×</button>
    </div>
    <p className="pyro-caption">Traînée d’essence</p>
    <div className="workshop-row">
      <button type="button" className={`workshop-pour${pouring ? ' is-on' : ''}`} aria-pressed={pouring} disabled={!ready} onClick={() => onPouring(!pouring)}>
        {pouring ? 'Verser : glissez au sol' : 'Verser de l’essence'}
      </button>
      <button type="button" disabled={!ready || !state?.puddles} onClick={() => core?.clearFuelTrail?.()}>Effacer</button>
    </div>
    <p className="field-note" aria-live="polite">
      {state?.full ? 'Bidon vide : effacez pour verser à nouveau.' : state?.burning ? `${state.burning} flaques en feu.` : 'Versez près du feu, dans la zone simulée : la traînée s’y enflamme au contact des flammes, d’une étincelle, du lance-flammes ou d’une explosion.'}
    </p>
    <p className="pyro-caption">Objets près du feu</p>
    <div className="workshop-props">
      {PROPS.map(prop => {
        const on = placed(prop.id);
        const burst = prop.id === 'bidon' && state?.bidon === 'burst';
        const label = prop.id === 'cloche' && on ? 'Soulever la cloche' : burst ? 'Remettre un bidon' : on ? `Retirer ${prop.label.toLowerCase()}` : prop.label;
        return <button key={prop.id} type="button" aria-pressed={on && !burst} disabled={!ready || state?.cloche === 'lifting' && prop.id === 'cloche'} title={prop.hint}
          onClick={() => { if (burst) { core?.setReactiveProp?.('bidon', false); core?.setReactiveProp?.('bidon', true); } else core?.setReactiveProp?.(prop.id, !on); }}>
          <span className={`workshop-icon workshop-icon--${prop.id}`} aria-hidden="true" />
          <span>{label}<small>{status(prop.id) || prop.hint}</small></span>
        </button>;
      })}
    </div>
    <p className="field-note">Effets visuels stylisés : ni pression ni température réelles.</p>
  </section>;
}
