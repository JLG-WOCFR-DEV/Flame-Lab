import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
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
import {ViewportInteractionSettings} from './ViewportInteractionSettings';

interface ViewportInteractionPaletteProps {
  burstControl?:ReactNode;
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
  matchHeight?: number;
  matchMinimum?: number;
  matchMaximum?: number;
  matchSelectionActive?: boolean;
  onMatchHeightChange?: (height:number) => void;
}

const TOOL_ITEMS: readonly {
  id: VolumeInteractionTool;
  label: string;
  icon: PanelIconName;
  tip: string;
}[] = [
  { id: 'select', label: 'Sélection', icon: 'pointer', tip: 'Sélection et caméra' },
  { id: 'ignition', label: 'Allumer', icon: 'flame', tip: 'Allumer un objet ou le carburant au sol' },
  { id: 'match', label: 'Allumette', icon: 'spark', tip: 'Allumette — Approcher une petite flamme VFX ; molette pour sa hauteur.' },
  { id: 'water', label: 'Eau', icon: 'droplet', tip: 'Eau — Étouffe visuellement — pas une extinction physique' },
  { id: 'breath', label: 'Souffle', icon: 'wind', tip: 'Souffle — Glisser puis relâcher pour une impulsion visuelle de 0,4 s.' },
  { id: 'liquid-fuel', label: 'Carburant', icon: 'beaker', tip: 'Carburant — Déposer un film visible au sol. Il ne s’enflamme pas tout seul.' },
  { id: 'flamethrower', label: 'Lance', icon: 'spray', tip: 'Lance — Maintenir pour projeter un jet enflammé vers la cible.' },
] as const;

function selectionActionLabel(tool:VolumeInteractionTool,label:string,active:boolean):string {
  if(tool==='breath')return `Souffler à droite de ${label}`;
  if(tool!=='match')return `Appliquer à ${label}`;
  return active?'Retirer l’allumette':`Approcher de ${label}`;
}

export function ViewportInteractionPalette({
  burstControl,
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
  matchHeight=1.37, matchMinimum=.82, matchMaximum=12.7, matchSelectionActive=false, onMatchHeightChange,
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
      data-match-height={tool==='match'?matchHeight:undefined}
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
          <ViewportInteractionSettings tool={tool} settings={settings} onSettingsChange={onSettingsChange}
            settingsId={settingsId} radiusLabelId={radiusLabelId} intensityLabelId={intensityLabelId}
            matchHeight={matchHeight} matchMinimum={matchMinimum} matchMaximum={matchMaximum}
            onMatchHeightChange={onMatchHeightChange} />
        </div>
      )}

      {burstControl}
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
              {selectionActionLabel(tool,selectedTargetLabel,matchSelectionActive)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
