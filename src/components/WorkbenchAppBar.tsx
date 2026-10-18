import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { VolumeQuality } from '../types';
import {
  VOLUME_REALISM_OPTIONS,
  resolveVolumeRealism,
  volumeRealismFallbackMessage,
  type VolumeRealismModelId,
  type VolumeRealismResolution,
} from '../interactions/realism';
import {
  WORKSHOP_CHOICES,
  type WorkshopId,
} from '../app-shell/workshopTransition';
import type { WorkbenchAudienceMode, WorkbenchDensity } from '../workbench/workbenchPreferences';
import {
  usePlanarMetrics,
  useVolumeMetrics,
  type RuntimeMetricsStore,
} from '../metrics/runtimeMetricsStore';
import { PanelIcon } from './ControlPrimitives';
import { VOLUME_QUALITY_OPTIONS } from './volumeQualityOptions';
import { WorkbenchAppBarOverflow } from './WorkbenchAppBarOverflow';

export interface WorkbenchAppBarProps {
  workshop: WorkshopId;
  isVolume: boolean;
  quality: VolumeQuality;
  realism: VolumeRealismResolution;
  paused: boolean;
  emissionEnabled: boolean;
  simulationSpeed: number;
  metricsStore: RuntimeMetricsStore;
  busy: boolean;
  audienceMode: WorkbenchAudienceMode;
  density: WorkbenchDensity;
  profilerDrawerOpen: boolean;
  profilerAvailable?: boolean;
  helpOpen: boolean;
  presentationActive: boolean;
  onOpenCommandPalette: () => void;
  onOpenHelp: () => void;
  onToggleAudienceMode: () => void;
  onToggleDensity?: () => void;
  onToggleProfilerDrawer: () => void;
  onTogglePresentation: () => void;
  onTogglePause: () => void;
  onToggleEmission?: () => void;
  onSimulationSpeedChange: (speed: number) => void;
  onResetSimulation?: () => void;
  onApplySixtyHzLook?: () => void;
  onQualityChange?: (quality: VolumeQuality) => void;
  onRealismChange?: (realism: VolumeRealismModelId) => void;
  onSelectWorkshop: (workshop: WorkshopId) => boolean;
}

function formatSimTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  const frac = Math.floor((safe - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${frac}`;
}

export function WorkbenchAppBar({
  workshop,
  isVolume,
  quality,
  realism,
  paused,
  emissionEnabled,
  simulationSpeed,
  metricsStore,
  busy,
  audienceMode,
  density,
  profilerDrawerOpen,
  profilerAvailable = true,
  helpOpen,
  presentationActive,
  onOpenCommandPalette,
  onOpenHelp,
  onToggleAudienceMode,
  onToggleDensity,
  onToggleProfilerDrawer,
  onTogglePresentation,
  onTogglePause,
  onToggleEmission,
  onSimulationSpeedChange,
  onResetSimulation,
  onApplySixtyHzLook,
  onQualityChange,
  onRealismChange,
  onSelectWorkshop,
}: WorkbenchAppBarProps) {
  const volumeMetrics = useVolumeMetrics(metricsStore);
  const planarMetrics = usePlanarMetrics(metricsStore);
  const workshopButtonRefs = useRef(new Map<WorkshopId, HTMLButtonElement>());
  const returnWorkshopFocusRef = useRef(false);

  useEffect(() => {
    if (!returnWorkshopFocusRef.current || busy) return;
    workshopButtonRefs.current.get(workshop)?.focus();
    returnWorkshopFocusRef.current = false;
  }, [busy, workshop]);

  const selectFromBar = (next: WorkshopId) => {
    if (next === workshop || busy) return;
    const started = onSelectWorkshop(next);
    if (started) returnWorkshopFocusRef.current = true;
  };

  const onWorkshopKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      workshopButtonRefs.current.get(workshop)?.focus();
      return;
    }
    const order = WORKSHOP_CHOICES.map((choice) => choice.id);
    const index = Math.max(0, order.indexOf(workshop));
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % order.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index + order.length - 1) % order.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = order.length - 1;
    if (nextIndex < 0 || order[nextIndex] === workshop) return;
    event.preventDefault();
    selectFromBar(order[nextIndex]);
  };
  const simRaw = isVolume ? volumeMetrics.simulatedSeconds : planarMetrics.simulatedSeconds;
  const simulatedSeconds = typeof simRaw === 'number' && Number.isFinite(simRaw) ? simRaw : 0;

  return (
    <header className="workbench-app-bar" aria-label="Barre d’application Flame Lab">
      <div className="workbench-app-bar__cluster">
        <div className="workbench-app-bar__brand">
          <PanelIcon name="flame" size={14} />
          <strong>Flame Lab</strong>
        </div>
        <div
          className="workbench-app-bar__backend"
          role="radiogroup"
          aria-label="Atelier"
          data-presentation-hide="true"
          hidden={presentationActive}
          inert={presentationActive ? true : undefined}
          onKeyDown={onWorkshopKeyDown}
        >
          {WORKSHOP_CHOICES.map((choice) => {
            const selected = workshop === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                role="radio"
                ref={(node) => {
                  if (node) workshopButtonRefs.current.set(choice.id, node);
                  else workshopButtonRefs.current.delete(choice.id);
                }}
                tabIndex={selected ? 0 : -1}
                data-active={selected ? 'true' : 'false'}
                disabled={busy}
                data-tip={choice.accessibleName}
                aria-label={choice.accessibleName}
                aria-checked={selected}
                onClick={() => selectFromBar(choice.id)}
              >
                {choice.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="workbench-app-bar__cluster workbench-app-bar__cluster--center">
        <div className="workbench-app-bar__transport" role="group" aria-label="Transport simulation">
          {onResetSimulation && (
            <button
              type="button"
              className="workbench-app-bar__icon-btn"
              disabled={busy}
              data-presentation-hide="true"
              hidden={presentationActive}
              data-tip="Réinitialiser la simulation (champs GPU)"
              aria-label="Réinitialiser la simulation"
              onClick={onResetSimulation}
            >
              <PanelIcon name="refresh" size={13} />
            </button>
          )}
          <button
            type="button"
            className="workbench-app-bar__action"
            data-tone={paused ? 'primary' : 'secondary'}
            onClick={onTogglePause}
            data-tip={paused ? 'Reprendre (Espace)' : 'Pause (Espace)'}
            aria-label={paused ? 'Play — Reprendre (Espace)' : 'Pause (Espace)'}
            aria-keyshortcuts="Space"
          >
            <PanelIcon name={paused ? 'play' : 'pause'} size={13} />
            <span className="workbench-app-bar__label">{paused ? 'Play' : 'Pause'}</span>
          </button>

          <WorkbenchAppBarOverflow
            busy={busy}
            simulationSpeed={simulationSpeed}
            timecode={formatSimTimecode(simulatedSeconds)}
            simulatedSeconds={simulatedSeconds}
            isVolume={isVolume}
            densityLabel={density === 'compact'
              ? 'Densité compacte, activer le mode confortable'
              : 'Densité confortable, activer le mode compact'}
            densityPressed={density === 'comfortable'}
            profilerOpen={profilerDrawerOpen}
            profilerAvailable={profilerAvailable}
            presentationActive={presentationActive}
            onResetSimulation={onResetSimulation}
            onSimulationSpeedChange={onSimulationSpeedChange}
            onApplySixtyHzLook={onApplySixtyHzLook}
            onToggleDensity={onToggleDensity}
            onToggleProfilerDrawer={onToggleProfilerDrawer}
            onOpenCommandPalette={onOpenCommandPalette}
          />

          <span
            data-presentation-hide="true"
            hidden={presentationActive}
            inert={presentationActive ? true : undefined}
          >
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
            {formatSimTimecode(simulatedSeconds)}
          </span>
          </span>
        </div>

        <span
          data-presentation-hide="true"
          hidden={presentationActive}
          inert={presentationActive ? true : undefined}
        >
        {isVolume && onToggleEmission && (
          <button
            type="button"
            className="workbench-app-bar__action"
            data-tone={emissionEnabled ? 'danger' : 'primary'}
            onClick={onToggleEmission}
            data-tip={emissionEnabled ? 'Couper l’injection globale' : 'Autoriser l’injection'}
            aria-label={emissionEnabled ? 'Couper injection' : 'Autoriser injection'}
          >
            <PanelIcon name={emissionEnabled ? 'flame-off' : 'flame'} size={13} />
            <span className="workbench-app-bar__label">
              {emissionEnabled ? 'Couper' : 'Injecter'}
            </span>
          </button>
        )}

        {isVolume && onQualityChange && (
          <label
            className="workbench-app-bar__quality-select"
            data-tip="Qualité du volume 3D"
          >
            <PanelIcon name="speed" size={13} />
            <span className="visually-hidden">Qualité du volume 3D</span>
            <select
              value={quality}
              disabled={busy}
              aria-label="Qualité du volume 3D"
              onChange={(event) => onQualityChange(event.currentTarget.value as VolumeQuality)}
            >
              {VOLUME_QUALITY_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
        )}

        {isVolume && onRealismChange && (VOLUME_REALISM_OPTIONS.filter(option => !resolveVolumeRealism(option.id).fallbackReason).length === 1 ? (
          <span
            className="workbench-app-bar__realism-badge"
            role="note"
            tabIndex={0}
            aria-label="Modèle actif : Visuel. Matériau et Réactif sont en préparation."
            data-tip="Matériau et Réactif sont en préparation. Les demandes enregistrées restent conservées dans la scène."
          >
            <PanelIcon name="beaker" size={13} /> Visuel
          </span>
        ) : (
          <label
            className="workbench-app-bar__realism-select"
            data-fallback={realism.requested !== realism.active ? 'true' : 'false'}
            data-tip={volumeRealismFallbackMessage(realism)
              ?? 'Modèle d’interaction et de combustion'}
          >
            <PanelIcon name="beaker" size={13} />
            <span className="visually-hidden">Degré de réalisme physique</span>
            <select
              value={realism.active}
              disabled={busy}
              aria-label="Degré de réalisme physique"
              aria-description={volumeRealismFallbackMessage(realism) ?? undefined}
              onChange={(event) => onRealismChange(
                event.currentTarget.value as VolumeRealismModelId,
              )}
            >
              {VOLUME_REALISM_OPTIONS.filter(option => !resolveVolumeRealism(option.id).fallbackReason).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.compactLabel} · {option.costLabel}
                </option>
              ))}
            </select>
          </label>
        ))}

        {onApplySixtyHzLook && (
          <button
            type="button"
            className="workbench-app-bar__action workbench-app-bar__sixty-hz"
            disabled={busy}
            data-tip={isVolume
              ? 'Preset 60 Hz look : Safe + simulation allégée + netteté RCAS'
              : 'Preset 60 Hz 2D : multigrille allégée, ombre fumée off — grille MAC inchangée'}
            aria-label="Appliquer le preset 60 Hz"
            onClick={onApplySixtyHzLook}
          >
            <PanelIcon name="spark" size={13} />
            <span className="workbench-app-bar__label">60 Hz</span>
          </button>
        )}
        </span>
      </div>

      <div className="workbench-app-bar__cluster workbench-app-bar__cluster--end">
        <button
          type="button"
          className="workbench-app-bar__presentation"
          data-active={presentationActive ? 'true' : 'false'}
          data-tip={presentationActive
            ? 'Revenir à l’édition (Échap)'
            : 'Masquer les panneaux et les guides'}
          aria-pressed={presentationActive}
          aria-keyshortcuts={presentationActive ? 'Escape' : undefined}
          aria-label={presentationActive ? 'Revenir à l’édition (Échap)' : 'Présentation'}
          onClick={onTogglePresentation}
        >
          <PanelIcon name="eye" size={13} />
          <span className="workbench-app-bar__presentation-label">
            {presentationActive ? 'Revenir à l’édition' : 'Présentation'}
          </span>
        </button>
        <span
          data-presentation-hide="true"
          hidden={presentationActive}
          inert={presentationActive ? true : undefined}
        >
        {onToggleDensity && (
          <button
            type="button"
            className="workbench-app-bar__icon-btn"
            data-tip={density === 'compact'
              ? 'Passer en densité confortable'
              : 'Passer en densité compacte'}
            aria-label={density === 'compact'
              ? 'Densité compacte, activer le mode confortable'
              : 'Densité confortable, activer le mode compact'}
            aria-pressed={density === 'comfortable'}
            onClick={onToggleDensity}
          >
            <span aria-hidden="true">{density === 'compact' ? 'Aa' : 'A A'}</span>
          </button>
        )}
        <button
          type="button"
          className="workbench-app-bar__mode"
          data-mode={audienceMode}
          onClick={onToggleAudienceMode}
          data-tip={isVolume ? 'Basculer Simple / Expert (L)' : 'Basculer Création / Labo (L)'}
          aria-pressed={audienceMode === 'lab'}
          aria-keyshortcuts="L"
          aria-label={isVolume
            ? (audienceMode === 'creation' ? 'Mode Simple (L)' : 'Mode Expert (L)')
            : (audienceMode === 'creation' ? 'Mode Création (L)' : 'Mode Labo (L)')}
        >
          {isVolume
            ? (audienceMode === 'creation' ? 'Simple' : 'Expert')
            : (audienceMode === 'creation' ? 'Création' : 'Labo')}
        </button>
        <button
          type="button"
          className="workbench-app-bar__help"
          data-active={helpOpen ? 'true' : 'false'}
          data-tip="Comprendre l’app et la physique des flammes"
          aria-label="Guide — Comprendre Flame Lab"
          aria-haspopup="dialog"
          aria-expanded={helpOpen}
          aria-controls="workbench-help-dialog"
          onClick={onOpenHelp}
        >
          <PanelIcon name="beaker" size={13} />
          <span className="workbench-app-bar__label">Guide</span>
        </button>
        {profilerAvailable && <button
          type="button"
          className="workbench-app-bar__action"
          data-active={profilerDrawerOpen ? 'true' : 'false'}
          onClick={onToggleProfilerDrawer}
          data-tip="Profiler (P)"
          aria-keyshortcuts="P"
          aria-label={profilerDrawerOpen ? 'Fermer le profiler (P)' : 'Ouvrir le profiler (P)'}
        >
          <PanelIcon name="speed" size={13} />
        </button>}
        <button
          type="button"
          className="workbench-app-bar__command"
          onClick={onOpenCommandPalette}
          data-tip="Palette de commandes (⌘K)"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label="Ouvrir la palette de commandes (Commande K)"
        >
          <kbd>⌘K</kbd>
        </button>
        </span>
      </div>
      <p className="workbench-consult-note">
        Consultation sur cet écran. Les commandes restent dans la page. L’atelier confortable commence à 1100 px.
      </p>
    </header>
  );
}
