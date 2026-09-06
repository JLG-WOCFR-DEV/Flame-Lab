import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';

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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  useNativeDialog(dialogRef, 'modal');

  const filtered = useMemo(() => {
    const normalized = normalize(query.trim());
    const matched = commands.filter((item) => matchesQuery(item, normalized));
    if (normalized) return matched;
    const order = new Map<string, number>();
    for (const item of commands) {
      const group = item.group ?? '';
      if (!order.has(group)) order.set(group, order.size);
    }
    return matched.toSorted((a, b) => (
      (order.get(a.group ?? '') ?? 0) - (order.get(b.group ?? '') ?? 0)
    ));
  }, [commands, query]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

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

  const onDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="command-palette"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={onDialogClick}
    >
      <div className="command-palette__dialog">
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
          {filtered.map((item, index) => {
            const group = item.group ?? '';
            const showGroup = group !== '' && group !== (filtered[index - 1]?.group ?? '');
            return (
              <li key={item.id}>
                {showGroup && (
                  <p className="command-palette__group" role="presentation">{group}</p>
                )}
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
                  </span>
                  {item.hint && <span className="command-palette__item-hint">{item.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
