import type { WindGust } from '../core/sim/windGust.ts';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { RENDER_PROFILES, RENDER_PROFILE_IDS, type RenderProfileId } from '../core/renderProfiles.ts';
import { type DomainSteps, DOMAIN_STEP_OPTIONS, DOMAIN_BLOCK_CELLS, DOMAIN_SCALES } from '../core/sim/gridSpec.ts';
import { Icon } from './Icon.tsx';
import { SIMPLE_CONTROLS, SIMPLE_CONTROL_LIMIT, type SimpleControlId, type SimpleControlPositions } from './simpleControls.ts';

const signedPercent = new Intl.NumberFormat('fr-FR', { style: 'percent', signDisplay: 'exceptZero' });

type SliderActions = {
  onChange: (id: SimpleControlId, value: number) => void;
  onPreview: (id: SimpleControlId, value: number) => void;
  onCancel: (id?: SimpleControlId) => void;
};

function SimpleSlider({ id, label, position, onChange, onPreview, onCancel }: SliderActions & {
  id: SimpleControlId; label: string; position: number | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [draft, setDraft] = useState<number | null>(null);
  const cancel = () => {
    if (!edited.current) return;
    edited.current = false;
    onCancel(id);
    setDraft(null);
  };
  const cancelOnWindowBlur = useEffectEvent(cancel);
  const commit = useEffectEvent((value: number) => {
    if (!edited.current) return;
    edited.current = false;
    onChange(id, value);
    setDraft(null);
  });
  useEffect(() => {
    const range = input.current;
    if (!range) return;
    // Native change fires when the pointer releases or a keyboard step is applied.
    const change = () => commit(range.valueAsNumber);
    const blur = () => cancelOnWindowBlur();
    range.addEventListener('change', change);
    window.addEventListener('blur', blur);
    return () => {
      range.removeEventListener('change', change);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const value = draft ?? position;
  const valueText = value === null ? 'personnalisé' : signedPercent.format(value / SIMPLE_CONTROL_LIMIT);
  const inputId = `simple-${id}`;
  return <div className="simple-setting">
    <label htmlFor={inputId}>{label}</label>
    <input ref={input} type="range" id={inputId} min={-SIMPLE_CONTROL_LIMIT} max={SIMPLE_CONTROL_LIMIT} step={1}
      data-custom={value === null || undefined} aria-valuetext={valueText} value={value ?? 0}
      onInput={(event) => {
        const position = event.currentTarget.valueAsNumber;
        edited.current = true;
        setDraft(position);
        onPreview(id, position);
      }}
      onBlur={cancel} onPointerCancel={cancel} />
    <span aria-hidden="true">{valueText}</span>
  </div>;
}

const sections = ['Rendu', 'Domaine', 'Vent', 'Outil'] as const;
type InspectorSection = typeof sections[number];

export function SimpleSettings({ profile, onProfile, fps, qualityControl, toolSelection, toolPanel, windPanel, wireControl, debugField, allowShrink, domainSize, domainScale, domainSteps, cellSize, onDomainAxis, onDomainScale, showGrid, onShowGrid, showHud, onShowHud, disabled, positions, expertOpen, onReset, onOpenExpert, onCancel, ...sliderActions }: SliderActions & {
  fps: number; qualityControl: React.ReactNode; toolSelection: number; toolPanel: React.ReactNode;
  windPanel: React.ReactNode; wireControl: React.ReactNode; debugField: React.ReactNode; allowShrink?: boolean;
  domainSteps?: DomainSteps; cellSize?: number; onDomainAxis?: (axis: number, step: number) => void;
  domainSize?: readonly number[]; domainScale?: number; onDomainScale?: (scale: number) => void;
  showGrid?: boolean; onShowGrid?: (show: boolean) => void;
  profile: RenderProfileId; onProfile: (profile: RenderProfileId) => void; showHud: boolean; onShowHud: (show: boolean) => void;
  disabled: boolean; positions: SimpleControlPositions; expertOpen: boolean;
  onReset: () => void; onOpenExpert: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<InspectorSection>('Rendu');
  useEffect(() => {
    if (toolSelection > 0) {
      setSection('Outil');
      setOpen(true);
    }
  }, [toolSelection]);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    onCancel();
    setOpen(false);
  };
  const closeOnOutsideClick = useEffectEvent(close);
  useEffect(() => {
    if (!open || expertOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) closeOnOutsideClick();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeOnOutsideClick();
      trigger.current?.focus();
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape);
    };
  }, [open, expertOpen]);

  return <div className="inspector-launchers" ref={container} onBlur={(event) => {
    if (open && !expertOpen && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close();
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close();
      trigger.current?.focus();
    }
  }}>
    <button type="button" className="hud surface" hidden={!showHud} title="Rendu, qualité et diagnostic" aria-label="FPS, rendu, qualité et diagnostic"
      aria-expanded={open && section === 'Rendu'} aria-controls="simple-settings" onClick={() => { onCancel(); setSection('Rendu'); setOpen(!(open && section === 'Rendu')); }}>
      {fps > 0 ? fps : '—'} fps
    </button>
    <button type="button" className="wind-trigger surface" aria-label="Réglages du vent" title="Vent et rafales"
      aria-expanded={open && section === 'Vent'} aria-controls="simple-settings" onClick={() => { onCancel(); setSection('Vent'); setOpen(!(open && section === 'Vent')); }}>
      <Icon name="souffle" size={20} />
    </button>
    <button ref={trigger} type="button" className="settings-trigger surface" aria-label="Inspecteur"
      aria-expanded={open} aria-controls="simple-settings" onClick={open ? close : () => setOpen(true)}>
      <Icon name="sliders" size={18} /><span>Inspecteur</span>
    </button>
    <section id="simple-settings" className="simple-settings surface" aria-label="Inspecteur" hidden={!open}>
      <div className="inspector-heading"><strong>Inspecteur</strong>
        <button type="button" aria-label="Fermer l’inspecteur" onClick={() => { close(); trigger.current?.focus(); }}>×</button>
      </div>
      <div role="tablist" aria-label="Propriétés de la scène" className="inspector-tabs">
        {sections.map((name, i) => <button key={name} type="button" role="tab" id={`tab-${name}`}
          aria-selected={section === name} tabIndex={section === name ? 0 : -1} aria-controls={`panel-${name}`}
          onClick={() => { onCancel(); setSection(name); }}
          onKeyDown={event => {
            const offset = { ArrowLeft: -1, ArrowRight: 1, Home: -i, End: sections.length - 1 - i }[event.key];
            if (offset === undefined) return;
            event.preventDefault();
            const next = sections[(i + offset + sections.length) % sections.length];
            onCancel();
            setSection(next);
            document.getElementById(`tab-${next}`)?.focus();
          }}>{name}</button>)}
      </div>
      <div className="inspector-body" role="tabpanel" id="panel-Rendu" aria-labelledby="tab-Rendu" hidden={section !== 'Rendu'}>
        <label className="profile-setting">Profil de rendu
          <select value={profile} disabled={disabled} onChange={(event) => onProfile(event.currentTarget.value as RenderProfileId)}>
            {RENDER_PROFILE_IDS.map((id) => <option key={id} value={id}>{id === 'approx' ? RENDER_PROFILES[id].label : RENDER_PROFILES[id].shortLabel}</option>)}
          </select>
        </label>
        {qualityControl}
        <fieldset className="render-diagnostics"><legend>Diagnostic</legend>
          {debugField}
          <label className="hud-setting"><input type="checkbox" checked={showHud} onChange={event => onShowHud(event.currentTarget.checked)} />Afficher les FPS</label>
        </fieldset>
        {open && section === 'Rendu' && <fieldset disabled={disabled}>
          <legend className="sr-only">Réglages simples</legend>
          {SIMPLE_CONTROLS.filter(control => control.id !== 'wind').map(({ id, label }) => <SimpleSlider key={`${id}-${disabled}`} id={id} label={label}
            position={positions[id]} onCancel={onCancel} {...sliderActions} />)}
        </fieldset>}
      </div>
      <div className="inspector-body" role="tabpanel" id="panel-Domaine" aria-labelledby="tab-Domaine" hidden={section !== 'Domaine'}>
        {domainScale !== undefined && domainSize && <label className="profile-setting">Taille du domaine
          <select value={domainScale} disabled={disabled} onChange={event => onDomainScale?.(Number(event.target.value))}>
            {DOMAIN_SCALES.map(scale => <option key={scale} value={scale}>
              {Math.round(scale*100)} % · {domainSize.map(n => (n*scale/domainScale).toLocaleString('fr-FR',{maximumFractionDigits:2})).join(' × ')} m
            </option>)}
          </select>
        </label>}
        {domainSize && domainSteps && cellSize && ['Largeur', 'Hauteur', 'Profondeur'].map((label, axis) =>
          <label className="profile-setting" key={label}>{label}
            <select value={domainSteps[axis]} disabled={disabled} onChange={event => onDomainAxis?.(axis, Number(event.target.value))}>
              {DOMAIN_STEP_OPTIONS.filter(step => allowShrink || step >= 0).map(step => <option key={step} value={step}>
                {(domainSize[axis] + (step - domainSteps[axis]) * DOMAIN_BLOCK_CELLS * cellSize).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m
              </option>)}
            </select>
          </label>)}
        <label className="hud-setting"><input type="checkbox" checked={showGrid ?? false} onChange={event => onShowGrid?.(event.currentTarget.checked)} />Grille et limites du domaine</label>
        {wireControl}
      </div>
      <div className="inspector-body" role="tabpanel" id="panel-Vent" aria-labelledby="tab-Vent" hidden={section !== 'Vent'}>
        {windPanel}
      </div>

      <div className="inspector-body" role="tabpanel" id="panel-Outil" aria-labelledby="tab-Outil" hidden={section !== 'Outil'}>
        {toolPanel}
      </div>
      <div className="settings-actions">
        <button type="button" disabled={disabled} onClick={onReset}><Icon name="reset" size={16} />Remettre la recette</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={expertOpen} aria-controls="expert-drawer" onClick={onOpenExpert}>Expert</button>
      </div>
    </section>
  </div>;
}

function WindSlider({name, label, unit, initial, min = 0, max, step}: {
  name: string; label: string; unit: string; initial: number; min?: number; max: number; step: number;
}) {
  const [value, setValue] = useState(initial);
  return <div className="wind-slider">
    <label htmlFor={`wind-${name}`}>{label}</label>
    <output htmlFor={`wind-${name}`}>{value.toLocaleString('fr-FR', {maximumFractionDigits: 2})} {unit}</output>
    <input type="hidden" name={name} value={value} />
    <input id={`wind-${name}`} type="range" min={min} max={Math.max(initial, max)} step={step} value={value}
      onChange={event => setValue(event.currentTarget.valueAsNumber)} />
  </div>;
}

export function WindSettings({ wind, gust, supportsGust, onApply, show, onShow, disabled }: {
  gust?: WindGust; supportsGust: boolean;
  wind: readonly [number, number, number]; onApply: (wind: [number, number, number], gust?: WindGust) => void;
  show: boolean; onShow: (value: boolean) => void; disabled: boolean;
}) {
  const [x, y, z] = Math.hypot(...wind) === 0 && gust ? gust.peak : wind;
  const degrees = 180 / Math.PI;
  const horizontal = Math.hypot(x, z);
  const strength = Math.hypot(...wind);
  return <div className="wind-settings">
    <form key={JSON.stringify([wind, gust])} onSubmit={event => {
      event.preventDefault();
      const inputs = new FormData(event.currentTarget);
      const magnitude = Number(inputs.get('strength'));
      const bearing = Number(inputs.get('bearing')) / degrees;
      const elevation = Number(inputs.get('elevation')) / degrees;
      const flat = magnitude * Math.cos(elevation);
      const vector: [number, number, number] = [flat * Math.cos(bearing), magnitude * Math.sin(elevation), flat * Math.sin(bearing)];
      if (vector.some(n => !Number.isFinite(n) || Math.abs(n) > 50)) {
        const input = event.currentTarget.querySelector<HTMLInputElement>('#wind-strength')!;
        input.setCustomValidity('Réduisez la force pour rester dans la limite de 50 m/s² par axe.');
        input.reportValidity();
        return;
      }
      const intensity = Number(inputs.get('intensity'));
      const peak: [number, number, number] = [intensity * Math.cos(elevation) * Math.cos(bearing), intensity * Math.sin(elevation), intensity * Math.cos(elevation) * Math.sin(bearing)];
      onApply(vector, supportsGust && intensity > 0 ? { frequency: Number(inputs.get('frequency')), peak,
        spread: Number(inputs.get('spread')), variation: Number(inputs.get('variation')),
        durationVariation: Number(inputs.get('durationVariation')), gapVariation: Number(inputs.get('gapVariation')) } : undefined);
    }} onInput={event => {
      (event.currentTarget.querySelector<HTMLInputElement>('#wind-strength')!).setCustomValidity('');
    }}>
      <fieldset disabled={disabled}>
        <WindSlider name="bearing" label="Direction" unit="°" initial={Math.round((Math.atan2(z, x) * degrees + 360) % 360)} max={360} step={1} />
        <small>0° vers +X · 90° vers +Z</small>
        <WindSlider name="elevation" label="Inclinaison" unit="°" initial={Math.round(Math.atan2(y, horizontal) * degrees)} min={-90} max={90} step={1} />
        <WindSlider name="strength" label="Force" unit="m/s²" initial={Number(strength.toFixed(5))} max={5} step={0.05} />
        {supportsGust && <>
          <WindSlider name="frequency" label="Rafales par minute" unit="/min" initial={gust?.frequency ?? 12} min={1} max={60} step={1} />
          <WindSlider name="intensity" label="Intensité des rafales" unit="m/s²" initial={gust ? Number(Math.hypot(...gust.peak).toFixed(5)) : 0} max={10} step={0.1} />
          <small>Accélération ajoutée au pic. 0 désactive les rafales.</small>
          <WindSlider name="spread" label="Écart de direction" unit="°" initial={gust?.spread ?? 0} max={180} step={1} />
          <WindSlider name="variation" label="Variation d’intensité" unit="%" initial={gust?.variation ?? 0} max={100} step={1} />
          <WindSlider name="durationVariation" label="Variation de durée" unit="%" initial={gust?.durationVariation ?? 0} max={90} step={1} />
          <WindSlider name="gapVariation" label="Variation de l’accalmie" unit="%" initial={gust?.gapVariation ?? 0} max={90} step={1} />
        </>}
        <button className="surface" type="submit">Appliquer le vent</button>
      </fieldset>
    </form>
    <label className="hud-setting"><input type="checkbox" checked={show} onChange={e => onShow(e.target.checked)} />Direction et force du vent</label>
  </div>;
}
