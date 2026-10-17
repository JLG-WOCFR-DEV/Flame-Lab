import { useState } from 'react';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { getStudioScene, STUDIO_SCENES, studioSceneUrl } from './scenes/catalogue.ts';
import { GRID_TIERS } from '../core/sim/gridSpec.ts';
import './scenes/scenes.css';

export function PresetBar({ selected, disabled, onSelect }: {
  selected: PresetId; disabled: boolean; onSelect: (id: PresetId) => void;
}) {
  const [preview, setPreview] = useState<PresetId | null>(null);
  const query = new URLSearchParams(location.search);
  const scene = getStudioScene(query.get('scene'));
  const tier = GRID_TIERS.find((entry) => entry === query.get('tier')) ?? 'M';
  const [showScenes, setShowScenes] = useState(scene !== null);
  const shown = PRESETS.find((preset) => preset.id === (preview ?? selected))!;
  return <section className="recipes" aria-label="Recettes et scènes visuelles">
    <div className="scene-switch" role="group" aria-label="Catalogue visuel">
      <button type="button" disabled={disabled} aria-pressed={!showScenes} onClick={() => setShowScenes(false)}>Recettes</button>
      <button type="button" disabled={disabled} aria-pressed={showScenes} onClick={() => setShowScenes(true)}>Scènes</button>
    </div>
    {showScenes ? <nav className="preset-bar surface" aria-label="Choisir une scène">
      {STUDIO_SCENES.map((entry) => <a key={entry.id} className="preset scene-link" aria-current={scene?.id === entry.id ? 'page' : undefined}
        aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined}
        onClick={(event) => { if (disabled) event.preventDefault(); }}
        href={studioSceneUrl(location.href, entry, entry.preset, tier)} title={entry.description}>
        <span className={`recipe-art recipe-art--${entry.preset}`} aria-hidden="true"><span /><i /></span>
        <span className="preset-name">{entry.label}</span>
      </a>)}
    </nav> : <>
    <div className="recipe-caption" aria-hidden="true"><span>{shown.label}</span><span>{shown.description}</span></div>
    <nav className="preset-bar surface" aria-label="Choisir une recette" onMouseLeave={() => setPreview(null)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPreview(null);
    }}>
      {PRESETS.map((preset, index) => <button key={preset.id} type="button" className="preset" aria-pressed={!scene && selected === preset.id}
        disabled={disabled} onClick={() => {
          if (scene && preset.id === selected) location.assign(studioSceneUrl(location.href, null, preset.id, tier));
          else onSelect(preset.id);
        }} onMouseEnter={() => setPreview(preset.id)} onFocus={() => setPreview(preset.id)}
        title={preset.description}>
        <span className={`recipe-art recipe-art--${preset.id}`} aria-hidden="true"><span /><i /></span>
        <span className="preset-name">{preset.label}</span><span className="preset-index" aria-hidden="true">0{index + 1}</span>
      </button>)}
    </nav>
    </>}
  </section>;
}
