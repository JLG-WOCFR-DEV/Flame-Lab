import { createPortal } from 'react-dom';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { WindOrientation } from '../core/persistence/index.ts';
import { getPreset } from '../core/presets.ts';
import type { WindGust } from '../core/sim/windGust.ts';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { RENDER_PROFILES, RENDER_PROFILE_IDS, type RenderProfileId } from '../core/renderProfiles.ts';
import { type DomainSteps, DOMAIN_STEP_OPTIONS, DOMAIN_BLOCK_CELLS, DOMAIN_SCALES } from '../core/sim/gridSpec.ts';
import { Icon } from './Icon.tsx';
import { SIMPLE_CONTROLS, SIMPLE_CONTROL_LIMIT, type SimpleControlId, type SimpleControlPositions } from './simpleControls.ts';
import { matchesWindPreset, WIND_IDLE_FREQUENCY, windPresetPatch, windPresetsFor, type WindPresetState, type WindPresetValues } from './windPresets.ts';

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

const sections = ['Flamme', 'Domaine', 'Vent', 'Outil'] as const;
type InspectorSection = typeof sections[number];

export function SimpleSettings({ fireChoices, toolSelection, toolPanel, windPanel, wireControl, allowShrink, domainSize, domainScale, domainSteps, cellSize, onDomainAxis, onDomainScale, showGrid, onShowGrid, disabled, positions, expertOpen, onReset, onOpenExpert, onCancel, ...sliderActions }: SliderActions & {
  toolSelection: number; toolPanel: React.ReactNode; fireChoices?: React.ReactNode;
  windPanel: React.ReactNode; wireControl: React.ReactNode; allowShrink?: boolean;
  domainSteps?: DomainSteps; cellSize?: number; onDomainAxis?: (axis: number, step: number) => void;
  domainSize?: readonly number[]; domainScale?: number; onDomainScale?: (scale: number) => void;
  showGrid?: boolean; onShowGrid?: (show: boolean) => void;
  disabled: boolean; positions: SimpleControlPositions; expertOpen: boolean;
  onReset: () => void; onOpenExpert: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<InspectorSection>('Flamme');
  useEffect(() => {
    // C169: choosing a tool prepares its options without opening the inspector;
    // opening it stays a deliberate second action.
    if (toolSelection > 0) setSection('Outil');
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
    <button type="button" className="wind-trigger surface" aria-label="Réglages du vent" title="Vent et rafales"
      aria-expanded={open && section === 'Vent'} aria-controls="panel-Vent" onClick={() => { onCancel(); setSection('Vent'); setOpen(!(open && section === 'Vent')); }}>
      <Icon name="souffle" size={20} />
    </button>
    <button ref={trigger} type="button" className="settings-trigger surface" aria-label="Inspecteur" title="Inspecteur : réglages de la recette"
      aria-expanded={open} aria-controls="simple-settings" onClick={open ? close : () => setOpen(true)}>
      <Icon name="sliders" size={18} />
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
      <div className="inspector-body" role="tabpanel" id="panel-Flamme" aria-labelledby="tab-Flamme" hidden={section !== 'Flamme'}>
        {open && section === 'Flamme' && <fieldset disabled={disabled}>
          <legend className="sr-only">Réglages simples</legend>
          {SIMPLE_CONTROLS.filter(control => control.id !== 'wind').map(({ id, label }) => <SimpleSlider key={`${id}-${disabled}`} id={id} label={label}
            position={positions[id]} onCancel={onCancel} {...sliderActions} />)}
          {fireChoices}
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

/** Graphics options live apart from the scene inspector, on the left of the header. */
export function GraphicsSettings({ fps, showHud, onShowHud, profile, onProfile, qualityControl, debugField, disabled }: {
  fps: number; showHud: boolean; onShowHud: (show: boolean) => void;
  profile: RenderProfileId; onProfile: (profile: RenderProfileId) => void;
  qualityControl: React.ReactNode; debugField: React.ReactNode; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeOutside = useEffectEvent(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) closeOutside();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  return <div className="graphics-launcher" ref={container} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" className="graphics-trigger surface" title="Rendu, qualité et diagnostic"
      aria-label="FPS, rendu, qualité et diagnostic" aria-expanded={open} aria-controls="graphics-settings" onClick={() => setOpen(!open)}>
      <Icon name="gauge" size={18} />{showHud && <span className="graphics-fps">{fps > 0 ? fps : '—'} fps</span>}
    </button>
    <section id="graphics-settings" className="simple-settings graphics-settings surface" aria-label="Graphismes" hidden={!open}>
      <div className="inspector-heading"><strong>Graphismes</strong>
        <button type="button" aria-label="Fermer les graphismes" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button>
      </div>
      <div className="inspector-body">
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
      </div>
    </section>
  </div>;
}

type WindValues = WindPresetValues & WindOrientation;

const WIND_FORCE_MAX = 5;
const WIND_FORCE_STEP = 0.05;
const WIND_CENTER = 6;
const GUST_SPREAD_MAX = 180;
const GUST_VARIATION_MAX = 100;
const GUST_TIMING_VARIATION_MAX = 90;
const DEGREES_PER_RADIAN = 180 / Math.PI;

function windVector(heading: number, tilt: number, magnitude: number): WindGust['peak'] {
  return [
    magnitude * Math.cos(tilt) * Math.cos(heading), magnitude * Math.sin(tilt),
    magnitude * Math.cos(tilt) * Math.sin(heading),
  ];
}

function windOrientationFromVector([x, y, z]: WindGust['peak']): WindOrientation {
  return {
    bearing: (Math.atan2(z, x) * DEGREES_PER_RADIAN + 360) % 360,
    elevation: Math.atan2(y, Math.hypot(x, z)) * DEGREES_PER_RADIAN,
  };
}

function windValuesFromOrientation({ bearing, elevation }: WindOrientation, strength: number, intensity: number, gust?: WindGust): WindValues {
  return {
    bearing: Math.round(bearing),
    elevation: Math.round(elevation),
    strength: Number(strength.toFixed(5)),
    intensity: Number(intensity.toFixed(5)),
    frequency: gust?.frequency ?? WIND_IDLE_FREQUENCY,
    spread: gust?.spread ?? 0,
    variation: gust?.variation ?? 0,
    durationVariation: gust?.durationVariation ?? 0,
    gapVariation: gust?.gapVariation ?? 0,
  };
}

function WindPresetButtons({ recipe, current, supportsGust, onSelect }: {
  recipe: FlameEngine['presetId']; current: WindPresetState; supportsGust: boolean;
  onSelect: (preset: WindPresetValues) => void;
}) {
  const presets = windPresetsFor(getPreset(recipe));
  const active = presets.find(preset => matchesWindPreset(preset, current, supportsGust))?.label;
  return <div className="wind-presets" role="group" aria-label="Préréglages de vent">
    {presets.map(({ label, ...preset }) => <button key={label} type="button" aria-pressed={active === label}
      onClick={() => { if (active !== label) onSelect(preset); }}>{label}</button>)}
  </div>;
}

function needleWidth(force: number, scale: number) {
  const reach = Math.min(1, force / scale);
  return `calc(${reach * 50}% + ${WIND_CENTER * (1 - 2 * reach)}px)`;
}

function WindArrow({
  core, gust, canEditGust, intensity, onIntensity, frequency, onFrequency, spread, onSpread,
  variation, onVariation, durationVariation, onDurationVariation, gapVariation, onGapVariation,
  bearing, strength, elevation, onTilt, onChange,
}: {
  core: FlameEngine; gust?: WindGust; canEditGust: boolean; intensity: number; onIntensity: (value: number) => void;
  frequency: number; onFrequency: (value: number) => void;
  spread: number; onSpread: (degrees: number) => void;
  variation: number; onVariation: (percent: number) => void;
  durationVariation: number; onDurationVariation: (percent: number) => void;
  gapVariation: number; onGapVariation: (percent: number) => void;
  elevation: number; onTilt: (degrees: number) => void;
  bearing: number; strength: number; onChange: (angle: number, force?: number) => void;
}) {
  const [tilting, setTilting] = useState(false);
  const [gustMode, setGustMode] = useState<'intensity' | 'frequency' | 'spread' | 'variation' | 'durationVariation' | 'gapVariation' | null>(null);
  const [spreadSide, setSpreadSide] = useState(1);
  const [draggingPeak, setDraggingPeak] = useState(false);
  const editingGust = gustMode !== null || draggingPeak;
  const tuningFrequency = gustMode === 'frequency';
  const tuningSpread = gustMode === 'spread';
  const variationModes = ['variation', 'durationVariation', 'gapVariation'] as const;
  const sideView = tilting && !tuningSpread;
  const [gustX, , gustZ] = gust?.peak ?? [0, 0, 0];
  const gustBearing = Math.hypot(gustX, gustZ) > 1e-8 ? Math.atan2(gustZ, gustX) * 180 / Math.PI : bearing;
  const settings = {
    frequency: { label: 'Fréquence des rafales', value: frequency, min: 1, max: Math.max(60, frequency), step: 1, unit: '/min', change: onFrequency },
    intensity: { label: 'Intensité des rafales', value: intensity, min: 0, max: Math.max(10, intensity), step: 0.1, unit: 'm/s²', change: onIntensity },
    spread: { label: 'Écart de direction des rafales', value: spread, min: 0, max: GUST_SPREAD_MAX, step: 1, unit: '°', change: onSpread },
    variation: {
      label: 'Variation d’intensité des rafales', shortLabel: 'Variation d’intensité', value: variation,
      min: 0, max: GUST_VARIATION_MAX, step: 1, unit: '%', change: onVariation,
    },
    durationVariation: {
      label: 'Variation de durée des rafales', shortLabel: 'Variation de durée',
      value: durationVariation, min: 0, max: GUST_TIMING_VARIATION_MAX,
      step: 1, unit: '%', change: onDurationVariation,
    },
    gapVariation: {
      label: 'Variation de l’accalmie', shortLabel: 'Variation de l’accalmie',
      value: gapVariation, min: 0, max: GUST_TIMING_VARIATION_MAX,
      step: 1, unit: '%', change: onGapVariation,
    },
  };
  const setting = settings[gustMode ?? 'intensity'];
  const { value, min, max, step } = setting;
  const editWidth = tuningSpread ? needleWidth(1, 1) : needleWidth(value - min, max - min);
  const editAngle = tuningSpread ? gustBearing + spreadSide * spread : sideView ? -elevation : bearing;
  const start = useRef({ y: 0, angle: 0 });
  const dial = useRef<HTMLButtonElement>(null);
  const liveNeedle = useRef<HTMLSpanElement>(null);
  const scale = gust ? Math.max(strength, WIND_FORCE_MAX) + Math.hypot(...gust.peak) : WIND_FORCE_MAX;
  useEffect(() => {
    const needle = liveNeedle.current;
    if (!needle) return;
    if (editingGust) {
      needle.hidden = false;
      needle.style.width = editWidth;
      needle.style.transform = `rotate(${editAngle}deg)`;
      return;
    }
    if (!gust) return;
    const draw = () => {
      const [x, y, z] = core.effectiveWind ?? core.flow.wind;
      const magnitude = Math.hypot(x, y, z);
      const horizontal = Math.hypot(x, z);
      const angle = sideView ? -Math.atan2(y, horizontal) : Math.atan2(z, x);
      needle.hidden = magnitude < 1e-8 || (!sideView && horizontal < 1e-8);
      needle.style.width = needleWidth(magnitude, scale);
      needle.style.transform = `rotate(${angle}rad)`;
    };
    draw();
    return core.onMetrics(draw);
  }, [core, gust, scale, sideView, editingGust, editWidth, editAngle]);
  function aim(event: React.PointerEvent<HTMLButtonElement>) {
    if (tilting && !editingGust) {
      onTilt(Math.max(-90, Math.min(90, Math.round(start.current.angle + start.current.y - event.clientY))));
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const z = event.clientY - box.top - box.height / 2;
    const radius = Math.hypot(x, z);
    if (tuningSpread) {
      if (radius <= WIND_CENTER) return;
      const angle = Math.atan2(z, x) * 180 / Math.PI;
      const offset = ((angle - gustBearing + 540) % 360) - 180;
      setSpreadSide(offset < 0 ? -1 : 1);
      onSpread(Math.round(Math.abs(offset)));
      return;
    }
    const fraction = Math.max(0, Math.min(1, (radius - WIND_CENTER) / (box.width / 2 - 2 * WIND_CENTER)));
    if (editingGust) {
      setting.change(Math.min(max, Number((min + Math.round(fraction * (max - min) / step) * step).toFixed(1))));
      return;
    }
    const force = Math.min(WIND_FORCE_MAX, Math.round(fraction * scale / WIND_FORCE_STEP) * WIND_FORCE_STEP);
    onChange(radius <= WIND_CENTER ? bearing : (Math.round(Math.atan2(z, x) * 180 / Math.PI) + 360) % 360, Number(force.toFixed(2)));
  }
  return <div className="wind-dial"><button ref={dial} type="button" role="slider" className="wind-arrow"
    aria-label={editingGust ? `${setting.label} dans la scène` : tilting ? 'Inclinaison du vent dans la scène' : 'Direction du vent dans la scène'}
    aria-valuemin={editingGust ? min : tilting ? -90 : 0} aria-valuemax={editingGust ? max : tilting ? 90 : 360} aria-valuenow={editingGust ? value : tilting ? elevation : bearing} aria-valuetext={editingGust ? `${value} ${setting.unit}` : `${tilting ? elevation : bearing} degrés, ${strength} m/s²`}
    title={tuningSpread ? 'Faites pivoter la flèche bleue pour régler l’écart maximal' : editingGust ? `Tirez la flèche bleue · ${setting.label}` : tilting ? "Glissez vers le haut ou le bas pour incliner le vent" : "Tirez pour renforcer le vent, ramenez au centre pour le calmer · Page haut/bas pour la force"}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      start.current = { y: event.clientY, angle: elevation };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (event.target instanceof Element && event.target.closest('.wind-tip') && !editingGust) {
        setDraggingPeak(true);
      } else {
        aim(event);
      }
    }}
    onLostPointerCapture={() => setDraggingPeak(false)}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) aim(event); }}
    onKeyDown={event => {
      if (editingGust) {
        const delta = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: 10 * step, PageDown: -10 * step }[event.key];
        if (delta === undefined && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        event.stopPropagation();
        setting.change(delta === undefined ? (event.key === 'Home' ? min : max) : Math.max(min, Math.min(max, Number((value + delta).toFixed(1)))));
        return;
      }
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'PageUp' ? WIND_FORCE_STEP : -WIND_FORCE_STEP;
        const next = Math.min(Math.max(strength, WIND_FORCE_MAX), strength + step);
        onChange(bearing, Math.max(0, Number(next.toFixed(2))));
        return;
      }
      const delta = { ArrowLeft: -1, ArrowUp: 1, ArrowRight: 1, ArrowDown: -1 }[event.key];
      if (delta === undefined && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      event.stopPropagation();
      if (tilting) {
        onTilt(delta === undefined ? (event.key === 'Home' ? -90 : 90) : Math.max(-90, Math.min(90, elevation + delta)));
        return;
      }
      onChange(delta === undefined ? (event.key === 'Home' ? 0 : 360) : (bearing + delta + 360) % 360);
    }}>
    {tuningSpread && <span className="wind-spread-sector" aria-hidden="true" style={{
      background: `conic-gradient(from ${gustBearing - spread + 90}deg, #8ed8ee33 ${2 * spread}deg, transparent 0deg)`,
    }} />}
    <span className="wind-axis-x" aria-hidden="true">{sideView ? '0°' : '+X'}</span><span className="wind-axis-z" aria-hidden="true">{sideView ? '−90°' : '+Z'}</span>
    <span className="wind-needle" aria-hidden="true" style={{
      width: tuningSpread ? needleWidth(1, 1) : sideView && !gust ? '32%' : needleWidth(strength, scale),
      transform: `rotate(${tuningSpread ? gustBearing : sideView ? -elevation : bearing}deg)`,
    }} />
    {(gust || editingGust) && <span ref={liveNeedle} aria-hidden="true" className="wind-needle wind-live">
      <span className="wind-tip" title={tuningSpread ? 'Pivoter pour régler l’écart maximal' : `Tirer pour régler · ${setting.label}`} />
    </span>}
  </button>
    <button type="button" className="wind-tilt-toggle" aria-label="Incliner la flèche du vent" aria-pressed={tilting}
      onClick={() => { setGustMode(null); setTilting(!tilting); }}>Incliner · {elevation}°</button>
    {canEditGust && <button type="button" className="wind-live-key wind-tilt-toggle" aria-label="Régler la flèche des rafales" aria-pressed={gustMode === 'intensity'}
      onClick={() => setGustMode(gustMode === 'intensity' ? null : 'intensity')}>Rafales · {intensity.toLocaleString('fr-FR')} m/s²</button>}
    {canEditGust && <button type="button" className="wind-live-key wind-tilt-toggle" aria-label="Régler la fréquence des rafales" aria-pressed={tuningFrequency}
      onClick={() => setGustMode(tuningFrequency ? null : 'frequency')}>Fréquence · {frequency}/min</button>}
    {canEditGust && <button type="button" className="wind-live-key wind-tilt-toggle" aria-pressed={tuningSpread}
      onClick={() => {
        setGustMode(tuningSpread ? null : 'spread');
        if (!tuningSpread) dial.current?.focus();
      }}>Écart de direction · {spread}°</button>}
    {canEditGust && variationModes.map(mode => {
      const active = gustMode === mode;
      const control = settings[mode];
      return <button key={mode} type="button" className="wind-live-key wind-tilt-toggle" aria-pressed={active}
        onClick={() => {
          setGustMode(active ? null : mode);
          if (!active) dial.current?.focus();
        }}>{control.shortLabel} · {control.value.toLocaleString('fr-FR')} %</button>;
    })}
  </div>;
}

export function WindSettings({ mount, core, wind, gust, orientation, supportsGust, onApply, show, onShow, disabled }: {
  mount: HTMLDivElement | null; gust?: WindGust; orientation?: WindOrientation; supportsGust: boolean;
  core: FlameEngine; wind: WindGust['peak']; onApply: (wind: WindGust['peak'], gust?: WindGust, orientation?: WindOrientation) => void;
  show: boolean; onShow: (value: boolean) => void; disabled: boolean;
}) {
  const strength = Math.hypot(...wind);
  const intensity = gust ? Math.hypot(...gust.peak) : 0;
  const signature = JSON.stringify([wind, gust, orientation]);
  const [draft, setDraft] = useState<{
    signature: string; values: WindValues;
  }>();
  const currentDraft = draft?.signature === signature ? draft : undefined;
  const stillOrientation = strength === 0 ? orientation : undefined;
  const direction = stillOrientation
    ? windVector(stillOrientation.bearing / DEGREES_PER_RADIAN, stillOrientation.elevation / DEGREES_PER_RADIAN, 1)
    : strength > 0 ? wind : gust?.peak ?? wind;
  const currentOrientation = stillOrientation ?? windOrientationFromVector(direction);
  const values = currentDraft?.values ?? windValuesFromOrientation(currentOrientation, strength, intensity, gust);

  function apply(next: WindValues, steady: WindGust['peak'], updatedGust: WindGust | undefined, angles: WindOrientation) {
    const still = steady.every(component => component === 0);
    const wind: WindGust['peak'] = still ? [0, 0, 0] : steady;
    const orientation = still ? angles : undefined;
    onApply(wind, updatedGust, orientation);
    setDraft({ signature: JSON.stringify([wind, updatedGust, orientation]), values: next });
  }

  function change(name: keyof WindValues, value: number, force?: number) {
    if (value === values[name] && (force === undefined || force === values.strength)) return;
    const next = { ...values, [name]: value };
    if (force !== undefined) next.strength = force;
    const bearing = next.bearing / DEGREES_PER_RADIAN;
    const elevation = next.elevation / DEGREES_PER_RADIAN;
    const vector = (magnitude: number, heading = bearing) => windVector(heading, elevation, magnitude);
    const rotate = ([x, y, z]: readonly number[]): [number, number, number] => {
      const radius = Math.hypot(x, z);
      return [radius * Math.cos(bearing), y, radius * Math.sin(bearing)];
    };
    const tilt = ([x, y, z]: readonly number[]) => vector(Math.hypot(x, y, z), x || z ? Math.atan2(z, x) : bearing);
    let steady = name === 'elevation' ? tilt(wind) : name === 'bearing' && strength > 0 ? rotate(wind) : vector(next.strength);
    if (force !== undefined && strength > 0) {
      for (let axis = 0; axis < 3; axis++) steady[axis] = steady[axis] / strength * force;
    }
    let peak = name === 'elevation' && gust ? tilt(gust.peak) : name === 'bearing' && gust ? rotate(gust.peak) : vector(next.intensity);
    if (name === 'frequency' || name === 'spread' || name === 'variation' || name === 'durationVariation' || name === 'gapVariation') {
      steady = [...wind];
      if (gust) peak = [...gust.peak];
    }
    if (name === 'intensity') {
      steady = [...wind];
      if (gust) {
        const [x, y, z] = gust.peak;
        const ratio = next.intensity / Math.hypot(x, y, z);
        peak = [x * ratio, y * ratio, z * ratio];
      }
    }
    if (steady.some(component => Math.abs(component) > 50)) return;
    const updatedGust = supportsGust && next.intensity > 0 ? { frequency: next.frequency, peak,
      spread: next.spread, variation: next.variation, durationVariation: next.durationVariation, gapVariation: next.gapVariation } : undefined;
    const orientation = name === 'bearing' || name === 'elevation' ? { ...currentOrientation, [name]: value } : currentOrientation;
    apply(next, steady, updatedGust, orientation);
  }
  function slider(name: keyof WindValues, label: string, unit: string, min: number, max: number, step: number) {
    return <div className="wind-slider">
      <label htmlFor={`wind-${name}`}>{label}</label>
      <output htmlFor={`wind-${name}`}>{values[name].toLocaleString('fr-FR', {maximumFractionDigits: 2})} {unit}</output>
      <input id={`wind-${name}`} type="range" min={min} max={Math.max(values[name], max)} step={step}
        value={values[name]} onChange={event => change(name, event.currentTarget.valueAsNumber)} />
    </div>;
  }
  return <div className="wind-settings">
    {mount && show && !disabled && createPortal(<WindArrow
      core={core} gust={gust} canEditGust={supportsGust}
      frequency={values.frequency} onFrequency={value => change('frequency', value)}
      intensity={values.intensity} onIntensity={value => change('intensity', value)}
      spread={values.spread} onSpread={value => change('spread', value)}
      variation={values.variation} onVariation={value => change('variation', value)}
      durationVariation={values.durationVariation} onDurationVariation={value => change('durationVariation', value)}
      gapVariation={values.gapVariation} onGapVariation={value => change('gapVariation', value)}
      bearing={values.bearing} strength={values.strength} elevation={values.elevation}
      onTilt={angle => change('elevation', angle)} onChange={(angle, force) => change('bearing', angle, force)}
    />, mount)}
      <fieldset disabled={disabled}>
        <WindPresetButtons recipe={core.presetId} current={{ ...values, wind, peak: gust?.peak, strength, intensity }}
          supportsGust={supportsGust} onSelect={preset => {
            const { wind, gust } = windPresetPatch(preset, direction, supportsGust);
            apply({ ...values, ...preset }, wind, gust, currentOrientation);
          }} />
        {slider('bearing', 'Direction', '°', 0, 360, 1)}
        <small>0° vers +X · 90° vers +Z</small>
        {slider('elevation', 'Inclinaison', '°', -90, 90, 1)}
        {slider('strength', 'Force', 'm/s²', 0, WIND_FORCE_MAX, WIND_FORCE_STEP)}
        {supportsGust && <>
          {slider('frequency', 'Rafales par minute', '/min', 1, 60, 1)}
          {slider('intensity', 'Intensité des rafales', 'm/s²', 0, 10, 0.1)}
          <small>Accélération ajoutée au pic. 0 désactive les rafales.</small>
          {slider('spread', 'Écart de direction', '°', 0, GUST_SPREAD_MAX, 1)}
          {slider('variation', 'Variation d’intensité', '%', 0, GUST_VARIATION_MAX, 1)}
          {slider('durationVariation', 'Variation de durée', '%', 0, GUST_TIMING_VARIATION_MAX, 1)}
          {slider('gapVariation', 'Variation de l’accalmie', '%', 0, GUST_TIMING_VARIATION_MAX, 1)}
        </>}
      </fieldset>
    <label className="hud-setting"><input type="checkbox" checked={show} onChange={e => onShow(e.target.checked)} />Direction et force du vent</label>
  </div>;
}
