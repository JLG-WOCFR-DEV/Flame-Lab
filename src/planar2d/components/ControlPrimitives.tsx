import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { formatParameterAriaValue, formatParameterValue } from './parameterDescriptors';

interface SliderProps {
  className?: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  unit?: string;
  digits?: number;
  /** Optional spoken value; units are included automatically when provided. */
  valueText?: string | ((value: number) => string);
  disabled?: boolean;
  describedBy?: string;
}

export type PanelIconName =
  | 'flame'
  | 'flame-off'
  | 'pause'
  | 'play'
  | 'stop'
  | 'copy'
  | 'speed'
  | 'spark'
  | 'scene'
  | 'file'
  | 'backdrop'
  | 'plume'
  | 'volume'
  | 'wind'
  | 'eye'
  | 'shield'
  | 'beaker'
  | 'grid'
  | 'cube'
  | 'trash'
  | 'download'
  | 'upload'
  | 'camera'
  | 'refresh'
  | 'plus'
  | 'undo'
  | 'redo'
  | 'home'
  | 'pointer'
  | 'droplet'
  | 'tune'
  | 'spray';

const PANEL_ICONS: Record<PanelIconName, ReactNode> = {
  flame: (
    <path d="M12 3c1.5 3 1 5.5-.5 7.2A4.5 4.5 0 0 1 12 21a6 6 0 0 0 5.5-8.7C16 8.5 14.5 6.5 12 3Zm-2.2 9.8c.8-1.3 1.1-2.6.9-4-.9 1.2-2.2 2.5-2.2 4.4a3.3 3.3 0 0 0 1.3-.4Z" />
  ),
  'flame-off': (
    <>
      <path d="M12 3c1.5 3 1 5.5-.5 7.2A4.5 4.5 0 0 1 12 21a6 6 0 0 0 5.5-8.7C16 8.5 14.5 6.5 12 3Z" />
      <path d="M4 4l16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  pause: (
    <>
      <rect x="7" y="5" width="3.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5L8 5.5Z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  copy: (
    <path d="M8 3h11a2 2 0 0 1 2 2v11h-2V5H8V3Zm-3 5h11a2 2 0 0 1 2 2v11H7a2 2 0 0 1-2-2V8Zm2 2v9h9v-9H7Z" />
  ),
  speed: (
    <>
      <path d="M4.5 18a8 8 0 1 1 15 0h-2.2a5.8 5.8 0 1 0-10.6 0H4.5Z" />
      <path d="m12 13.2 4.1-4.1 1.1 1.1-4.1 4.1a1.6 1.6 0 1 1-1.1-1.1Z" />
    </>
  ),
  spark: (
    <path d="M12 2.5 13.2 9 19.5 12 13.2 15 12 21.5 10.8 15 4.5 12 10.8 9 12 2.5Z" />
  ),
  file: (
    <path d="M7 2.8h7.4L19 7.4V21.2H7V2.8Zm7.2 1.7v3.2H17.6L14.2 4.5ZM9 11.2h6.2v1.6H9v-1.6Zm0 3.1h6.2v1.6H9v-1.6Zm0 3.1h4.4v1.6H9v-1.6Z" />
  ),
  backdrop: (
    <>
      <path d="M3.2 3.8h17.6v12.6H3.2V3.8Zm2 2v8.6h13.6V5.8H5.2Z" />
      <path d="M7.4 12.6 10.2 8.4h3.6l2.8 4.2H7.4Z" />
      <path d="M5.4 18.2h13.2v2H5.4v-2Z" />
    </>
  ),
  plume: (
    <path d="M10.4 21.2c-3-2.2-4.6-5.2-4.6-8.4 0-4.1 2.7-7.2 6.4-9.4.2 2.8-.6 4.8-2.1 6.6-1.2 1.4-1.4 2.5-.6 3.6.9 1.2 2.6 1.6 3.8.8 1.6 1.8 2.5 3.8 2.5 6 0 .3 0 .5-.1.8h-5.3Zm4.2-7.2c-.8.3-1.7.1-2.5-.5-.3-.2-.4-.5-.1-.9.5-.8 1-1.7 1.4-2.8 1.3 1.2 1.9 2.6 1.2 4.2Z" />
  ),
  volume: (
    <>
      <path d="m12 3.4 6.2 3.4v7.4L12 17.6 5.8 14.2V6.8L12 3.4Zm0 2.1L7.8 7.7v5.2L12 15.3l4.2-2.4V7.7L12 5.5Z" />
      <path d="M3.6 19.4 8 12.8l1.3.8-3.6 5.8H3.6Zm5.4 0 3.2-4.8 1 .8-2.5 4H9Z" />
    </>
  ),
  scene: (
    <path d="m12 3 8 4.2v9.6L12 21l-8-4.2V7.2L12 3Zm0 2.2L7 7.8l5 2.6 5-2.6-5-2.6Zm-6 4.2v6.2l5 2.6V12L6 9.4Zm7 8.8 5-2.6V9.4L13 12v6.2Z" />
  ),
  wind: (
    <path d="M4 8h9.5a2 2 0 1 0-1.8-2.8l-1.8-.8A4 4 0 1 1 13.5 10H4V8Zm0 4h14a3 3 0 1 1-2.7 4.3l1.8-.8A1 1 0 1 0 18 14H4v-2Zm0 4h7v2H4v-2Z" />
  ),
  eye: (
    <path d="M2.8 12S6.2 6.5 12 6.5 21.2 12 21.2 12 17.8 17.5 12 17.5 2.8 12 2.8 12Zm3 0c1.4 1.8 3.5 3.5 6.2 3.5s4.8-1.7 6.2-3.5C16.8 10.2 14.7 8.5 12 8.5S7.2 10.2 5.8 12Zm6.2 2.3a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6Z" />
  ),
  shield: (
    <path d="M12 2.8 20 6v5.4c0 4.8-3.2 8.2-8 9.8-4.8-1.6-8-5-8-9.8V6l8-3.2Zm0 2.1L6 7.3v4.1c0 3.5 2.2 6.1 6 7.5 3.8-1.4 6-4 6-7.5V7.3l-6-2.4Z" />
  ),
  beaker: (
    <path d="M8 3h8v2h-1v4.3l4.3 7.4A2.2 2.2 0 0 1 17.4 20H6.6a2.2 2.2 0 0 1-1.9-3.3L9 9.3V5H8V3Zm3 6.8-2.2 3.7h6.4L13 9.8V5h-2v4.8Zm-3.4 5.7-1.2 2.2c-.1.1 0 .3.2.3h10.8c.2 0 .3-.2.2-.3l-1.2-2.2H7.6Z" />
  ),
  grid: (
    <path d="M4 4h7v7H4V4Zm2 2v3h3V6H6Zm7-2h7v7h-7V4Zm2 2v3h3V6h-3ZM4 13h7v7H4v-7Zm2 2v3h3v-3H6Zm7-2h7v7h-7v-7Zm2 2v3h3v-3h-3Z" />
  ),
  cube: (
    <path d="m12 2.8 8 4.4v9.6l-8 4.4-8-4.4V7.2l8-4.4Zm0 2.3L7 7.8l5 2.7 5-2.7-5-2.7Zm-6 4.5v6l5 2.8v-6.1L6 9.6Zm7 8.8 5-2.8v-6l-5 2.7v6.1Z" />
  ),
  trash: (
    <path d="M9 4h6l.8 2H20v2h-1.2l-1 12H6.2l-1-12H4V6h4.2L9 4Zm1.2 4-.7 10h5l-.7-10h-3.6Z" />
  ),
  download: (
    <path d="M12 3v10.2l3.2-3.2 1.3 1.3L12 17 7.5 11.3l1.3-1.3 3.2 3.2V3h1.5ZM5 19h14v2H5v-2Z" />
  ),
  upload: (
    <path d="M12 17V6.8L8.8 10 7.5 8.7 12 4l4.5 4.7-1.3 1.3L13.5 6.8V17H12ZM5 19h14v2H5v-2Z" />
  ),
  camera: (
    <path d="M9 5h6l1.2 2H20v12H4V7h3.8L9 5Zm3 4.2A3.8 3.8 0 1 0 15.8 13 3.8 3.8 0 0 0 12 9.2Z" />
  ),
  refresh: (
    <path d="M19 12a7 7 0 1 1-2-4.9V4h2v5h-5V7h2.2A5 5 0 1 0 17 12h2Z" />
  ),
  plus: (
    <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z" />
  ),
  undo: (
    <path d="M8.4 7.2 4.2 11.4 8.4 15.6l1.3-1.3-1.9-1.9H14a4.2 4.2 0 1 1 0 8.4h-1.2v2H14a6.2 6.2 0 1 0 0-12.4H7.8l1.9-1.9-1.3-1.3Z" />
  ),
  redo: (
    <path d="M15.6 7.2 19.8 11.4 15.6 15.6l-1.3-1.3 1.9-1.9H10a4.2 4.2 0 1 0 0 8.4h1.2v2H10a6.2 6.2 0 1 1 0-12.4h6.2l-1.9-1.9 1.3-1.3Z" />
  ),
  home: (
    <>
      <path d="M4.4 6.2h15.2v11.6H4.4V6.2Zm1.8 1.8v8h11.6v-8H6.2Z" />
      <path d="M11.2 9.4h1.6v5.2h-1.6V9.4Zm-1.8 1.8h5.2v1.6H9.4v-1.6Z" />
    </>
  ),
  pointer: (
    <path d="M5 3.4 19.2 12l-6.1 1.2 3.3 6-2.3 1.3-3.2-6-4 4L5 3.4Zm2.2 4.2.9 6.8 2.1-2.1 3.4-.7-6.4-4Z" />
  ),
  droplet: (
    <path d="M12 2.6s6 6.8 6 11.6a6 6 0 0 1-12 0C6 9.4 12 2.6 12 2.6Zm0 3.4c-1.8 2.4-4 5.8-4 8.2a4 4 0 0 0 8 0c0-2.4-2.2-5.8-4-8.2Z" />
  ),
  tune: (
    <>
      <path d="M4 6h7v2H4V6Zm11 0h5v2h-5V6ZM4 11h2v2H4v-2Zm6 0h10v2H10v-2ZM4 16h9v2H4v-2Zm13 0h3v2h-3v-2Z" />
      <circle cx="13" cy="7" r="2.4" />
      <circle cx="8" cy="12" r="2.4" />
      <circle cx="15" cy="17" r="2.4" />
    </>
  ),
  spray: (
    <>
      <path d="M7 19c2.2-1.1 3.4-3.4 3.6-6.2.2-2.2-.4-4.4-1.6-6.3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M11 19c1.8-2.2 2.6-5.1 2.3-8.1C13 8.2 12 5.8 10.2 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M14.5 18.6c1.6-2.6 2.2-5.6 1.7-8.6-.4-2.3-1.5-4.4-3.2-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M5.5 14.5 4 20h6.2c.7-2.1.4-4.2-.7-5.8-1-1.3-2.4-2-4-2.2Z" />
    </>
  ),
};

