import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EffectPreviewAnimation } from './EffectPreviewAnimation';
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
  disabled?: boolean;
}

function EffectCardPreview({ entry, animated }: { entry: EffectLibraryEntry; animated: boolean }) {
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
      {animated && <EffectPreviewAnimation key={entry.id} id={entry.id} />}
    </span>
  );
}

export function VolumeEffectLibrary({ activeId, onApply, disabled = false }: VolumeEffectLibraryProps) {
  const filterGroupName = useId();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const focusedId = useRef<string | null>(null);
  const stopPreview = () => {
    clearTimeout(timer.current);
    setPlayingId(null);
  };
  const requestPreview = (id: string, delay: number) => {
    stopPreview();
    if (document.hidden || !matchMedia('(hover: hover) and (pointer: fine)').matches
      || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    timer.current = setTimeout(() => setPlayingId(id), delay);
  };
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = matchMedia('(hover: hover) and (pointer: fine)');
    const stop = () => { clearTimeout(timer.current); setPlayingId(null); };
    document.addEventListener('visibilitychange', stop);
    motion.addEventListener('change', stop);
    pointer.addEventListener('change', stop);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', stop);
      motion.removeEventListener('change', stop);
      pointer.removeEventListener('change', stop);
    };
  }, []);
  const [filter, setFilter] = useState<EffectLibraryFilter>('all');
  const [query, setQuery] = useState('');
  const visible = useMemo(
    () => filterEffectLibrary(EFFECT_LIBRARY, filter, query),
    [filter, query],
  );

  return (
    <section className="volume-fx-library" aria-label="Bibliothèque d’effets">
      <p className="volume-fx-library__lede">Chargez une scène d’effet, puis ajustez son apparence.</p>
      <label className="volume-fx-library__search">
        <span className="visually-hidden">Rechercher un effet</span>
        <input
          type="search"
          value={query}
          placeholder="Rechercher un effet…"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => { stopPreview(); setQuery(event.currentTarget.value); }}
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
              onChange={() => { stopPreview(); setFilter(item.id); }}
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
              disabled={disabled}
              data-active={selected ? 'true' : 'false'}
              aria-pressed={selected}
              aria-label={`${entry.label}, ${entry.category === 'fire' ? 'feu' : 'fumée'}. ${entry.hint}`}
              onPointerEnter={(event) => {
                // Replacing a hovered canvas can synthesize another enter.
                // It must never steal playback from the keyboard's focus.
                if (event.pointerType === 'mouse' && !focusedId.current) requestPreview(entry.id, 250);
              }}
              onPointerLeave={() => { if (!focusedId.current) stopPreview(); }}
              onFocus={() => { focusedId.current = entry.id; requestPreview(entry.id, 0); }}
              onBlur={() => { focusedId.current = null; stopPreview(); }}
              onClick={() => { stopPreview(); onApply(entry); }}
            >
              <EffectCardPreview entry={entry} animated={playingId === entry.id} />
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
