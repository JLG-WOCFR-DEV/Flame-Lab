import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  DEFAULT_VOLUME_INTERACTION_SETTINGS,
  nextInteractionToolIndex,
  volumeInteractionToolOrder,
  type VolumeInteractionSettings,
  type VolumeInteractionTool,
} from '../interactions/interactionStroke';
import {
  volumeRealismOption,
  type VolumeRealismResolution,
} from '../interactions/realism';
import { PanelIcon, type PanelIconName } from './ControlPrimitives';
import { interactionKeyboardBlocked } from '../workbench/interactionKeyboard';

interface ViewportInteractionPaletteProps {
  tool: VolumeInteractionTool;
  settings: VolumeInteractionSettings;
  realism: VolumeRealismResolution;
  notice: string;
  selectedTargetLabel?: string | null;
  disabled?: boolean;
  preparing?: boolean;
  onToolChange: (tool: VolumeInteractionTool) => void;
  onSettingsChange: (settings: VolumeInteractionSettings) => void;
  onApplyToSelection?: () => void;
}

const TOOL_ITEMS: readonly {
  id: VolumeInteractionTool;
  label: string;
  icon: PanelIconName;
  tip: string;
}[] = [
  { id: 'select', label: 'Sélection', icon: 'pointer', tip: 'Sélection et caméra' },
  { id: 'ignition', label: 'Allumer', icon: 'flame', tip: 'Allumer un objet ou le carburant au sol' },
  { id: 'water', label: 'Eau', icon: 'droplet', tip: 'Eau — Flaque visuelle et refroidissement, sans extinction physique' },
  { id: 'liquid-fuel', label: 'Carburant', icon: 'beaker', tip: 'Carburant — Déposer un film visible au sol. Il ne s’enflamme pas tout seul.' },
  { id: 'flamethrower', label: 'Lance', icon: 'spray', tip: 'Lance — Maintenir pour projeter un jet enflammé vers la cible.' },
] as const;