export function PanelIcon({
  name,
  size = 16,
}: {
  name: PanelIconName;
  size?: number;
}) {
  return (
    <svg
      className="panel-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {PANEL_ICONS[name]}
    </svg>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: PanelIconName;
  label: string;
  /** When true, hide the text label (keep accessible name via aria-label). */
  iconOnly?: boolean;
  tone?: 'primary' | 'secondary' | 'danger' | 'text';
}

export function IconButton({
  icon,
  label,
  iconOnly = false,
  tone = 'secondary',
  className = '',
  type = 'button',
  title,
  ...rest
}: IconButtonProps) {
  const toneClass = tone === 'primary'
    ? 'primary-button'
    : tone === 'danger'
      ? 'danger-button'
      : tone === 'text'
        ? 'text-button'
        : 'secondary-button';
  // data-tip drives the unified CSS tooltip; never set native `title`
  // (browser tooltip stacks with our ::after and flips placement).
  const tip = typeof title === 'string' && title.trim() ? title : label;
  return (
    <button
      type={type}
      className={`icon-button ${toneClass} ${iconOnly ? 'icon-button--icon-only' : ''} ${className}`.trim()}
      aria-label={label}
      data-tip={tip}
      {...rest}
    >
      <PanelIcon name={icon} />
      {!iconOnly && <span className="icon-button__label">{label}</span>}
    </button>
  );
}

export function SliderPrimitive({
  className = '',
  label,
  value,
  min,
  max,
  step,
  onChange,
  unit = '',
  digits = 2,
  valueText,
  disabled = false,
  describedBy,
}: SliderProps) {
  const inputId = useId();
  const displayUnit = unit.trim();
  const formattedValue = formatParameterValue(value, {
    digits,
    unit: displayUnit || undefined,
  });
  const accessibleValue = typeof valueText === 'function'
    ? valueText(value)
    : valueText ?? formatParameterAriaValue(value, {
      label,
      digits,
      unit: displayUnit || undefined,
    });
  const range = max - min;
  const fill = range > 0
    ? Math.min(100, Math.max(0, ((value - min) / range) * 100))
    : 0;
  const sliderStyle = {
    '--slider-fill': `${fill}%`,
  } as CSSProperties;

  return (
    <div className={`control-row slider-row ${className}`.trim()}>
      <label className="slider-row__label" htmlFor={inputId}>{label}</label>
      <output className="slider-row__value" htmlFor={inputId}>
        <span>{formattedValue.replace(displayUnit ? ` ${displayUnit}` : '', '')}</span>
        {displayUnit && <span className="slider-row__unit">{displayUnit}</span>}
      </output>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={accessibleValue}
        aria-disabled={disabled || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        style={sliderStyle}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          if (disabled) return;
          onChange(Number(event.currentTarget.value));
        }}
      />
    </div>
  );
}

