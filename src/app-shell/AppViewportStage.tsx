import {
  lazy,
  Suspense,
  useCallback,
  useState,
  type CSSProperties,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { FlameViewportHandle } from '../components/FlameViewport';
import { PerformanceHud } from '../components/PerformanceHud';
import { DebugViewLegend } from '../components/DebugViewLegend';
import { ViewportToolbar } from '../components/ViewportToolbar';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import type { VolumeOperationToken } from '../operations/volumeOperationCoordinator';
import type {
  BackendMode,
  FlameControls,
  RuntimeStatus,
  VolumeControls,
  VolumeQuality,
} from '../types';
import { FLAME_LAB_VERSION } from '../version';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import type { PerformanceScenarioIdentity } from '../hooks/usePerformanceScenario';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
import { usePlanarMetrics } from '../metrics/runtimeMetricsStore';
import {
  viewportPatternInk,
  type ViewportAppearance,
} from '../viewport/viewportAppearance';

const FlameViewport = lazy(async () => {
  const module = await import('../components/FlameViewport');
  return { default: module.FlameViewport };
});

const VolumeFireViewport = lazy(async () => {
  const module = await import('../components/VolumeFireViewport');
  return { default: module.VolumeFireViewport };
});

export interface AppViewportStageProps {
  backend: BackendMode;
  status: RuntimeStatus;
  metricsStore: RuntimeMetricsStore;
  planarControls: FlameControls;
  planarResetToken: number;
  volumeControls: VolumeControls;
  volumeQuality: VolumeQuality;
  volumeCaptureToken: number;
  volumeViewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  planarViewportRef: MutableRefObject<FlameViewportHandle | null>;
  workspace: VolumeSceneWorkspace;
  operation: {
    active: VolumeOperationToken | null;
    busy: VolumeOperationBusyState;
  };
  performanceScenario: PerformanceScenarioIdentity;
  appearance: ViewportAppearance;
  /** When true, long profiler panels leave the HUD for the workbench drawer. */
  profilerDrawerOpen?: boolean;
  /** Création = quiet chrome (status strip owns metrics); Labo = full HUD. */
  audienceMode?: 'creation' | 'lab';
  debugLegendVisible?: boolean;
  onDebugLegendVisibleChange?: (visible: boolean) => void;
  onCameraFollowChange?: (enabled: boolean) => void;
  createDebugSnapshot(): AgentDebugSnapshot;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
}

function BackendViewportFallback() {
  return <canvas className="flame-canvas" aria-hidden="true" />;
}

function PlanarMetricsCaption({ metricsStore }: { metricsStore: RuntimeMetricsStore }) {
  const metrics = usePlanarMetrics(metricsStore);
  return <>MILESTONE 0.3 · MAC 768² · {metrics.pressureLevels || '—'} NIVEAUX MG</>;
}

function ViewportTitle({
  isVolume,
  metricsStore,
  quality,
  emitterCount,
}: {
  isVolume: boolean;
  metricsStore: RuntimeMetricsStore;
  quality: VolumeQuality;
  emitterCount: number;
}) {
  if (!isVolume) {
    return (
      <header className="title-block title-block--compact">
        <p className="eyebrow"><PlanarMetricsCaption metricsStore={metricsStore} /></p>
        <h1>Planar2D</h1>
      </header>
    );
  }
  const grid = VOLUME_QUALITY_PROFILES[quality].grid;
  return (
    <header className="title-block title-block--compact">
      <p className="eyebrow">
        {FLAME_LAB_VERSION} · {grid.join('×')} · {emitterCount} ém.
      </p>
      <h1>Volume3D</h1>
    </header>
  );
}

function VolumeOperationOverlays({ busy }: { busy: VolumeOperationBusyState }) {
  return (
    <>
      {busy.collisionValidation && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Validation collision en cours</strong>
          <span>Les readbacks restent ponctuels et déclenchés uniquement par cette opération.</span>
        </div>
      )}
      {busy.browserBaseline && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Baseline navigateur en cours</strong>
          <span>La scène utilisateur sera restaurée à la fin de la campagne.</span>
        </div>
      )}
      {busy.apertureCalibration && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Sweep des apertures en cours</strong>
          <span>Cinq clamps sont comparés ; la scène utilisateur sera restaurée à la fin.</span>
        </div>
      )}
      {busy.smallCellStudy && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Étude petites cellules en cours</strong>
          <span>Les voisinages recouvrants et l’oracle conservatif sont calculés dans un Worker, sans modifier le solveur actif.</span>
        </div>
      )}
      {busy.smallCellGpuRhs && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Validation RHS GPU en cours</strong>
          <span>Les chemins clamp et redistribution sont rejoués sur le même champ, puis comparés au miroir CPU.</span>
        </div>
      )}
      {busy.ownershipCsr && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Diagnostic ownership CSR en cours</strong>
          <span>Le RHS brut est lu, le finalize ownership est forcé une fois, puis la divergence GPU est comparée au miroir CPU.</span>
        </div>
      )}
      {busy.pressureConvergence && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Convergence de pression en cours</strong>
          <span>Le même RHS et le même warm start sont rejoués pour plusieurs nombres d’itérations Jacobi.</span>
        </div>
      )}
      {busy.rigidMotionCampaign && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Campagne de mouvement rigide en cours</strong>
          <span>La trajectoire avance au temps simulé, mesure plusieurs phases puis restaure la scène et les champs préservés.</span>
        </div>
      )}
      {busy.rigidMotionDiagnostic && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Diagnostic de paroi mobile en cours</strong>
          <span>La vitesse, la fumée et la divergence sont lues ponctuellement puis comparées à la vitesse rigide couplée.</span>
        </div>
      )}
      {busy.geometricAperture && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Référence géométrique en cours</strong>
          <span>Les contours de faces sont assemblés dans un Worker puis comparés au champ réellement utilisé par le solveur.</span>
        </div>
      )}
    </>
  );
}

