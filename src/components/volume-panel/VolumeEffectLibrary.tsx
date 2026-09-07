import { useMemo, useState } from 'react';
import {
  EFFECT_LIBRARY,
  EFFECT_LIBRARY_FILTERS,
  effectLibraryPreviewStyle,
  filterEffectLibrary,
  type EffectLibraryEntry,
  type EffectLibraryFilter,
} from '../../workbench/effectLibrary';

export interface VolumeEffectLibraryProps {
  activeId: string | null;
  onApply: (entry: EffectLibraryEntry) => void;
}

export function VolumeEffectLibrary({ activeId, onApply }: VolumeEffectLibraryProps) {
  const [filter, setFilter] = useState<EffectLibraryFilter>('all');
  const [query, setQuery] = useState('');
  const visible = useMemo(
    () => filterEffectLibrary(EFFECT_LIBRARY, filter, query),
    [filter, query],
  );

  return (
    <section className="volume-fx-library" aria-label="Bibliothèque d’effets">
      <p className="volume-fx-library__lede">Point de départ visuel. Pas un nouveau solveur.</p>
      <label className="volume-fx-library__search">
        <span className="visually-hidden">Rechercher un effet</span>
        <input
          type="search"
          value={query}
          placeholder="Chercher un départ…"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div className="volume-fx-library__filters" role="radiogroup" aria-label="Catégorie d’effet">
        {EFFECT_LIBRARY_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={filter === item.id}
            data-active={filter === item.id ? 'true' : 'false'}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="volume-fx-library__grid">
        {visible.map((entry) => {
          const selected = entry.id === activeId;
          return (
            <button
              key={entry.id}
              type="button"
              className="volume-fx-card"
              data-active={selected ? 'true' : 'false'}
              aria-pressed={selected}
              aria-label={`${entry.label}, ${entry.category === 'fire' ? 'feu' : 'fumée'}. ${entry.hint}`}
              data-tip={entry.hint}
              onClick={() => onApply(entry)}
            >
              <span
                className="volume-fx-card__preview"
                aria-hidden="true"
                style={{ backgroundImage: effectLibraryPreviewStyle(entry.preview) }}
              />
              <span className="volume-fx-card__meta">
                <strong>{entry.label}</strong>
                <small>{entry.category === 'fire' ? 'Feu' : 'Fumée'}</small>
              </span>
            </button>
          );
        })}
      </div>
      {visible.length === 0 && (
        <p className="volume-fx-library__empty">Aucun effet pour cette recherche.</p>
      )}
    </section>
  );
}
