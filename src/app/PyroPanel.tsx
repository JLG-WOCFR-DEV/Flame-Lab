import { useEffect, useEffectEvent } from 'react';
import { POWDERS, type PowderId } from '../core/fx/pyro.ts';

const SWATCH: Record<PowderId, string> = {
  cuivre: '#27e37a', strontium: '#ff1f2e', potassium: '#b45cff', magnesium: '#ffffff', lycopode: '#ffb833',
};

/** Detonate and chemical powders; X detonates while shortcuts are on. */
export function PyroPanel({ open, onClose, onDetonate, onPowder, disabled }: {
  open: boolean; onClose: () => void; onDetonate: () => void; onPowder: (id: PowderId) => void; disabled: boolean;
}) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
  if (!open) return null;
  return <section id="pyro-panel" className="pyro-panel surface" aria-label="Pyrotechnie">
    <div className="inspector-heading"><strong>Pyrotechnie</strong>
      <button type="button" aria-label="Fermer la pyrotechnie" onClick={onClose}>×</button>
    </div>
    <button type="button" className="pyro-detonate" disabled={disabled} aria-keyshortcuts="X" onClick={onDetonate}>Détoner <kbd>X</kbd></button>
    <p className="pyro-caption">Poudres chimiques jetées dans le feu</p>
    <div className="pyro-powders">
      {POWDERS.map(powder => <button key={powder.id} type="button" disabled={disabled} title={powder.hint} onClick={() => onPowder(powder.id)}>
        <span className="pyro-swatch" style={{ background: SWATCH[powder.id], boxShadow: `0 0 12px ${SWATCH[powder.id]}` }} aria-hidden="true" />{powder.label}
      </button>)}
    </div>
    <p className="field-note">Effets visuels : teintes et souffle stylisés, pas une chimie réelle.</p>
  </section>;
}

/** One letter fires a scene action (when the studio shortcuts are on and focus is not in a field): X detonates, B adds a log. */
export function useActionKey(letter: string, enabled: boolean, onAction: () => void): void {
  const fire = useEffectEvent(onAction);
  useEffect(() => {
    if (!enabled) return;
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))) return;
      if (event.key.toLowerCase() === letter) { event.preventDefault(); fire(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [enabled]);
}
