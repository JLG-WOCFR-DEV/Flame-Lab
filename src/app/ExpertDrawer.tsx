import { useEffect, useRef, useState } from 'react';
import { PARAMETERS, parameterId, type ParameterDescriptor, type ParameterValues } from './parameters.ts';
import { Icon } from './Icon.tsx';

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

export function ExpertDrawer({ open, disabled, values, onChange, onClose, onReset }: {
  open: boolean; disabled: boolean; values: ParameterValues;
  onChange: (descriptor: ParameterDescriptor, value: number) => void; onClose: () => void; onReset: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [group, setGroup] = useState<ParameterDescriptor['group']>('Combustion');
  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    else if (!open && element?.open) element.close();
  }, [open]);
  return <dialog ref={dialog} id="expert-drawer" className="expert-drawer" aria-labelledby="expert-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><div><h2 id="expert-title">Réglages Expert</h2><p>Façonnez l’effet visuel.</p></div>
      <button type="button" className="icon-button" aria-label="Fermer les réglages Expert" onClick={onClose} autoFocus><Icon name="close" /></button>
    </header>
    <div className="parameter-groups" role="group" aria-label="Groupes de paramètres">
      {(['Combustion', 'Flux', 'Rendu'] as const).map((entry) => <button type="button" key={entry} aria-pressed={group === entry} onClick={() => setGroup(entry)}>{entry}</button>)}
    </div>
    <div className="parameter-scroll"><fieldset disabled={disabled}><legend>{group === 'Combustion' ? 'Combustion visuelle' : group}</legend>
      {PARAMETERS.filter((descriptor) => descriptor.group === group).map((descriptor) => {
        const id = parameterId(descriptor);
        const value = values[id];
        return <div className="parameter" key={id}>
          <div><label htmlFor={id}>{descriptor.label}</label><output htmlFor={id}>{numberFormat.format(value)}{descriptor.unit && ` ${descriptor.unit}`}</output></div>
          <input type="range" id={id} min={descriptor.min} max={descriptor.max} step={descriptor.step} value={value}
            aria-valuetext={`${value} ${descriptor.unit}`} onChange={(event) => onChange(descriptor, Number(event.target.value))} />
        </div>;
      })}
    </fieldset></div>
    <footer className="expert-footer"><p>Les réglages s’appliquent à la recette courante. La qualité de rendu reste adaptative.</p>
      <button type="button" className="reset-button" disabled={disabled} onClick={onReset}><Icon name="reset" size={16} />Réinitialiser la recette</button>
    </footer>
  </dialog>;
}
