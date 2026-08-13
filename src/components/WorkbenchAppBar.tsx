import type { BackendMode, VolumeQuality } from '../types';
import type { WorkbenchAudienceMode, WorkbenchDensity } from '../workbench/workbenchPreferences';
import {
  usePlanarMetrics,
  useVolumeMetrics,
  type RuntimeMetricsStore,
} from '../metrics/runtimeMetricsStore';
import { PanelIcon } from './ControlPrimitives';

export interface WorkbenchAppBarProps {
  backend: BackendMode;
  isVolume: boolean;
  quality: VolumeQuality;
  paused: boolean;
  emissionEnabled: boolean;
  simulationSpeed: number;
  metricsStore: RuntimeMetricsStore;
  busy: boolean;
  audienceMode: WorkbenchAudienceMode;
  density: WorkbenchDensity;
  profilerDrawerOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onOpenCommandPalette: () => void;
  onToggleAudienceMode: () => void;
  onToggleDensity?: () => void;
  onToggleProfilerDrawer: () => void;
  onTogglePause: () => void;
  onToggleEmission?: () => void;
  onSimulationSpeedChange: (speed: number) => void;
  onResetSimulation?: () => void;
  onApplySixtyHzLook?: () => void;
  onQualityChange?: (quality: VolumeQuality) => void;
  onBackendChange: (backend: BackendMode) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

const QUALITY_OPTIONS: Array<{ id: VolumeQuality; label: string; title: string }> = [
  { id: 'safe', label: 'Perf', title: 'Performance · 60 Hz' },
  { id: 'balanced', label: 'Équil.', title: 'Équilibré' },
  { id: 'reference', label: 'Réf.', title: 'Référence' },
  { id: 'high', label: 'Cinéma', title: 'Cinéma' },
];

function formatSimTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  const frac = Math.floor((safe - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${frac}`;
}

export function WorkbenchAppBar({
  backend,
  isVolume,
  quality,
  paused,
  emissionEnabled,
  simulationSpeed,
  metricsStore,
  busy,
  audienceMode,
  density,
  profilerDrawerOpen,
  canUndo,
  canRedo,
  onOpenCommandPalette,
  onToggleAudienceMode,
  onToggleDensity,
  onToggleProfilerDrawer,
  onTogglePause,
  onToggleEmission,
  onSimulationSpeedChange,
  onResetSimulation,
  onApplySixtyHzLook,
  onQualityChange,
  onBackendChange,
  onUndo,
  onRedo,
}: WorkbenchAppBarProps) {
  const volumeMetrics = useVolumeMetrics(metricsStore);
  const planarMetrics = usePlanarMetrics(metricsStore);
  const simRaw = isVolume ? volumeMetrics.simulatedSeconds : planarMetrics.simulatedSeconds;
  const simulatedSeconds = typeof simRaw === 'number' && Number.isFinite(simRaw) ? simRaw : 0;

  return (
    <header className="workbench-app-bar" aria-label="Barre d’application Flame Lab">
      <div className="workbench-app-bar__cluster">
        <div className="workbench-app-bar__brand">
          <PanelIcon name="flame" size={14} />
          <strong>Flame Lab</strong>
          <span>{isVolume ? '3D' : '2D'}</span>
        </div>
        <nav className="workbench-app-bar__backend" aria-label="Backend">
          <button
            type="button"
            data-active={backend === 'planar2d' ? 'true' : 'false'}
            disabled={busy}
            data-tip="Planar 2D"
            aria-label="Backend Planar 2D"
            onClick={() => onBackendChange('planar2d')}
          >
            2D
          </button>
          <button
            type="button"
            data-active={backend === 'volume3d' ? 'true' : 'false'}
            disabled={busy}
            data-tip="Volume 3D"
            aria-label="Backend Volume 3D"
            onClick={() => onBackendChange('volume3d')}
          >
            3D
          </button>
        </nav>
      </div>

      <div className="workbench-app-bar__cluster workbench-app-bar__cluster--center">
        <button
          type="button"
          className="workbench-app-bar__icon-btn"
          disabled={!canUndo || busy}
          data-tip="Annuler (⌘Z)"
          aria-label="Annuler (Commande Z)"
          aria-keyshortcuts="Meta+Z Control+Z"
          onClick={onUndo}
        >
          ↶
        </button>
        <button
          type="button"
          className="workbench-app-bar__icon-btn"
          disabled={!canRedo || busy}
          data-tip="Rétablir (⇧⌘Z)"
          aria-label="Rétablir (Maj Commande Z)"
          aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
          onClick={onRedo}
        >
          ↷
        </button>

        <div className="workbench-app-bar__transport" role="group" aria-label="Transport simulation">
          {onResetSimulation && (
            <button
              type="button"
              className="workbench-app-bar__icon-btn"
              disabled={busy}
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
            aria-label={paused ? 'Reprendre (Espace)' : 'Pause (Espace)'}
            aria-keyshortcuts="Space"
          >
            <PanelIcon name={paused ? 'play' : 'pause'} size={13} />
            <span className="workbench-app-bar__label">{paused ? 'Play' : 'Pause'}</span>
          </button>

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
        </div>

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
          <div className="workbench-app-bar__quality" role="group" aria-label="Profil de qualité">
            {QUALITY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                data-active={quality === option.id ? 'true' : 'false'}
                disabled={busy}
                onClick={() => onQualityChange(option.id)}
                data-tip={option.title}
                aria-label={option.title}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        {onApplySixtyHzLook && (
          <button
            type="button"
            className="workbench-app-bar__action"
            disabled={busy}
            data-tip={isVolume
              ? 'Preset 60 Hz look : Safe + simu allégée + temporel/RCAS'
              : 'Preset 60 Hz 2D : multigrille allégée, ombre fumée off — grille MAC inchangée'}
            aria-label="Appliquer le preset 60 hertz"
            onClick={onApplySixtyHzLook}
          >
            <PanelIcon name="spark" size={13} />
            <span className="workbench-app-bar__label">60 Hz</span>
          </button>
        )}
      </div>

      <div className="workbench-app-bar__cluster workbench-app-bar__cluster--end">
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
          data-tip="Basculer Création / Labo (L)"
          aria-pressed={audienceMode === 'lab'}
          aria-keyshortcuts="L"
          aria-label={audienceMode === 'creation' ? 'Mode Création (L)' : 'Mode Labo (L)'}
        >
          {audienceMode === 'creation' ? 'Créa.' : 'Labo'}
        </button>
        <button
          type="button"
          className="workbench-app-bar__action"
          data-active={profilerDrawerOpen ? 'true' : 'false'}
          onClick={onToggleProfilerDrawer}
          data-tip="Profiler (P)"
          aria-keyshortcuts="P"
          aria-label="Ouvrir le profiler (P)"
        >
          <PanelIcon name="speed" size={13} />
          <span className="workbench-app-bar__label">Perf</span>
        </button>
        <button
          type="button"
          className="workbench-app-bar__command"
          onClick={onOpenCommandPalette}
          data-tip="Palette de commandes (⌘K)"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label="Ouvrir la palette de commandes (Commande K)"
        >
          <span className="workbench-app-bar__label">⌘K</span>
          <kbd>⌘K</kbd>
        </button>
      </div>
    </header>
  );
}