function ViewportInteractionHint({
  isVolume,
  zoom,
}: {
  isVolume: boolean;
  zoom: number;
}) {
  if (isVolume) {
    return (
      <div
        className="interaction-hint"
        data-tip="Orbit drag · molette zoom · overlay ? pour ZQSD · N debug · Espace pause"
      >
        <span>Orbit · Zoom</span>
        <span data-tip="Overlay caméra en haut à gauche">Caméra</span>
      </div>
    );
  }
  return (
    <div
      className="interaction-hint"
      data-tip={isPlanarMacDensifyEnabled()
        ? 'Molette = crop UV · au focus MAC 1024² (reset honnête) · glisser pan · double-clic full · overlay ?'
        : 'Molette = crop UV (grille inchangée) · glisser pan · double-clic full · overlay ?'}
    >
      <span>Placement</span>
      <span aria-label={`Échelle ${Math.round(zoom * 100)} pour cent`}>
        {Math.round(zoom * 100)}%
      </span>
    </div>
  );
}

export function AppViewportStage({
  backend,
  status,
  metricsStore,
  planarControls,
  planarResetToken,
  volumeControls,
  volumeQuality,
  volumeCaptureToken,
  volumeViewportRef,
  planarViewportRef,
  workspace,
  operation,
  performanceScenario,
  appearance,
  profilerDrawerOpen = false,
  audienceMode = 'creation',
  debugLegendVisible = true,
  onDebugLegendVisibleChange,
  onCameraFollowChange,
  createDebugSnapshot,
  setStatus,
}: AppViewportStageProps) {
  const isVolume = backend === 'volume3d';
  const quietChrome = audienceMode === 'creation';
  const { state, actions, history } = workspace;
  const [planarZoom, setPlanarZoom] = useState(1);
  const [planarResolution, setPlanarResolution] = useState(768);
  const captureGpuPassProfile = useCallback(async (options?: { sampleCount?: number }) => {
    if (isVolume) {
      const viewport = volumeViewportRef.current;
      if (!viewport) throw new Error('Volume3D n’est pas encore prêt pour le profilage GPU.');
      return await viewport.captureGpuPassProfile(options);
    }
    const viewport = planarViewportRef.current;
    if (!viewport) throw new Error('Planar2D n’est pas encore prêt pour le profilage GPU.');
    return await viewport.captureGpuPassProfile(options);
  }, [isVolume, volumeViewportRef, planarViewportRef]);
  const operationBlocksSurface = operation.busy.any && operation.active?.kind !== 'scene';
  const viewportStyle = {
    '--viewport-background': appearance.color,
    '--viewport-pattern-ink': viewportPatternInk(appearance.color),
  } as CSSProperties;

  return (
    <section
      className="viewport-shell"
      data-baseline-busy={operationBlocksSurface ? 'true' : 'false'}
      data-background-pattern={appearance.pattern}
      data-audience={audienceMode}
      data-quiet-chrome={quietChrome ? 'true' : 'false'}
      style={viewportStyle}
      aria-label="Simulation WebGPU de flamme"
    >
      <Suspense fallback={<BackendViewportFallback />}>
        {isVolume ? (
          <VolumeFireViewport
            key={`volume-${state.runtimeGeneration}`}
            ref={volumeViewportRef}
            controls={volumeControls}
            backgroundColor={appearance.color}
            quality={volumeQuality}
            resetToken={state.resetToken}
            captureToken={volumeCaptureToken}
            emitterCommand={state.emitterCommand}
            initialSceneSnapshot={state.pendingRestore}
            onInitialSceneRestored={actions.handleInitialSceneRestored}
            onStatus={setStatus}
            onMetrics={metricsStore.publishVolume}
            onEmitterInfo={actions.setEmitterScene}
            onEmitterTransformStart={(emitterId: string) => {
              const name = state.emitterScene.emitters.find((item) => item.id === emitterId)?.model.name;
              history.record(`Déplacer ${name ?? 'un émetteur'}`, `emitter:${emitterId}:transform`);
            }}
          />
        ) : (
          <FlameViewport
            ref={planarViewportRef}
            controls={planarControls}
            backgroundColor={appearance.color}
            resetToken={planarResetToken}
            onStatus={setStatus}
            onMetrics={metricsStore.publishPlanar}
            onViewChange={(view) => {
              setPlanarZoom(view.zoom);
              if (typeof view.resolution === 'number' && view.resolution > 0) {
                setPlanarResolution(view.resolution);
              }
            }}
          />
        )}
      </Suspense>
      <div className="viewport-backdrop-pattern" aria-hidden="true" />

      <div className="viewport-overlay-top">
        {!quietChrome && (
          <ViewportTitle
            isVolume={isVolume}
            metricsStore={metricsStore}
            quality={volumeQuality}
            emitterCount={state.emitterScene.emitters.length}
          />
        )}
        {/* Création: metrics live in the bottom status strip (quieter viewport).
            Labo / Profiler drawer: full PerformanceHud. */}
        {!quietChrome && (
          <PerformanceHud
            backend={backend}
            quality={volumeQuality}
            metricsStore={metricsStore}
            phase={status.phase}
            scenarioKey={performanceScenario.key}
            scenarioLabel={performanceScenario.label}
            detailPlacement={profilerDrawerOpen ? 'drawer' : 'hud'}
            onCreateAgentDebugSnapshot={createDebugSnapshot}
            onCaptureGpuPassProfile={captureGpuPassProfile}
            onDownloadSnapshot={() => window.__FLAME_LAB_TEST_API__?.downloadPerformanceSnapshot()}
          />
        )}
      </div>

      <ViewportToolbar
        backend={backend}
        volumeRef={volumeViewportRef}
        planarRef={planarViewportRef}
        followEnabled={volumeControls.cameraFollowEmitter}
        onFollowChange={onCameraFollowChange}
        zoom={planarZoom}
        resolution={planarResolution}
        onStatus={setStatus}
      />

      <div className="viewport-overlay-bottom">
        <div className={`runtime-status runtime-status--${status.phase}`}>
          <span className="status-dot" aria-hidden="true" />
          <span>{status.message}</span>
        </div>
        <DebugViewLegend
          backend={backend}
          planarView={planarControls.debugView}
          volumeView={volumeControls.debugView}
          slice={isVolume
            ? `${volumeControls.sliceAxis.toUpperCase()} · ${Math.round(volumeControls.slicePosition * 100)} % · gain ${volumeControls.diagnosticGain.toFixed(2)}`
            : undefined}
          visible={debugLegendVisible}
          onHide={() => onDebugLegendVisibleChange?.(false)}
          onShow={() => onDebugLegendVisibleChange?.(true)}
        />
        <ViewportInteractionHint isVolume={isVolume} zoom={planarZoom} />
      </div>
      <VolumeOperationOverlays busy={operation.busy} />
    </section>
  );
}
