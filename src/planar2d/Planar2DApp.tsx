import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { EMPTY_PLANAR_METRICS } from './app-shell/appRuntimeDefaults';
import { FlameViewport } from './components/FlameViewport';
import { PlanarControlPanel } from './components/PlanarControlPanel';
import { PanelIcon } from './components/ControlPrimitives';
import { clearPlanarControls, loadPlanarControls, savePlanarControls } from './components/planarControlPersistence';
import { DEFAULT_PLANAR_CONTROLS } from './components/planarControlPresets';
import type { FlameControls, RuntimeStatus, SimulationMetrics } from './types';
import { loadViewportAppearance, saveViewportAppearance, type ViewportAppearance } from './viewport/viewportAppearance';
import './planar2d.css';

/** C60: Planar2D restored from legacy-final as its own page, beside the v2 studio. */
export function Planar2DApp() {
  const [controls, setControls] = useState<FlameControls>(loadPlanarControls);
  const [resetToken, setResetToken] = useState(0);
  const [status, setStatus] = useState<RuntimeStatus>({ phase: 'initializing', message: 'Préparation de la flamme 2D…' });
  const [metrics, setMetrics] = useState<SimulationMetrics>(EMPTY_PLANAR_METRICS);
  const [grid,setGrid] = useState(false);
  const [appearance, setAppearance] = useState<ViewportAppearance>(loadViewportAppearance);

  useEffect(() => {
    const timer = window.setTimeout(() => savePlanarControls(controls), 250);
    return () => window.clearTimeout(timer);
  }, [controls]);
  useEffect(() => { saveViewportAppearance(appearance); }, [appearance]);

  const updateControl = useCallback(<Key extends keyof FlameControls>(key: Key, value: FlameControls[Key]) => {
    setControls((current) => ({ ...current, [key]: value }));
  }, []);
  const reset = useCallback(() => setResetToken((token) => token + 1), []);
  const viewportStyle = { '--viewport-background': appearance.color } as CSSProperties;

  return (
    <main className="app-shell planar2d-shell" data-audience="creation" data-density="compact" data-drawer="closed" data-presentation="false">
      <header className="workbench-app-bar" aria-label="Barre d’application Flame Lab">
        <div className="workbench-app-bar__cluster">
          <a className="workbench-app-bar__brand" href="./" aria-label="Flame Lab, studio 3D">
            <PanelIcon name="flame" size={14} />
            <strong>Flame Lab</strong>
          </a>
          <nav className="workbench-app-bar__backend" aria-label="Mode">
            <a href="./">3D</a>
            <a href="./flamme2d.html" aria-current="page" data-active="true">2D</a>
          </nav>
        </div>
        <div className="workbench-app-bar__cluster">
          <button type="button" className="workbench-app-bar__action" aria-pressed={grid} onClick={() => setGrid(!grid)}>Grille</button>
          <button type="button" className="workbench-app-bar__action" aria-pressed={controls.paused} aria-keyshortcuts="Space"
            onClick={() => updateControl('paused', !controls.paused)}>
            <span className="workbench-app-bar__label">{controls.paused ? 'Play' : 'Pause'}</span>
          </button>
          <button type="button" className="workbench-app-bar__action" onClick={reset}>
            <span className="workbench-app-bar__label">Réinitialiser</span>
          </button>
        </div>
      </header>
      <div className="app-shell__body">
        <section className="viewport-shell" data-background-pattern={appearance.pattern} style={viewportStyle}>
          <FlameViewport showGrid={grid}
            controls={controls}
            backgroundColor={appearance.color}
            resetToken={resetToken}
            onStatus={setStatus}
            onMetrics={setMetrics}
          />
          <div className="viewport-overlay-bottom">
            <div className="visually-hidden" role="status" aria-live="polite">{status.phase === 'ready' ? status.message : ''}</div>
            <div className={`runtime-status runtime-status--${status.phase}`} hidden={status.phase === 'ready'}>
              <span className="status-dot" aria-hidden="true" />
              <span>{status.message}</span>
            </div>
          </div>
        </section>
        <aside className="control-panel" data-audience="creation">
          <PlanarControlPanel
            controls={controls}
            metrics={metrics}
            audienceMode="creation"
            viewportAppearance={appearance}
            onViewportAppearanceChange={setAppearance}
            onChange={updateControl}
            onPreset={(preset) => { setControls({ ...preset }); reset(); }}
            onSwitchBackend={(backend) => { if (backend === 'volume3d') window.location.assign('./'); }}
            onReset={reset}
            onRestore={() => {
              clearPlanarControls();
              setControls({ ...DEFAULT_PLANAR_CONTROLS });
              reset();
            }}
          />
        </aside>
      </div>
    </main>
  );
}
