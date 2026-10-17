import { useState } from 'react';
import { PRESETS, type PresetId } from '../core/presets.ts';

export function PresetBar({ selected, disabled, onSelect }: {
  selected: PresetId; disabled: boolean; onSelect: (id: PresetId) => void;
}) {
  const [preview, setPreview] = useState<PresetId | null>(null);
  const shown = PRESETS.find((preset) => preset.id === (preview ?? selected))!;
  return <section className="recipes" aria-label="Recettes visuelles">
    <div className="recipe-caption" aria-hidden="true"><span>{shown.label}</span><span>{shown.description}</span></div>
    <nav className="preset-bar surface" aria-label="Choisir une recette" onMouseLeave={() => setPreview(null)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPreview(null);
    }}>
      {PRESETS.map((preset, index) => <button key={preset.id} type="button" className="preset" aria-pressed={selected === preset.id}
        disabled={disabled} onClick={() => onSelect(preset.id)} onMouseEnter={() => setPreview(preset.id)} onFocus={() => setPreview(preset.id)}
        title={preset.description}>
        <span className={`recipe-art recipe-art--${preset.id}`} aria-hidden="true"><span /><i /></span>
        <span className="preset-name">{preset.label}</span><span className="preset-index" aria-hidden="true">0{index + 1}</span>
      </button>)}
    </nav>
  </section>;
}
