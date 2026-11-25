import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Icon } from './Icon.tsx';
import { SIMPLE_CONTROLS, SIMPLE_CONTROL_LIMIT, type SimpleControlId, type SimpleControlPositions } from './simpleControls.ts';

const signedPercent = new Intl.NumberFormat('fr-FR', { style: 'percent', signDisplay: 'exceptZero' });

function SimpleSlider({ id, label, position, onChange }: {
  id: SimpleControlId; label: string; position: number | null;
  onChange: (id: SimpleControlId, value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const commit = useEffectEvent((value: number) => {
    onChange(id, value);
    setDraft(null);
  });
  useEffect(() => {
    const range = input.current;
    if (!range) return;
    // Native change fires when the pointer releases or a keyboard step is applied.
    const change = () => commit(range.valueAsNumber);
    range.addEventListener('change', change);
    return () => range.removeEventListener('change', change);
  }, []);

  const value = draft ?? position;
  const valueText = value === null ? 'personnalisé' : signedPercent.format(value / SIMPLE_CONTROL_LIMIT);
  const inputId = `simple-${id}`;
  return <div className="simple-setting">
    <label htmlFor={inputId}>{label}</label>
    <input ref={input} type="range" id={inputId} min={-SIMPLE_CONTROL_LIMIT} max={SIMPLE_CONTROL_LIMIT} step={1}
      data-custom={value === null || undefined} aria-valuetext={valueText} value={value ?? 0}
      onChange={(event) => setDraft(event.currentTarget.valueAsNumber)}
      onPointerCancel={() => setDraft(null)} />
    <span aria-hidden="true">{valueText}</span>
  </div>;
}

export function SimpleSettings({ disabled, positions, expertOpen, onChange, onReset, onOpenExpert }: {
  disabled: boolean; positions: SimpleControlPositions; expertOpen: boolean;
  onChange: (id: SimpleControlId, value: number) => void; onReset: () => void; onOpenExpert: () => void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || expertOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open, expertOpen]);

  return <div ref={container} onBlur={(event) => {
    if (open && !expertOpen && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" className="settings-trigger surface" aria-label="Réglages"
      aria-expanded={open} aria-controls="simple-settings" onClick={() => setOpen(!open)}>
      <Icon name="sliders" size={18} /><span>Réglages</span>
    </button>
    <section id="simple-settings" className="simple-settings surface" aria-label="Réglages" hidden={!open}>
      <fieldset disabled={disabled}>
        <legend className="sr-only">Réglages simples</legend>
        {SIMPLE_CONTROLS.map(({ id, label }) => <SimpleSlider key={id} id={id} label={label} position={positions[id]} onChange={onChange} />)}
      </fieldset>
      <div className="settings-actions">
        <button type="button" disabled={disabled} onClick={onReset}><Icon name="reset" size={16} />Remettre la recette</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={expertOpen} aria-controls="expert-drawer" onClick={onOpenExpert}>Expert</button>
      </div>
    </section>
  </div>;
}
