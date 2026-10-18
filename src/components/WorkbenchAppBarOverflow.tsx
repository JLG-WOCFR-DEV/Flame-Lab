import { useEffect, useRef } from 'react';
import { PanelIcon } from './ControlPrimitives';

export interface WorkbenchAppBarOverflowProps {
  busy: boolean;
  simulationSpeed: number;
  timecode: string;
  simulatedSeconds: number;
  isVolume: boolean;
  densityLabel: string;
  densityPressed: boolean;
  profilerOpen: boolean;
  profilerAvailable?: boolean;
  presentationActive: boolean;
  onResetSimulation?: () => void;
  onSimulationSpeedChange: (speed: number) => void;
  onApplySixtyHzLook?: () => void;
  onToggleDensity?: () => void;
  onToggleProfilerDrawer: () => void;
  onOpenCommandPalette: () => void;
}

/**
 * Compact-width disclosure for transport actions CSS-hidden at ≤900 px.
 * Native details: Tab into the panel, Escape closes and restores focus.
 * Not a role=menu. Présentation stays on the bar, not in this list.
 */
export function WorkbenchAppBarOverflow({
  busy,
  simulationSpeed,
  timecode,
  simulatedSeconds,
  isVolume,
  densityLabel,
  densityPressed,
  profilerOpen,
  profilerAvailable = true,
  presentationActive,
  onResetSimulation,
  onSimulationSpeedChange,
  onApplySixtyHzLook,
  onToggleDensity,
  onToggleProfilerDrawer,
  onOpenCommandPalette,
}: WorkbenchAppBarOverflowProps) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const summaryRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (presentationActive && detailsRef.current) detailsRef.current.open = false;
  }, [presentationActive]);

  const closeAndFocusSummary = () => {
    const node = detailsRef.current;
    if (!node?.open) return;
    node.open = false;
    summaryRef.current?.focus();
  };

  return (
    <details
      ref={detailsRef}
      className="workbench-app-bar__overflow"
      data-presentation-hide="true"
      hidden={presentationActive}
      inert={presentationActive ? true : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault();
          closeAndFocusSummary();
          return;
        }
        const space = event.key === ' ' || event.code === 'Space';
        if (!space) return;
        const target = event.target;
        if (target instanceof HTMLInputElement) return;
        if (
          target === summaryRef.current
          || (target instanceof Node && Boolean(summaryRef.current?.contains(target)))
        ) {
          event.preventDefault();
          return;
        }
        event.stopPropagation();
      }}
    >
      <summary
        ref={summaryRef}
        className="workbench-app-bar__overflow-summary"
        data-tip="Réinitialiser, vitesse, temps simulé et actions masquées"
        aria-label="Plus — Actions de transport masquées"
      >
        <PanelIcon name="tune" size={13} />
        <span className="workbench-app-bar__label">Plus</span>
      </summary>
      <div
        className="workbench-app-bar__overflow-panel"
        role="group"
        aria-label="Actions de transport"
      >
        {onResetSimulation && (
          <button
            type="button"
            className="workbench-app-bar__icon-btn"
            disabled={busy}
            data-tip="Réinitialiser la simulation (champs GPU)"
            aria-label="Réinitialiser la simulation"
            onClick={() => {
              onResetSimulation();
              closeAndFocusSummary();
            }}
          >
            <PanelIcon name="refresh" size={13} />
            <span className="workbench-app-bar__label">Réinitialiser</span>
          </button>
        )}
        <label className="workbench-app-bar__speed" data-tip="Vitesse de simulation (2D et 3D)">
          <span className="workbench-app-bar__speed-value tabular-nums">
            {simulationSpeed.toFixed(2)}×
          </span>
          <input
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={simulationSpeed}
            disabled={busy}
            aria-label="Vitesse de simulation"
            aria-valuetext={`${simulationSpeed.toFixed(2)} fois`}
            onChange={(event) => onSimulationSpeedChange(Number(event.currentTarget.value))}
          />
        </label>
        <span
          className="workbench-app-bar__timecode tabular-nums"
          data-tip="Temps simulé (horloge CPU demandée)"
          aria-label={`Temps simulé ${simulatedSeconds.toFixed(2)} secondes`}
        >
          {timecode}
        </span>
        {onApplySixtyHzLook && (
          <button
            type="button"
            className="workbench-app-bar__action workbench-app-bar__sixty-hz"
            disabled={busy}
            data-tip={isVolume
              ? 'Preset 60 Hz look : Safe + simulation allégée + netteté RCAS'
              : 'Preset 60 Hz 2D : multigrille allégée, ombre fumée off — grille MAC inchangée'}
            aria-label="Appliquer le preset 60 Hz"
            onClick={() => {
              onApplySixtyHzLook();
              closeAndFocusSummary();
            }}
          >
            <PanelIcon name="spark" size={13} />
            <span className="workbench-app-bar__label">60 Hz</span>
          </button>
        )}
        {onToggleDensity && (
          <button
            type="button"
            className="workbench-app-bar__icon-btn"
            data-tip={densityPressed
              ? 'Passer en densité compacte'
              : 'Passer en densité confortable'}
            aria-label={densityLabel}
            aria-pressed={densityPressed}
            onClick={() => {
              onToggleDensity();
              closeAndFocusSummary();
            }}
          >
            <span aria-hidden="true">{densityPressed ? 'A A' : 'Aa'}</span>
            <span className="workbench-app-bar__label">
              {densityPressed ? 'Confortable' : 'Compacte'}
            </span>
          </button>
        )}
        <button
          type="button"
          className="workbench-app-bar__command"
          data-tip="Palette de commandes (⌘K)"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label="Ouvrir la palette de commandes (Commande K)"
          onClick={() => {
            closeAndFocusSummary();
            onOpenCommandPalette();
          }}
        >
          <kbd>⌘K</kbd>
          <span className="workbench-app-bar__label">Palette</span>
        </button>
        {profilerAvailable && <button
          type="button"
          className="workbench-app-bar__action workbench-app-bar__overflow-profiler"
          data-active={profilerOpen ? 'true' : 'false'}
          data-tip="Profiler (P)"
          aria-keyshortcuts="P"
          aria-label={profilerOpen ? 'Fermer le profiler (P)' : 'Ouvrir le profiler (P)'}
          onClick={() => {
            onToggleProfilerDrawer();
            closeAndFocusSummary();
          }}
        >
          <PanelIcon name="speed" size={13} />
          <span className="workbench-app-bar__label">Profiler</span>
        </button>}
      </div>
    </details>
  );
}