/** Backwards-compatible name used by existing panels. */
export const Slider = SliderPrimitive;

const DIALKIT_DECORATIVE_SLIDER_SELECTOR = [
  '.dialkit-slider-hashmarks',
  '.dialkit-slider-fill',
  '.dialkit-slider-handle',
  '.dialkit-slider-label',
  '.dialkit-slider-value',
].join(',');

function syncDialKitPointerSlider(slider: HTMLElement): void {
  const directInput = slider.querySelector<HTMLInputElement>('.dialkit-slider-input');
  if (!directInput) {
    slider.setAttribute('aria-hidden', 'true');
    slider.dataset.flameLabPointerSlider = 'hidden';
    return;
  }

  // DialKit temporarily mounts a text input for direct numeric entry. Keep it
  // named and reachable; only the decorative track/labels stay hidden then.
  slider.removeAttribute('aria-hidden');
  slider.dataset.flameLabPointerSlider = 'direct-input';
  const label = slider.querySelector<HTMLElement>('.dialkit-slider-label')?.textContent?.trim()
    || 'paramètre';
  directInput.setAttribute('aria-label', `Saisie directe : ${label}`);
  directInput.setAttribute('inputmode', 'decimal');
  directInput.dataset.flameLabDirectInput = 'true';
  slider.querySelectorAll<HTMLElement>(DIALKIT_DECORATIVE_SLIDER_SELECTOR).forEach((node) => {
    node.setAttribute('aria-hidden', 'true');
    node.dataset.flameLabSliderDecoration = 'true';
  });
}

