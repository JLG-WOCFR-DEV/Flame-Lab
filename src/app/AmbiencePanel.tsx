import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AMBIENCES, WEATHERS, type AmbienceId, type WeatherId } from '../core/render/ambience.ts';
import { Icon } from './Icon.tsx';

/** Header popover: the décor around the fire and the weather. Visual only. */
export function AmbiencePanel({ ambience, weather, onAmbience, onWeather, disabled, lens = null, smoke = null, sheets = null, logs = null }: {
  ambience: AmbienceId; weather: WeatherId; onAmbience: (id: AmbienceId) => void; onWeather: (id: WeatherId) => void; disabled: boolean;
  /** C244: the lens (null when the engine has none); `spared`: the blur was dropped, the machine is too slow. */
  lens?: { on: boolean; spared: boolean; onToggle: () => void } | null;
  /** C178: sculpted smoke toggle (null when the engine has none). */
  smoke?: { on: boolean; onToggle: () => void } | null;
  /** C188: flames drawn as thin sheets (null when the engine has none, or on a blue flame). */
  sheets?: { on: boolean; onToggle: () => void } | null;
  /** C171.5: logs that burn out, Bois only (null elsewhere). */
  logs?: { on: boolean; onToggle: () => void; disabled?: boolean; reason?: string } | null;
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
  return <div className="field-views ambience" ref={container} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" className="field-trigger surface" aria-expanded={open} aria-controls="ambience-panel"
      title="Décor et météo" aria-label="Ambiance : décor et météo" disabled={disabled} onClick={() => setOpen(!open)}>
      <Icon name="moon" size={18} />
    </button>
    <section id="ambience-panel" className="field-views-panel ambience-panel surface" aria-label="Ambiance" hidden={!open}>
      <div className="inspector-heading"><strong>Ambiance</strong>
        <button type="button" aria-label="Fermer l’ambiance" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button>
      </div>
      <div className="field-grid" role="radiogroup" aria-label="Décor">
        {AMBIENCES.map(entry => <button key={entry.id} type="button" role="radio" aria-checked={ambience === entry.id} disabled={disabled}
          onClick={() => onAmbience(entry.id)}>
          <span className={`field-swatch ambience-swatch--${entry.id}`} aria-hidden="true" />
          <span className="field-label">{entry.label}</span><small>{entry.hint}</small>
        </button>)}
      </div>
      <div className="field-scale" role="radiogroup" aria-label="Météo">
        <span>Météo</span>
        {WEATHERS.map(entry => <button key={entry.id} type="button" role="radio" aria-checked={weather === entry.id} aria-pressed={weather === entry.id} disabled={disabled}
          onClick={() => onWeather(entry.id)}>{entry.label}</button>)}
      </div>
      <div className="look-grid">
      {lens && <button type="button" className={`cinema-look${lens.on ? ' is-on' : ''}`} aria-pressed={lens.on} disabled={disabled} onClick={lens.onToggle}>
        <span>Objectif de caméra</span><small>{lens.spared ? 'Flou coupé : la machine peine' : 'Fond flou, exposition, grain'}</small>
      </button>}
      {smoke && <button type="button" className={`cinema-look${smoke.on ? ' is-on' : ''}`} aria-pressed={smoke.on} disabled={disabled} onClick={smoke.onToggle}>
        <span>Fumée sculptée</span><small>Contre-jour froid, bords effilochés</small>
      </button>}
      {sheets && <button type="button" className={`cinema-look${sheets.on ? ' is-on' : ''}`} aria-pressed={sheets.on} disabled={disabled} onClick={sheets.onToggle}>
        <span>Flammes en nappes</span><small>Langues fines et nettes</small>
      </button>}
      {logs && <button type="button" className={`cinema-look${logs.on ? ' is-on' : ''}`} aria-pressed={logs.on} disabled={disabled || logs.disabled} title={logs.disabled ? logs.reason : undefined} onClick={logs.onToggle}>
        <span>Bûches qui se consument</span><small>{logs.disabled && logs.reason ? logs.reason : 'Du cœur aux braises, en 4 min'}</small>
      </button>}
      </div>
      <p className="field-note">La pluie et la neige s’éclairent près du feu et font monter de la vapeur ; elles n’éteignent pas le foyer.</p>
    </section>
  </div>;
}
