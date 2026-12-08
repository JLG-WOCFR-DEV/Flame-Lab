import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FieldView } from '../core/engine/FlameEngine.ts';
import { Icon } from './Icon.tsx';

/** What each field view shows, its palette and how to read it. */
export const FIELD_VIEWS: readonly { id: FieldView; label: string; hint: string; gradient: string; low: string; high: string }[] = [
  { id: 0, label: 'Rendu', hint: 'La flamme telle qu’elle est rendue.', gradient: 'linear-gradient(90deg,#3a1205,#ff7a1a,#ffe2a8)', low: '', high: '' },
  { id: 1, label: 'Chaleur', hint: 'Température relative du gaz.', gradient: 'linear-gradient(90deg,#1430ff,#1ad973,#ff3a0a)', low: 'froid', high: 'chaud' },
  { id: 2, label: 'Fumée', hint: 'Densité de suie : ce qui noircit et masque la flamme.', gradient: 'linear-gradient(90deg,#1b2228,#b3e6ff)', low: 'clair', high: 'dense' },
  { id: 3, label: 'Combustible', hint: 'Gaz combustible pas encore brûlé.', gradient: 'linear-gradient(90deg,#10240c,#73ff4d)', low: 'peu', high: 'beaucoup' },
  { id: 4, label: 'Combustion', hint: 'Où la réaction a lieu : le front de flamme.', gradient: 'linear-gradient(90deg,#4a1d00,#ff8c1a,#ffffc0)', low: 'faible', high: 'vive' },
  { id: 5, label: 'Vent et courants', hint: 'Vitesse de l’air : tirage de la flamme, vent, jets.', gradient: 'linear-gradient(90deg,#1430ff,#1ad973,#ff3a0a)', low: 'lent', high: 'rapide' },
  { id: 6, label: 'Tourbillons', hint: 'Rotation de l’air (vorticité) : ce qui fait vaciller la flamme.', gradient: 'linear-gradient(90deg,#3a1a80,#8c40ff,#ffd9ff)', low: 'calme', high: 'tourbillon' },
  { id: 7, label: 'Pression', hint: 'Surpression et dépression qui poussent l’air.', gradient: 'linear-gradient(90deg,#2699ff,#1b1d22,#ff5a1a)', low: 'dépression', high: 'surpression' },
];

const SCALES = [0.25, 0.5, 1, 2, 4] as const;

export function FieldViews({ field, scale, onField, onScale, disabled }: {
  field: FieldView; scale: number; onField: (field: FieldView) => void; onScale: (scale: number) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeOutside = useEffectEvent(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) closeOutside();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  const active = FIELD_VIEWS[field];
  return <div className="field-views" ref={container} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" className="field-trigger surface" aria-expanded={open} aria-controls="field-views-panel"
      title="Voir la chaleur, le vent, la pression…" aria-label={`Vues physiques : ${active.label}`} disabled={disabled} onClick={() => setOpen(!open)}>
      <Icon name="layers" size={16} /><span>Vues</span>{field !== 0 && <i className="field-dot" style={{ background: active.gradient }} aria-hidden="true" />}
    </button>
    <section id="field-views-panel" className="field-views-panel surface" aria-label="Vues physiques" hidden={!open}>
      <div className="inspector-heading"><strong>Voir dans la flamme</strong>
        <button type="button" aria-label="Fermer les vues" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button>
      </div>
      <div className="field-grid" role="radiogroup" aria-label="Champ affiché">
        {FIELD_VIEWS.map(view => <button key={view.id} type="button" role="radio" aria-checked={field === view.id} disabled={disabled}
          title={view.hint} onClick={() => onField(view.id)}>
          <span className="field-swatch" style={{ background: view.gradient }} aria-hidden="true" />
          <span className="field-label">{view.label}</span>
          <small>{view.hint}</small>
        </button>)}
      </div>
      <div className="field-scale" role="group" aria-label="Contraste du champ">
        <span>Contraste</span>
        {SCALES.map(value => <button key={value} type="button" aria-pressed={scale === value} disabled={disabled || field === 0}
          onClick={() => onScale(value)}>×{String(value).replace('.', ',')}</button>)}
      </div>
      <p className="field-note">Vues de diagnostic : couleurs relatives, à comparer entre elles, pas des mesures.</p>
    </section>
  </div>;
}

/** On-scene legend of the active view, with a way back to the render. */
export function FieldLegend({ field, onClose }: { field: FieldView; onClose: () => void }) {
  if (field === 0) return null;
  const view = FIELD_VIEWS[field];
  return <div className="field-legend" role="status" aria-live="polite">
    <strong>{view.label}</strong>
    <span className="field-legend-bar"><small>{view.low}</small><span style={{ background: view.gradient }} aria-hidden="true" /><small>{view.high}</small></span>
    <button type="button" aria-label="Revenir au rendu" onClick={onClose}>×</button>
  </div>;
}
