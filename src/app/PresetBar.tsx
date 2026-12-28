import { useEffect, useRef, useState } from 'react';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { getStudioScene, STUDIO_SCENES, studioSceneUrl } from './scenes/catalogue.ts';
import { urlWithFire } from './welcomeFire.ts';
import type { GridTier } from '../core/sim/gridSpec.ts';
import './scenes/scenes.css';

/**
 * C73: recipes and scenes live behind one small button that names the current
 * one; the catalogue opens above it and closes on a choice, Escape or a click
 * outside. (It used to sit open across the bottom of the studio.)
 */
export function PresetBar({ selected, logs = false, tier, disabled, onSelect }: {
  /** C214: the logs that burn out are on screen: named as such, not as the plain recipe. */
  logs?: boolean;
  selected: PresetId; tier: GridTier; disabled: boolean; onSelect: (id: PresetId) => void;
}) {
  const query = new URLSearchParams(location.search);
  const scene = getStudioScene(query.get('scene'));
  const [open, setOpen] = useState(false);
  const [showScenes, setShowScenes] = useState(scene !== null);
  const container = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = PRESETS.find((preset) => preset.id === selected)!;
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  return <section className="recipes" ref={container} aria-label="Recettes et scènes visuelles" onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button type="button" ref={trigger} className="recipes-trigger surface" disabled={disabled} aria-expanded={open} aria-controls="recipes-catalogue"
      title="Changer de recette ou de scène" onClick={() => setOpen(!open)}>
      <span className={`recipe-art recipe-art--${scene?.preset ?? current.id}`} aria-hidden="true" />
      <span className="recipes-current"><small>{scene ? 'Scène' : logs ? current.label : 'Recette'}</small>{scene?.label ?? (logs ? 'Bûches' : current.label)}</span>
      <span className="recipes-caret" aria-hidden="true">{open ? '▾' : '▴'}</span>
    </button>
    <div id="recipes-catalogue" className="recipes-catalogue surface" hidden={!open}>
      <div className="scene-switch" role="group" aria-label="Catalogue visuel">
        <button type="button" disabled={disabled} aria-pressed={!showScenes} onClick={() => setShowScenes(false)}>Recettes</button>
        <button type="button" disabled={disabled} aria-pressed={showScenes} onClick={() => setShowScenes(true)}>Scènes</button>
      </div>
      {showScenes ? <nav className="preset-bar" aria-label="Choisir une scène">
        {STUDIO_SCENES.map((entry) => <a key={entry.id} className="preset scene-link" aria-current={scene?.id === entry.id ? 'page' : undefined}
          aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined}
          onClick={(event) => {
            if (disabled) event.preventDefault();
            else if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.currentTarget.href === location.href) {
              // Une sélection explicite de la même URL ouvre les réglages du décor.
              history.replaceState(null, '');
            }
          }}
          href={urlWithFire(studioSceneUrl(location.href, entry, entry.preset, tier), null)} title={entry.description}>
          <span className={`recipe-art recipe-art--${entry.preset}`} aria-hidden="true" />
          <span className="preset-name">{entry.label}{entry.hd ? <span className="scene-badge">HD</span> : null}</span>
        </a>)}
      </nav> : <nav className="preset-bar" aria-label="Choisir une recette">
        {PRESETS.map((preset) => <button key={preset.id} type="button" className="preset" aria-pressed={!scene && selected === preset.id}
          disabled={disabled} onClick={() => { onSelect(preset.id); setOpen(false); trigger.current?.focus(); }}
          title={preset.description}>
          <span className={`recipe-art recipe-art--${preset.id}`} aria-hidden="true" />
          <span className="preset-name">{preset.label}</span>
        </button>)}
      </nav>}
    </div>
  </section>;
}