export function ViewportInteractionPalette({
  tool,
  settings,
  realism,
  notice,
  selectedTargetLabel = null,
  disabled = false,
  preparing = false,
  onToolChange,
  onSettingsChange,
  onApplyToSelection,
}: ViewportInteractionPaletteProps) {
  const settingsId = useId();
  const radiusLabelId = `${settingsId}-radius-label`;
  const intensityLabelId = `${settingsId}-intensity-label`;
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);
  const settingsPanelRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focusIndex, setFocusIndex] = useState(() => (
    Math.max(0, volumeInteractionToolOrder().indexOf(tool))
  ));
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const nextIndex = volumeInteractionToolOrder().indexOf(tool);
    if (nextIndex >= 0) setFocusIndex(nextIndex);
  }, [tool]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (disabled || interactionKeyboardBlocked(event, settingsPanelRef.current, settingsOpen)) return;
      if (event.key.toLowerCase() === 'i' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        const index = Math.max(0, volumeInteractionToolOrder().indexOf(tool));
        setFocusIndex(index);
        buttonRefs.current[index]?.focus();
        return;
      }
      if (event.key !== 'Escape') return;
      if (settingsOpen) {
        event.preventDefault();
        setSettingsOpen(false);
        settingsButtonRef.current?.focus();
      } else if (tool !== 'select') {
        event.preventDefault();
        setFocusIndex(0);
        onToolChange('select');
        buttonRefs.current[0]?.focus();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [disabled, onToolChange, settingsOpen, tool]);

  const handleToolbarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft'
      && event.key !== 'ArrowRight'
      && event.key !== 'Home'
      && event.key !== 'End') return;
    event.preventDefault();
    const nextIndex = nextInteractionToolIndex(focusIndex, event.key);
    setFocusIndex(nextIndex);
    buttonRefs.current[nextIndex]?.focus();
  };

  const activeRealism = volumeRealismOption(realism.active).label;
  const fallback = realism.requested !== realism.active;

  return (
    <div
      className="viewport-interaction-palette"
      data-tool={tool}
      data-fallback={fallback ? 'true' : 'false'}
      data-preparing={preparing ? 'true' : 'false'}
      aria-busy={preparing ? 'true' : undefined}
    >
      <div
        ref={toolbarRef}
        className="viewport-interaction-palette__tools"
        role="toolbar"
        aria-label="Interactions avec les objets"
        aria-keyshortcuts="I"
        aria-disabled={disabled ? 'true' : undefined}
        onKeyDown={handleToolbarKeyDown}
      >
        {TOOL_ITEMS.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => { buttonRefs.current[index] = node; }}
            type="button"
            className="viewport-interaction-palette__tool"
            data-tool={item.id}
            data-active={tool === item.id ? 'true' : 'false'}
            data-tip={item.tip}
            aria-label={item.tip}
            aria-pressed={tool === item.id}
            aria-keyshortcuts={tool === item.id ? 'I' : undefined}
            disabled={disabled}
            tabIndex={focusIndex === index ? 0 : -1}
            onClick={() => {
              setFocusIndex(index);
              onToolChange(item.id);
            }}
          >
            <PanelIcon name={item.icon} />
            <span>{item.label}</span>
          </button>
        ))}
        <span className="viewport-interaction-palette__separator" aria-hidden="true" />
        <button
          ref={settingsButtonRef}
          type="button"
          className="viewport-interaction-palette__settings-toggle"
          data-tip="Rayon et intensité du geste · Échap ferme"
          aria-label="Régler le rayon et l’intensité"
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          disabled={disabled}
          onClick={() => setSettingsOpen((current) => !current)}
        >
          <PanelIcon name="tune" />
        </button>
      </div>

      {settingsOpen && (
        <div ref={settingsPanelRef} id={settingsId} className="viewport-interaction-palette__settings" role="group" aria-label="Réglages du geste">
          <label>
            <span id={radiusLabelId}>
              Rayon <output aria-hidden="true">{settings.radius.toFixed(2)} m</output>
            </span>
            <input
              type="range"
              min="0.05"
              max="3"
              step="0.05"
              value={settings.radius}
              aria-labelledby={radiusLabelId}
              aria-valuetext={`${settings.radius.toFixed(2)} mètres`}
              onChange={(event) => onSettingsChange({
                ...settings,
                radius: Number(event.currentTarget.value),
              })}
            />
          </label>
          <label>
            <span id={intensityLabelId}>
              Intensité <output aria-hidden="true">{settings.amountPerSecond.toFixed(2)}</output>
            </span>
            <input
              type="range"
              min="0.05"
              max="4"
              step="0.05"
              value={settings.amountPerSecond}
              aria-labelledby={intensityLabelId}
              aria-valuetext={settings.amountPerSecond.toFixed(2)}
              onChange={(event) => onSettingsChange({
                ...settings,
                amountPerSecond: Number(event.currentTarget.value),
              })}
            />
          </label>
          {tool === 'flamethrower' && <label className="viewport-interaction-palette__shake">
            <input type="checkbox" checked={settings.cameraShake === true}
              onChange={event => onSettingsChange({ ...settings, cameraShake: event.currentTarget.checked })}
              aria-describedby={`${settingsId}-shake-help`} />
            <span>Tremblement de caméra</span>
          </label>}
          {tool === 'flamethrower' && <p id={`${settingsId}-shake-help`}>Désactivé si vous réduisez les animations.</p>}
          <button
            type="button"
            className="viewport-interaction-palette__reset"
            data-tip="Réinitialiser rayon et intensité"
            onClick={() => onSettingsChange(DEFAULT_VOLUME_INTERACTION_SETTINGS)}
          >
            Valeurs par défaut
          </button>
          <p>Le rayon règle le geste local. Le carburant reste au sol jusqu’à ce qu’une flamme le touche. Réaction visuelle, pas une chimie C1.</p>
        </div>
      )}

      {tool !== 'select' && (
        <div className="viewport-interaction-palette__notice">
          <p role="status" aria-live="polite" aria-atomic="true">
            <strong>{activeRealism}{fallback ? ' (fallback)' : ''}</strong>
            <span>{notice}</span>
          </p>
          {selectedTargetLabel && onApplyToSelection && (
            <button
              type="button"
              className="viewport-interaction-palette__apply-selection"
              disabled={disabled || preparing}
              onClick={onApplyToSelection}
            >
              Appliquer à {selectedTargetLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
