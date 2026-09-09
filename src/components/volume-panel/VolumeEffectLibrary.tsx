import { useId, useMemo, useState } from 'react';
import {
  EFFECT_LIBRARY,
  EFFECT_LIBRARY_FILTERS,
  EFFECT_LIBRARY_PREVIEW_CAPTURE,
  effectLibraryPreviewSrc,
  effectLibraryPreviewStyle,
  filterEffectLibrary,
  type EffectLibraryEntry,
  type EffectLibraryFilter,
} from '../../workbench/effectLibrary';

export interface VolumeEffectLibraryProps {
  activeId: string | null;
  onApply: (entry: EffectLibraryEntry) => void;
}

function EffectCardPreview({ entry }: { entry: EffectLibraryEntry }) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className="volume-fx-card__preview"
      aria-hidden="true"
      style={{ backgroundImage: effectLibraryPreviewStyle(entry.preview) }}
    >
      {failed ? null : (
        <img
          src={effectLibraryPreviewSrc(entry.id)}
          alt=""
          width={EFFECT_LIBRARY_PREVIEW_CAPTURE.width}
          height={EFFECT_LIBRARY_PREVIEW_CAPTURE.height}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

export function VolumeEffectLibrary({ activeId, onApply }: VolumeEffectLibraryProps) {
  const filterGroupName = useId();
  const [filter, setFilter] = useState<EffectLibraryFilter>('all');
  const [query, setQuery] = useState('');
  const visible = useMemo(
    () => filterEffectLibrary(EFFECT_LIBRARY, filter, query),
    [filter, query],
  );

  return (
    <section className="volume-fx-library" aria-label="Bibliothèque d’effets">
      <p className="volume-fx-library__lede">Choisissez un effet, puis ajustez son apparence.</p>
      <label className="volume-fx-library__search">
        <span className="visually-hidden">Rechercher un effet</span>
        <input
          type="search"
          value={query}
          placeholder="Rechercher un effet…"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div className="volume-fx-library__filters" role="radiogroup" aria-label="Catégorie d’effet">
        {EFFECT_LIBRARY_FILTERS.map((item) => (
          <label
            key={item.id}
            data-active={filter === item.id ? 'true' : 'false'}
          >
            <input
              className="visually-hidden"
              type="radio"
              name={filterGroupName}
              value={item.id}
              checked={filter === item.id}
              onChange={() => setFilter(item.id)}
            />
            {item.label}
          </label>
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
              onClick={() => onApply(entry)}
            >
              <EffectCardPreview entry={entry} />
              <span className="volume-fx-card__meta">
                <strong>{entry.label}</strong>
                <small>{entry.hint}</small>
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