function restoreDialKitPointerSlider(slider: HTMLElement): void {
  if (slider.dataset.flameLabPointerSlider) {
    slider.removeAttribute('aria-hidden');
    delete slider.dataset.flameLabPointerSlider;
  }
  slider.querySelectorAll<HTMLElement>('[data-flame-lab-slider-decoration="true"]').forEach((node) => {
    node.removeAttribute('aria-hidden');
    delete node.dataset.flameLabSliderDecoration;
  });
  slider.querySelectorAll<HTMLInputElement>('[data-flame-lab-direct-input="true"]').forEach((input) => {
    input.removeAttribute('aria-label');
    input.removeAttribute('inputmode');
    delete input.dataset.flameLabDirectInput;
  });
}

/**
 * DialKit 1.4.3 sliders are pointer-only divs. The bridge keeps that visual
 * surface for pointer authoring, hides it from assistive technology, and
 * exposes the native ranges passed as children as the sole slider semantics.
 * Focus reveal (clip-path → overlay) is styled in `styles/dialkit-host.css`.
 */
export function DialKitAccessibleSliderLayer({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = layerRef.current?.closest<HTMLElement>('.dialkit-inline-host');
    if (!host) return undefined;

    const sync = () => {
      host.querySelectorAll<HTMLElement>('.dialkit-slider').forEach(syncDialKitPointerSlider);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      host.querySelectorAll<HTMLElement>('.dialkit-slider').forEach(restoreDialKitPointerSlider);
    };
  }, []);

  return (
    <div ref={layerRef} className="dialkit-accessible-sliders" role="group" aria-label={label}>
      {children}
    </div>
  );
}

/**
 * Compact “?” affordance: long pedagogy lives in `data-tip`, not permanent prose.
 * Prefer this over multi-line `.control-note` blocks (roadmap A3).
 */
export function ControlHelp({
  tip,
  label = 'Aide',
}: {
  tip: string;
  label?: string;
}) {
  if (!tip.trim()) return null;
  return (
    <button
      type="button"
      className="control-help"
      aria-label={label}
      data-tip={tip}
    >
      <span aria-hidden="true">?</span>
    </button>
  );
}

interface ControlSectionProps {
  title: string;
  children: ReactNode;
  /** When false, section starts collapsed. Default true. */
  defaultOpen?: boolean;
  /** Optional trailing control (e.g. Reset) — does not toggle collapse. */
  action?: ReactNode;
  /** Long help text shown via tooltip on a “?” chip next to the title. */
  hint?: string;
}

/** Collapsible accordion section for dense parameter panels. */
export function ControlSection({
  title,
  children,
  defaultOpen = true,
  action,
  hint,
}: ControlSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="control-section" data-open={open ? 'true' : 'false'}>
      <div className="control-section__header">
        <button
          type="button"
          className="control-section__toggle"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="control-section__chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <h3>{title}</h3>
        </button>
        {hint ? (
          <div className="control-section__hint">
            <ControlHelp tip={hint} label={`Aide · ${title}`} />
          </div>
        ) : null}
        {action && (
          <div className="control-section__action">
            {action}
          </div>
        )}
      </div>
      {open && (
        <div id={contentId} className="control-stack" role="region" aria-label={title}>
          {children}
        </div>
      )}
    </section>
  );
}

/** Compact text reset control for accordion headers / rows. */
export function ResetButton({
  label = 'Réinit.',
  onClick,
  disabled,
}: {
  label?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="reset-chip"
      disabled={disabled}
      onClick={onClick}
      data-tip={label}
      aria-label={label}
    >
      {label}
    </button>
  );
}
