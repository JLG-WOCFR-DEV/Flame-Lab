import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CARRIED_TOOL, HANDHELD_TOOL, TOOLS, type ToolId } from '../core/tools.ts';
import { Icon } from './Icon.tsx';

const orbitPrimary: readonly ToolId[] = ['lance', 'souffle', 'eau'];
// C66: in a first-person recipe the carried tool takes the flamethrower's place (8).
const carriedPrimary: readonly ToolId[] = ['none', 'porte', 'souffle', 'eau'];
// C251: a recipe that puts a weapon in the hands keeps its orbit; the weapon stands where the flamethrower was.
const armedPrimary: readonly ToolId[] = ['porte', 'souffle', 'eau'];
type PaddleButtonProps = {
  active: boolean;
  panelOpen?: boolean;
  change: 'adding' | 'removing' | 'cancelling' | null;
  onToggle: () => void;
};
const paddleLabels = {
  adding: 'Annuler l’ajout de la palette',
  removing: 'Annuler le retrait de la palette',
  cancelling: 'Annulation en cours',
};

function PaddleButton({ active, panelOpen, change, onToggle, disabled }: PaddleButtonProps & { disabled: boolean }) {
  return <button type="button" data-paddle-toggle
    disabled={change === 'cancelling' || (disabled && !change)}
    aria-pressed={active} aria-controls={panelOpen && !disabled ? 'paddle-panel' : undefined}
    aria-label={change ? paddleLabels[change] : 'Palette'}
    title={active ? 'Ranger la palette' : 'Ajouter une palette pour pousser le feu'} onClick={onToggle}>
    <Icon name="paddle" /><span>{change ? 'Annuler' : 'Palette'}</span>
  </button>;
}

export function ToolDock({ selected, disabled, onSelect, carried = false, armed = false, grimoire = null, paddle = null, pyro = null, workshop = null }: {
  selected: ToolId; disabled: boolean; onSelect: (id: ToolId) => void; carried?: boolean; armed?: boolean;
  /** C68: the grimoire entry (orbit recipes only); while open, it is the current tool. */
  grimoire?: { open: boolean; onToggle: () => void } | null;
  paddle?: PaddleButtonProps | null;
  /** Pyrotechnics panel (detonate, powders), TSL engine only. */
  pyro?: { open: boolean; onToggle: () => void } | null;
  workshop?: { open: boolean; onToggle: () => void } | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const primary = carried ? carriedPrimary : armed ? armedPrimary : orbitPrimary;
  const catalogue = carried ? [...TOOLS, CARRIED_TOOL] : armed ? [...TOOLS, HANDHELD_TOOL] : TOOLS;
  const label = (entry: (typeof catalogue)[number]) => entry.id === 'none' ? (carried ? 'Regard' : 'Sans outil') : entry.label;
  const hint = (entry: (typeof catalogue)[number]) => entry.id === 'none' ? (carried ? 'Regarder et marcher sans outil.' : 'Libérer le clic gauche et naviguer au toucher.') : entry.hint;
  const isSelected = (id: ToolId) => !grimoire?.open && (!paddle?.active || id === 'eau' || id === 'souffle') && selected === id;
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setExpanded(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [expanded]);
  // Pressing the tool in hand puts it down (orbit recipes only: in first person « Regard » does it).
  const pick = (id: ToolId) => onSelect(!carried && isSelected(id) ? 'none' : id);
  const toolButton = (entry: (typeof catalogue)[number]) => <button key={entry.id} type="button"
    disabled={disabled} aria-pressed={isSelected(entry.id)} aria-keyshortcuts={String(catalogue.indexOf(entry) + 1)}
    title={`${label(entry)} · ${catalogue.indexOf(entry) + 1} — ${hint(entry)}`} onClick={() => pick(entry.id)}>
    <Icon name={entry.id} /><span>{entry.id === 'lance' ? 'Lance' : label(entry)}</span><kbd>{catalogue.indexOf(entry) + 1}</kbd>
  </button>;
  // C214: one place for each entry. The rail keeps the everyday tools; the others live in the menu, and
  // the one in use joins the rail, where a press puts it away.
  const others: { id: string; active: boolean; button: ReactNode }[] = [
    ...catalogue.filter((entry) => !primary.includes(entry.id)).map((entry) => ({ id: entry.id, active: entry.id !== 'none' && isSelected(entry.id), button: toolButton(entry) })),
    ...(paddle ? [{ id: 'palette', active: paddle.active || paddle.change !== null, button: <PaddleButton key="palette" {...paddle} disabled={disabled} /> }] : []),
    ...(grimoire ? [{ id: 'sorts', active: grimoire.open, button: <button key="sorts" type="button" disabled={disabled} aria-pressed={grimoire.open} aria-keyshortcuts="G" aria-controls={grimoire.open ? 'grimoire-panel' : undefined}
      title="Sorts · G — six boutons de sorts" onClick={grimoire.onToggle}>
      <Icon name="grimoire" /><span>Sorts</span><kbd>G</kbd>
    </button> }] : []),
    ...(pyro ? [{ id: 'pyro', active: pyro.open, button: <button key="pyro" type="button" disabled={disabled} aria-pressed={pyro.open} aria-controls={pyro.open ? 'pyro-panel' : undefined}
      title="Pyrotechnie : détoner, poudres chimiques" onClick={pyro.onToggle}>
      <Icon name="pyro" /><span>Pyro</span>
    </button> }] : []),
    ...(workshop ? [{ id: 'atelier', active: workshop.open, button: <button key="atelier" type="button" disabled={disabled} aria-pressed={workshop.open} aria-controls={workshop.open ? 'workshop-panel' : undefined}
      title="Atelier : traînée d’essence, bidon, cloche, plaque" onClick={workshop.onToggle}>
      <Icon name="workshop" /><span>Atelier</span>
    </button> }] : []),
  ];
  return <div className="tool-dock-wrap" ref={container} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && expanded) { event.stopPropagation(); setExpanded(false); more.current?.focus(); }
  }}>
    {/* A choice closes the menu; its button moves to the rail, so the focus goes back to « Plus » first. */}
    <div hidden={!expanded} id="extra-tools" className="extra-tools surface" role="group" aria-label="Autres outils visuels"
      onClickCapture={(event) => { if ((event.target as Element).closest('button:not(:disabled)')) { setExpanded(false); more.current?.focus({ preventScroll: true }); } }}>
      {others.filter((entry) => !entry.active).map((entry) => entry.button)}
    </div>
    <div className="tool-dock surface" role="group" aria-label="Outils visuels">
      {primary.map((id) => toolButton(catalogue.find((entry) => entry.id === id)!))}
      {others.filter((entry) => entry.active).map((entry) => entry.button)}
      <button type="button" ref={more} disabled={disabled && !paddle?.change} aria-expanded={expanded} aria-controls="extra-tools"
        aria-label="Autres outils" onClick={() => setExpanded(!expanded)} title="Plus d’outils et d’effets">
        <Icon name="more" /><span>Plus</span>
      </button>
    </div>
  </div>;
}
