import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

export interface CommandPaletteItem {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  commands: readonly CommandPaletteItem[];
  onClose: () => void;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

function matchesQuery(item: CommandPaletteItem, query: string): boolean {
  if (!query) return true;
  const haystack = normalize([
    item.label,
    item.hint ?? '',
    item.group ?? '',
    ...(item.keywords ?? []),
  ].join(' '));
  return query.split(/\s+/).filter(Boolean).every((token) => haystack.includes(token));
}

export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  if (!open) return null;
  return <CommandPaletteDialog commands={commands} onClose={onClose} />;
}

function CommandPaletteDialog({
  commands,
  onClose,
}: Pick<CommandPaletteProps, 'commands' | 'onClose'>) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const close = useEffectEvent(onClose);

  const filtered = useMemo(() => {
    const normalized = normalize(query.trim());
    return commands.filter((item) => matchesQuery(item, normalized));
  }, [commands, query]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const runActive = () => {
    const item = filtered[activeIndex];
    if (!item || item.disabled) return;
    item.run();
    onClose();
  };

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(filtered.length - 1, index + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      runActive();
    }
  };

  return (
    <div className="command-palette" role="presentation">
      <button
        type="button"
        className="command-palette__backdrop"
        aria-label="Fermer la palette de commandes"
        onClick={onClose}
      />
      <div
        className="command-palette__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="command-palette__header">
          <h2 id={titleId}>Commandes</h2>
          <kbd>Esc</kbd>
        </div>
        <input
          ref={inputRef}
          className="command-palette__input"
          type="search"
          value={query}
          placeholder="Allumer, pause, qualité, labo, profiler…"
          aria-label="Rechercher une commande"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={onInputKeyDown}
        />
        <ul className="command-palette__list" role="listbox" aria-label="Résultats">
          {filtered.length === 0 && (
            <li className="command-palette__empty">Aucune commande pour « {query} ».</li>
          )}
          {filtered.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                data-active={index === activeIndex ? 'true' : 'false'}
                disabled={item.disabled}
                className="command-palette__item"
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => {
                  if (item.disabled) return;
                  item.run();
                  onClose();
                }}
              >
                <span className="command-palette__item-main">
                  <strong>{item.label}</strong>
                  {item.group && <small>{item.group}</small>}
                </span>
                {item.hint && <span className="command-palette__item-hint">{item.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
