import { useState } from 'react';
import { PARAMETERS, parameterId, type ParameterDescriptor, type ParameterValues } from './parameters.ts';
import { Icon } from './Icon.tsx';

import { useStudioDialog } from './useStudioDialog.ts';

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

export function ExpertDrawer({ open, disabled, values, fps, dims, onChange, onClose, onReset }: {
  open: boolean; disabled: boolean; values: ParameterValues;
  fps: number; dims: readonly number[];
  onChange: (descriptor: ParameterDescriptor, value: number) => void; onClose: () => void; onReset: () => void;
}) {
  const dialog = useStudioDialog(open);
  const [group, setGroup] = useState<ParameterDescriptor['group']>('Combustion');
  return <dialog ref={dialog} id="expert-drawer" className="expert-drawer" aria-labelledby="expert-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><div><h2 id="expert-title">Réglages Expert</h2>
      <p className="expert-performance" aria-label="Performances" aria-live="off">
        {fps > 0 ? `${fps} fps` : '— fps'}{dims.length > 0 && ` · Grille ${dims.join(' × ')}`}
      </p>
    </div>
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
    <footer className="expert-footer">
      <button type="button" className="reset-button" disabled={disabled} onClick={onReset}><Icon name="reset" size={16} />Réinitialiser la recette</button>
    </footer>
  </dialog>;
}
