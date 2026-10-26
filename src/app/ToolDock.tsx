import { useEffect, useRef, useState } from 'react';
import { TOOLS, type ToolId } from '../core/tools.ts';
import { Icon } from './Icon.tsx';

const primary: readonly ToolId[] = ['none', 'lance', 'souffle', 'eau'];

export function ToolDock({ selected, disabled, onSelect }: {
  selected: ToolId; disabled: boolean; onSelect: (id: ToolId) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const extra = TOOLS.find((entry) => !primary.includes(entry.id) && entry.id === selected);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setExpanded(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [expanded]);
  return <div className="tool-dock-wrap" ref={container} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && expanded) { event.stopPropagation(); setExpanded(false); more.current?.focus(); }
  }}>
    <div hidden={!expanded} id="extra-tools" className="extra-tools surface" role="group" aria-label="Autres outils visuels">
      {TOOLS.filter((entry) => !primary.includes(entry.id)).map((entry) => <button key={entry.id} type="button"
        disabled={disabled} aria-pressed={selected === entry.id} aria-keyshortcuts={String(TOOLS.indexOf(entry) + 1)}
        onClick={() => { onSelect(entry.id); setExpanded(false); more.current?.focus(); }}>
        <Icon name={entry.id} /><span>{entry.label}</span><kbd>{TOOLS.indexOf(entry) + 1}</kbd>
      </button>)}
    </div>
    <div className="tool-dock surface" role="group" aria-label="Outils visuels">
      {TOOLS.filter((entry) => primary.includes(entry.id)).map((entry) => <button key={entry.id} type="button"
        disabled={disabled} aria-pressed={selected === entry.id} aria-keyshortcuts={String(TOOLS.indexOf(entry) + 1)}
        title={`${entry.label} · ${TOOLS.indexOf(entry) + 1} — ${entry.hint}`} onClick={() => onSelect(entry.id)}>
        <Icon name={entry.id} /><span>{entry.id === 'lance' ? 'Lance' : entry.label}</span><kbd>{TOOLS.indexOf(entry) + 1}</kbd>
      </button>)}
      <span className="dock-divider" aria-hidden="true" />
      <button type="button" ref={more} disabled={disabled} aria-expanded={expanded} aria-controls="extra-tools"
        aria-label={extra ? `Autres outils : ${extra.label} sélectionné` : 'Autres outils'} className={extra ? 'extra-selected' : ''}
        onClick={() => setExpanded(!expanded)} title="Étincelle · 5, Explosion · 6, Gaz · 7">
        <Icon name={extra?.id ?? 'more'} /><span>{extra?.label ?? 'Plus'}</span>
      </button>
    </div>
  </div>;
}
