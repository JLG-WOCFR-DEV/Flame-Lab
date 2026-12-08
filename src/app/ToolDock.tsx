import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CARRIED_TOOL, TOOLS, type ToolId } from '../core/tools.ts';
import { Icon } from './Icon.tsx';
import { SpectacleButton, type SpectacleAction } from './SpectacleButton.tsx';

const orbitPrimary: readonly ToolId[] = ['lance', 'souffle', 'eau'];
// C66: in a first-person recipe the carried tool takes the flamethrower's place (8).
const carriedPrimary: readonly ToolId[] = ['none', 'porte', 'souffle', 'eau'];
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

export function ToolDock({ selected, disabled, onSelect, carried = false, grimoire = null, paddle = null, spectacle, pyro = null, workshop = null }: {
  selected: ToolId; disabled: boolean; onSelect: (id: ToolId) => void; carried?: boolean;
  /** C68: the grimoire entry (orbit recipes only); while open, it is the current tool. */
  grimoire?: { open: boolean; onToggle: () => void } | null;
  paddle?: PaddleButtonProps | null;
  spectacle?: SpectacleAction;
  /** Pyrotechnics panel (detonate, powders), TSL engine only. */
  pyro?: { open: boolean; onToggle: () => void } | null;
  workshop?: { open: boolean; onToggle: () => void } | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const primary = carried ? carriedPrimary : orbitPrimary;
  const catalogue = carried ? [...TOOLS, CARRIED_TOOL] : TOOLS;
  const label = (entry: (typeof catalogue)[number]) => entry.id === 'none' ? (carried ? 'Regard' : 'Sans outil') : entry.label;
  const hint = (entry: (typeof catalogue)[number]) => entry.id === 'none' ? (carried ? 'Regarder et marcher sans outil.' : 'Libérer le clic gauche et naviguer au toucher.') : entry.hint;
  const extras = catalogue.filter((entry) => !primary.includes(entry.id));
  const extra = extras.find((entry) => entry.id === selected && entry.id !== 'none');
  const isSelected = (id: ToolId) => !grimoire?.open && (!paddle?.active || id === 'eau' || id === 'souffle') && selected === id;
  const hasPaddle = paddle !== null;
  useLayoutEffect(() => {
    const wrap = container.current;
    const row = wrap?.parentElement;
    const dock = wrap?.querySelector('.tool-dock');
    const recipes = row?.querySelector('.recipes');
    const button = dock?.querySelector<HTMLButtonElement>('[data-paddle-toggle]');
    const menuButton = wrap?.querySelector('.extra-tools [data-paddle-toggle]');
    if (!hasPaddle || !wrap || !row || !dock || !recipes || !button) return;

    const update = () => {
      const buttonWidth = button.getBoundingClientRect().width;
      if (!buttonWidth) return;
      const inDock = wrap.hasAttribute('data-paddle-in-dock');
      // In Plus, the dock's copy stays measurable outside the flex layout.
      const dockWidth = dock.getBoundingClientRect().width
        + (inDock ? 0 : buttonWidth + parseFloat(getComputedStyle(dock).columnGap));
      const required = dockWidth + recipes.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap);
      const fits = required <= row.getBoundingClientRect().width;
      if (fits === inDock) return;
      const focused = document.activeElement;
      wrap.toggleAttribute('data-paddle-in-dock', fits);
      if (fits && focused === menuButton) button.focus({ preventScroll: true });
      if (!fits && focused === button) more.current?.focus({ preventScroll: true });
    };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    });
    for (const element of [row, dock, recipes, button]) observer.observe(element);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      wrap.removeAttribute('data-paddle-in-dock');
    };
  }, [hasPaddle]);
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
      {spectacle && <SpectacleButton action={{ active: spectacle.active, toggle: () => {
        spectacle.toggle();
        setExpanded(false);
        more.current?.focus();
      } }} disabled={disabled} className="extra-spectacle" />}
    </div>
    <div className="tool-dock surface" role="group" aria-label="Outils visuels">
      {primary.map((id) => catalogue.find((entry) => entry.id === id)!).map((entry) => <button key={entry.id} type="button"
        disabled={disabled} aria-pressed={isSelected(entry.id)} aria-keyshortcuts={String(catalogue.indexOf(entry) + 1)}
        title={`${label(entry)} · ${catalogue.indexOf(entry) + 1} — ${hint(entry)}`} onClick={() => onSelect(entry.id)}>
        <Icon name={entry.id} /><span>{entry.id === 'lance' ? 'Lance' : label(entry)}</span><kbd>{catalogue.indexOf(entry) + 1}</kbd>
      </button>)}
      {extras.map(entry => <button key={entry.id} className="extra-inline" style={expanded ? {visibility: 'hidden'} : undefined} type="button" disabled={disabled}
        aria-pressed={isSelected(entry.id)} title={hint(entry)} onClick={() => onSelect(entry.id)}>
        <Icon name={entry.id} /><span>{label(entry)}</span></button>)}
      <span className="dock-divider" aria-hidden="true" />
      <button type="button" ref={more} disabled={disabled && !paddle?.change} aria-expanded={expanded} aria-controls="extra-tools"
        aria-label={extra ? `Autres outils : ${extra.label} sélectionné` : 'Autres outils'} className={extra ? 'extra-selected' : ''}
        onClick={() => setExpanded(!expanded)} title={extras.map((entry) => `${label(entry)} · ${catalogue.indexOf(entry) + 1}`).join(', ')}>
        <Icon name={extra?.id ?? 'more'} /><span>{extra?.label ?? 'Effets'}</span>
      </button>
      {pyro && <button type="button" disabled={disabled} aria-pressed={pyro.open} aria-controls={pyro.open ? 'pyro-panel' : undefined}
        title="Pyrotechnie : détoner, poudres chimiques" onClick={pyro.onToggle}>
        <Icon name="pyro" /><span>Pyro</span>
      </button>}
      {workshop && <button type="button" disabled={disabled} aria-pressed={workshop.open} aria-controls={workshop.open ? 'workshop-panel' : undefined}
        title="Atelier : traînée d’essence, bidon, cloche, plaque" onClick={workshop.onToggle}>
        <Icon name="workshop" /><span>Atelier</span>
      </button>}
      {grimoire && <button type="button" disabled={disabled} aria-pressed={grimoire.open} aria-keyshortcuts="G" aria-controls={grimoire.open ? 'grimoire-panel' : undefined}
        title="Sorts · G — six boutons de sorts" onClick={grimoire.onToggle}>
        <Icon name="grimoire" /><span>Sorts</span><kbd>G</kbd>
      </button>}
      {paddle && <PaddleButton {...paddle} disabled={disabled} />}
    </div>
  </div>;
}
