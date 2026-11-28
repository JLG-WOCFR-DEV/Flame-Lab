import { useMemo, useState } from 'react';
import type { FlamePreset } from '../core/presets.ts';
import { filterParameters, parametersFromPreset, parameterId, type ParameterDescriptor, type ParameterValues } from './parameters.ts';
import { Icon } from './Icon.tsx';

import { useStudioDialog } from './useStudioDialog.ts';

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

export function ExpertDrawer({ preset, onResetParameter, open, disabled, values, fps, dims, onChange, onClose, onReset }: {
  preset: FlamePreset; onResetParameter: (descriptor: ParameterDescriptor) => void;
  open: boolean; disabled: boolean; values: ParameterValues;
  fps: number; dims: readonly number[];
  onChange: (descriptor: ParameterDescriptor, value: number) => void; onClose: () => void; onReset: () => void;
}) {
  const dialog = useStudioDialog(open);
  const [group, setGroup] = useState<ParameterDescriptor['group']>('Combustion');
  const [query, setQuery] = useState('');
  const defaults = useMemo(() => parametersFromPreset(preset), [preset]);
  const results = filterParameters(group, query);
  const searching = Boolean(query.trim());
  return <dialog ref={dialog} id="expert-drawer" className="expert-drawer" aria-labelledby="expert-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><div><h2 id="expert-title">Réglages Expert</h2>
      <p className="expert-performance" aria-label="Performances" aria-live="off">
        {fps > 0 ? `${fps} fps` : '— fps'}{dims.length > 0 && ` · Grille ${dims.join(' × ')}`}
      </p>
    </div>
      <button type="button" className="icon-button" aria-label="Fermer les réglages Expert" onClick={onClose} autoFocus><Icon name="close" /></button>
    </header>
    <label className="parameter-search">Rechercher un paramètre
      <input type="search" value={query} placeholder="Nom ou groupe" onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); onClose(); }
        }} />
    </label>
    <div hidden={searching} className="parameter-groups" role="group" aria-label="Groupes de paramètres">
      {(['Combustion', 'Flux', 'Rendu'] as const).map((entry) => <button type="button" key={entry} aria-pressed={group === entry} onClick={() => setGroup(entry)}>{entry}</button>)}
    </div>
    <div className="parameter-scroll"><fieldset disabled={disabled}><legend>{searching ? 'Résultats' : group === 'Combustion' ? 'Combustion visuelle' : group}</legend>
      {results.length === 0 && <p role="status">Aucun paramètre trouvé.</p>}
      {results.map((descriptor) => {
        const id = parameterId(descriptor);
        const value = values[id];
        const modified = value !== defaults[id];
        return <div className="parameter" key={id} data-modified={modified || undefined}>
          <div><label htmlFor={id}>{descriptor.label}</label>{modified && <button type="button" className="parameter-reset" aria-label={`Rétablir ${descriptor.label} à ${numberFormat.format(defaults[id])}`}
            onClick={() => { document.getElementById(id)?.focus(); onResetParameter(descriptor); }}>↺</button>}
            <output htmlFor={id}>{numberFormat.format(value)}{descriptor.unit && ` ${descriptor.unit}`}</output></div>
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
