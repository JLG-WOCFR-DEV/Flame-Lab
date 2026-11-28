import { useEffect, useRef, useState } from 'react';
import { CARRIED_TOOL, TOOLS, type ToolId } from '../core/tools.ts';
import { Icon } from './Icon.tsx';

const orbitPrimary: readonly ToolId[] = ['none', 'lance', 'souffle', 'eau'];
// C66: in a first-person recipe the carried tool takes the flamethrower's place (8).
const carriedPrimary: readonly ToolId[] = ['none', 'porte', 'souffle', 'eau'];
type PaddleButtonProps = {
  active: boolean;
  change: 'adding' | 'removing' | 'cancelling' | null;
  onToggle: () => void;
};
const paddleLabels = {
  adding: 'Annuler l’ajout de la palette',
  removing: 'Annuler le retrait de la palette',
  cancelling: 'Annulation en cours',
};

function PaddleButton({ active, change, onToggle, disabled }: PaddleButtonProps & { disabled: boolean }) {
  return <button type="button" data-paddle-toggle
    disabled={change === 'cancelling' || (disabled && !change)}
    aria-pressed={active} aria-controls={active && !disabled ? 'paddle-panel' : undefined}
    aria-label={change ? paddleLabels[change] : 'Palette'}
    title={active ? 'Ranger la palette' : 'Ajouter une palette pour pousser le feu'} onClick={onToggle}>
    <Icon name="paddle" /><span>{change ? 'Annuler' : 'Palette'}</span>
  </button>;
}

export function ToolDock({ selected, disabled, onSelect, carried = false, grimoire = null, paddle = null }: {
  selected: ToolId; disabled: boolean; onSelect: (id: ToolId) => void; carried?: boolean;
  /** C68: the grimoire entry (orbit recipes only); while open, it is the current tool. */
  grimoire?: { open: boolean; onToggle: () => void } | null;
  paddle?: PaddleButtonProps | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const primary = carried ? carriedPrimary : orbitPrimary;
  const catalogue = carried ? [...TOOLS, CARRIED_TOOL] : TOOLS;
  const label = (entry: (typeof catalogue)[number]) => entry.id === 'none' && carried ? 'Regard' : entry.label;
  const hint = (entry: (typeof catalogue)[number]) => entry.id === 'none' && carried ? 'Regarder et marcher sans outil.' : entry.hint;
  const extras = catalogue.filter((entry) => !primary.includes(entry.id));
  const extra = extras.find((entry) => entry.id === selected);
  const isSelected = (id: ToolId) => !grimoire?.open && !paddle?.active && selected === id;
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
      {extras.map((entry) => <button key={entry.id} type="button"
        disabled={disabled} aria-pressed={isSelected(entry.id)} aria-keyshortcuts={String(catalogue.indexOf(entry) + 1)}
        onClick={() => { onSelect(entry.id); setExpanded(false); more.current?.focus(); }}>
        <Icon name={entry.id} /><span>{label(entry)}</span><kbd>{catalogue.indexOf(entry) + 1}</kbd>
      </button>)}
      {paddle && <PaddleButton {...paddle} disabled={disabled} />}
    </div>
    <div className="tool-dock surface" role="group" aria-label="Outils visuels">
      {primary.map((id) => catalogue.find((entry) => entry.id === id)!).map((entry) => <button key={entry.id} type="button"
        disabled={disabled} aria-pressed={isSelected(entry.id)} aria-keyshortcuts={String(catalogue.indexOf(entry) + 1)}
        title={`${label(entry)} · ${catalogue.indexOf(entry) + 1} — ${hint(entry)}`} onClick={() => onSelect(entry.id)}>
        <Icon name={entry.id} /><span>{entry.id === 'lance' ? 'Lance' : label(entry)}</span><kbd>{catalogue.indexOf(entry) + 1}</kbd>
      </button>)}
      <span className="dock-divider" aria-hidden="true" />
      <button type="button" ref={more} disabled={disabled && !paddle?.change} aria-expanded={expanded} aria-controls="extra-tools"
        aria-label={extra ? `Autres outils : ${extra.label} sélectionné` : 'Autres outils'} className={extra ? 'extra-selected' : ''}
        onClick={() => setExpanded(!expanded)} title={extras.map((entry) => `${label(entry)} · ${catalogue.indexOf(entry) + 1}`).join(', ')}>
        <Icon name={extra?.id ?? 'more'} /><span>{extra?.label ?? 'Plus'}</span>
      </button>
      {grimoire && <button type="button" disabled={disabled} aria-pressed={grimoire.open} aria-keyshortcuts="G" aria-controls={grimoire.open ? 'grimoire-panel' : undefined}
        title="Sorts · G — six boutons de sorts" onClick={grimoire.onToggle}>
        <Icon name="grimoire" /><span>Sorts</span><kbd>G</kbd>
      </button>}
      {paddle && <PaddleButton {...paddle} disabled={disabled} />}
    </div>
  </div>;
}
