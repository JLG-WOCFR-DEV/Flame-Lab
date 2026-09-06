import { useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  analyzePerformance,
  FRAME_BUDGET_60HZ_MS,
  type PerformanceAdvice,
} from '../diagnostics/performanceAdvisor';
import {
  useActiveRuntimeMetrics,
  type RuntimeMetricsStore,
} from '../metrics/runtimeMetricsStore';
import type { BackendMode, SimulationMetrics, VolumeMetrics, VolumeQuality } from '../types';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { createPerformanceSnapshot } from './performanceSnapshot';
import { PerformanceSessionPanel } from './PerformanceSessionPanel';
import { usePerformanceSessionRecorder } from './usePerformanceSessionRecorder';
import { FLAME_LAB_VERSION } from '../version';
import type { GpuPassProfileReport } from '../diagnostics/gpuPassProfiler';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';

export interface PerformanceHudProps {
  backend: BackendMode;
  quality?: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  phase?: string;
  scenarioKey: string;
  scenarioLabel: string;
  /**
   * When `drawer`, long session panels render into `#workbench-profiler-slot`
   * so the viewport HUD stays a compact alert. Summary chips always remain
   * unless `hideSummary` is set (workspace-only drawer).
   */
  detailPlacement?: 'hud' | 'drawer';
  hideSummary?: boolean;
  /** Optional: parent can supply a ready-made snapshot for copy/export. */
  onCopySnapshot?: () => void;
  onDownloadSnapshot?: () => void;
  onCreateAgentDebugSnapshot?: () => AgentDebugSnapshot;
  onCaptureGpuPassProfile?: (options?: { sampleCount?: number }) => Promise<GpuPassProfileReport>;
}

const FRAME_BUDGET_MS = FRAME_BUDGET_60HZ_MS;

function formatMs(value: number | undefined | null, digits = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  return `${value.toFixed(digits)}`;
}

function formatFps(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  return value >= 100 ? value.toFixed(0) : value.toFixed(1);
}

function formatPlanarGridLabel(resolution: number | undefined): string {
  if (typeof resolution === 'number' && Number.isFinite(resolution) && resolution > 0) {
    const rounded = Math.round(resolution);
    return `${rounded}×${rounded}`;
  }
  return '—';
}

function budgetHint(fps: number, frameCpuP95: number, overloadFrames: number): {
  level: 'ok' | 'warn' | 'bad' | 'idle';
  text: string;
} {
  if (fps <= 0 && frameCpuP95 <= 0) return { level: 'idle', text: 'en attente…' };
  if (overloadFrames > 30 || (fps > 0 && fps < 20) || frameCpuP95 > 40) {
    return { level: 'bad', text: 'surcharge' };
  }
  if ((fps > 0 && fps < 45) || frameCpuP95 > 22) {
    return { level: 'warn', text: 'limite' };
  }
  return { level: 'ok', text: 'stable' };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function budgetLevel(ratio: number): 'ok' | 'warn' | 'bad' | 'idle' {
  if (ratio <= 0) return 'idle';
  if (ratio > 1.35) return 'bad';
  if (ratio > 0.85) return 'warn';
  return 'ok';
}

type VolumeQualityProfile = (typeof VOLUME_QUALITY_PROFILES)[VolumeQuality];
type CopyState = 'idle' | 'ok' | 'err';

function buildPerformanceHudSlice(
  isVolume: boolean,
  volumeMetrics: VolumeMetrics | null,
  planarMetrics: SimulationMetrics | null,
  profile: VolumeQualityProfile,
) {
  if (isVolume && volumeMetrics) {
    return {
      fps: volumeMetrics.fps,
      frameCpuMs: volumeMetrics.frameCpuMs,
      frameCpuP50Ms: volumeMetrics.frameCpuP50Ms,
      frameCpuP95Ms: volumeMetrics.frameCpuP95Ms,
      frameIntervalMs: volumeMetrics.frameIntervalMs ?? 0,
      frameIntervalP50Ms: volumeMetrics.frameIntervalP50Ms ?? 0,
      frameIntervalP95Ms: volumeMetrics.frameIntervalP95Ms ?? 0,
      simulationCpuMs: volumeMetrics.simulationCpuMs,
      simulationCpuP95Ms: volumeMetrics.simulationCpuP95Ms,
      renderCpuMs: volumeMetrics.renderCpuMs,
      renderCpuP95Ms: volumeMetrics.renderCpuP95Ms,
      gpuTimingStatus: volumeMetrics.gpuTimingStatus,
      gpuComputeMs: volumeMetrics.gpuComputeMs,
      gpuComputeP50Ms: volumeMetrics.gpuComputeP50Ms,
      gpuComputeP95Ms: volumeMetrics.gpuComputeP95Ms,
      gpuRenderMs: volumeMetrics.gpuRenderMs,
      gpuRenderP50Ms: volumeMetrics.gpuRenderP50Ms,
      gpuRenderP95Ms: volumeMetrics.gpuRenderP95Ms,
      gpuTimingSamples: volumeMetrics.gpuTimingSamples,
      gpuResources: volumeMetrics.gpuResources,
      substeps: volumeMetrics.substeps,
      dispatches: volumeMetrics.dispatches,
      overloadFrames: volumeMetrics.overloadFrames,
      droppedSimulationSeconds: volumeMetrics.droppedSimulationSeconds,
      simulatedSeconds: volumeMetrics.simulatedSeconds,
      pressureIterations: volumeMetrics.pressureIterations,
      effectivePressureIterations:
        volumeMetrics.effectivePressureIterations ?? volumeMetrics.pressureIterations,
      raySteps: volumeMetrics.raySteps,
      effectiveRaySteps: volumeMetrics.effectiveRaySteps ?? volumeMetrics.raySteps,
      adaptiveRayActive: volumeMetrics.adaptiveRayActive ?? false,
      hybridMode: volumeMetrics.hybridMode ?? 'balanced',
      hybridQualityRetention: volumeMetrics.hybridQualityRetention ?? 1,
      adaptivePressureActive: volumeMetrics.adaptivePressureActive ?? false,
      adaptiveScaleActive: volumeMetrics.adaptiveScaleActive ?? false,
      adaptiveSubstepsActive: volumeMetrics.adaptiveSubstepsActive ?? false,
      maxSubstepsBudget: volumeMetrics.maxSubstepsBudget ?? 4,
      effectiveRenderScale: volumeMetrics.effectiveRenderScale ?? volumeMetrics.renderScale,
      renderScale: volumeMetrics.renderScale,
      gridLabel: volumeMetrics.grid[0]
        ? volumeMetrics.grid.join('×')
        : profile.grid.join('×'),
      canvasLabel: volumeMetrics.canvasWidth > 0
        ? `${volumeMetrics.canvasWidth}×${volumeMetrics.canvasHeight}`
        : '—',
      pixelRatio: volumeMetrics.pixelRatio,
      workingSetMiB: volumeMetrics.estimatedWorkingSetMiB,
      suspended: volumeMetrics.suspended,
      activeEmitters: volumeMetrics.activeEmitterCount,
      emissionEnabled: volumeMetrics.emissionEnabled,
      emittedSampleWork: volumeMetrics.emittedSampleWork ?? 0,
      activeEmitterSlots: volumeMetrics.activeEmitterSlots ?? 0,
      resolveDispatched: volumeMetrics.resolveDispatched ?? false,
      adapterLabel: volumeMetrics.capabilities
        ? [
          volumeMetrics.capabilities.adapterVendor,
          volumeMetrics.capabilities.adapterArchitecture
            || volumeMetrics.capabilities.adapterDevice,
        ].filter(Boolean).join(' · ') || '—'
        : '—',
      pressureLevels: 0,
      cflLevels: 0,
    };
  }
  return {
    fps: planarMetrics?.fps ?? 0,
    frameCpuMs: planarMetrics?.frameCpuMs ?? 0,
    frameCpuP50Ms: planarMetrics?.frameCpuP50Ms ?? 0,
    frameCpuP95Ms: planarMetrics?.frameCpuP95Ms ?? 0,
    frameIntervalMs: planarMetrics?.frameIntervalMs ?? 0,
    frameIntervalP50Ms: planarMetrics?.frameIntervalP50Ms ?? 0,
    frameIntervalP95Ms: planarMetrics?.frameIntervalP95Ms ?? 0,
    simulationCpuMs: planarMetrics?.simulationCpuMs ?? 0,
    simulationCpuP95Ms: planarMetrics?.simulationCpuP95Ms ?? 0,
    renderCpuMs: planarMetrics?.renderCpuMs ?? 0,
    renderCpuP95Ms: planarMetrics?.renderCpuP95Ms ?? 0,
    gpuTimingStatus: planarMetrics?.gpuTimingStatus ?? 'unavailable',
    gpuComputeMs: planarMetrics?.gpuComputeMs ?? 0,
    gpuComputeP50Ms: planarMetrics?.gpuComputeP50Ms ?? 0,
    gpuComputeP95Ms: planarMetrics?.gpuComputeP95Ms ?? 0,
    gpuRenderMs: planarMetrics?.gpuRenderMs ?? 0,
    gpuRenderP50Ms: planarMetrics?.gpuRenderP50Ms ?? 0,
    gpuRenderP95Ms: planarMetrics?.gpuRenderP95Ms ?? 0,
    gpuTimingSamples: planarMetrics?.gpuTimingSamples ?? 0,
    gpuResources: planarMetrics?.gpuResources,
    substeps: planarMetrics?.substeps ?? 0,
    dispatches: planarMetrics?.dispatchesPerStep ?? 0,
    overloadFrames: planarMetrics?.overloadFrames ?? 0,
    droppedSimulationSeconds: planarMetrics?.droppedSimulationSeconds ?? 0,
    simulatedSeconds: planarMetrics?.simulatedSeconds ?? 0,
    pressureIterations: 0,
    effectivePressureIterations: 0,
    raySteps: 0,
    effectiveRaySteps: 0,
    adaptiveRayActive: false,
    hybridMode: 'balanced',
    hybridQualityRetention: 1,
    adaptivePressureActive: false,
    adaptiveScaleActive: false,
    adaptiveSubstepsActive: false,
    maxSubstepsBudget: 4,
    effectiveRenderScale: 1,
    renderScale: 1,
    gridLabel: formatPlanarGridLabel(planarMetrics?.gridResolution),
    canvasLabel: (planarMetrics?.canvasWidth ?? 0) > 0
      ? `${planarMetrics?.canvasWidth}×${planarMetrics?.canvasHeight}`
      : '—',
    pixelRatio: planarMetrics?.pixelRatio ?? 0,
    workingSetMiB: 0,
    suspended: false,
    activeEmitters: 0,
    emissionEnabled: true,
    emittedSampleWork: 0,
    activeEmitterSlots: 0,
    resolveDispatched: false,
    adapterLabel: planarMetrics?.capabilities
      ? [
        planarMetrics.capabilities.adapterVendor,
        planarMetrics.capabilities.adapterArchitecture
          || planarMetrics.capabilities.adapterDevice,
      ].filter(Boolean).join(' · ') || '—'
      : '—',
    pressureLevels: planarMetrics?.pressureLevels ?? 0,
    cflLevels: planarMetrics?.cflReductionLevels ?? 0,
  };
}

type PerformanceHudSlice = ReturnType<typeof buildPerformanceHudSlice>;

interface PerformanceHudExpandedProps {
  advice: PerformanceAdvice;
  copyState: CopyState;
  gpuReady: boolean;
  isVolume: boolean;
  onCopy: () => Promise<void>;
  onDownloadSnapshot?: () => void;
  phase?: string;
  profile: VolumeQualityProfile;
  quality: VolumeQuality;
  slice: PerformanceHudSlice;
}

interface GpuTimingRowsProps {
  gpuReady: boolean;
  slice: PerformanceHudSlice;
}

function GpuTimingRows({ gpuReady, slice }: GpuTimingRowsProps) {
  return (
    <>
      <div>
        <dt>GPU compute</dt>
        <dd>
          {gpuReady ? `${formatMs(slice.gpuComputeMs)} ms` : 'unavailable'}
          <small>
            {gpuReady
              ? ` p50 ${formatMs(slice.gpuComputeP50Ms)} · p95 ${formatMs(slice.gpuComputeP95Ms)}`
              : ` · CPU submission proxy ${formatMs(slice.simulationCpuMs)} ms · p95 ${formatMs(slice.simulationCpuP95Ms)}`}
          </small>
        </dd>
      </div>
      <div>
        <dt>GPU render</dt>
        <dd>
          {gpuReady ? `${formatMs(slice.gpuRenderMs)} ms` : 'unavailable'}
          <small>
            {gpuReady
              ? ` p50 ${formatMs(slice.gpuRenderP50Ms)} · p95 ${formatMs(slice.gpuRenderP95Ms)}`
              : ` · CPU submission proxy ${formatMs(slice.renderCpuMs)} ms · p95 ${formatMs(slice.renderCpuP95Ms)}`}
          </small>
        </dd>
      </div>
      <div>
        <dt>Timestamp GPU</dt>
        <dd>
          {slice.gpuTimingStatus}
          <small>
            {' '}· {slice.gpuTimingSamples} échantillons
            {!gpuReady && ' · GPU timing unavailable'}
          </small>
        </dd>
      </div>
    </>
  );
}

function PerformanceHudExpanded({
  advice,
  copyState,
  gpuReady,
  isVolume,
  onCopy,
  onDownloadSnapshot,
  phase,
  profile,
  quality,
  slice,
}: PerformanceHudExpandedProps) {
  return (
    <>
      <dl className="perf-hud__detail">
        <div>
          <dt>Backend</dt>
          <dd>{isVolume ? `Volume3D · ${quality}` : 'Planar2D'}</dd>
        </div>
        <div>
          <dt>Grille</dt>
          <dd>{slice.gridLabel}</dd>
        </div>
        <div>
          <dt>FPS</dt>
          <dd>
            {formatFps(slice.fps)}
            <small> · cible 60 · budget {FRAME_BUDGET_MS.toFixed(1)} ms</small>
          </dd>
        </div>
        <div>
          <dt>Frametime rAF</dt>
          <dd>
            {formatMs(slice.frameIntervalMs)} ms
            <small>
              {' '}p50 {formatMs(slice.frameIntervalP50Ms)} · p95 {formatMs(slice.frameIntervalP95Ms)}
              {' · intervalle affichage, pas le CPU'}
            </small>
          </dd>
        </div>
        <div>
          <dt>Frame CPU</dt>
          <dd>
            {formatMs(slice.frameCpuMs)} ms
            <small>
              {' '}p50 {formatMs(slice.frameCpuP50Ms)} · p95 {formatMs(slice.frameCpuP95Ms)}
            </small>
          </dd>
        </div>
        <div>
          <dt>Sim CPU</dt>
          <dd>
            {formatMs(slice.simulationCpuMs)} ms
            <small> p95 {formatMs(slice.simulationCpuP95Ms)}</small>
          </dd>
        </div>
        <div>
          <dt>Render CPU</dt>
          <dd>
            {formatMs(slice.renderCpuMs)} ms
            <small> p95 {formatMs(slice.renderCpuP95Ms)}</small>
          </dd>
        </div>
        <GpuTimingRows gpuReady={gpuReady} slice={slice} />
        {isVolume && (
          <>
            <div>
              <dt>Ray / scale</dt>
              <dd>
                {slice.adaptiveRayActive || slice.effectiveRaySteps !== slice.raySteps
                  ? `${slice.effectiveRaySteps}→${slice.raySteps}`
                  : slice.raySteps}
                <small>
                  {' '}· ×{(slice.adaptiveScaleActive
                    ? slice.effectiveRenderScale
                    : slice.renderScale).toFixed(2)}
                  {slice.adaptiveScaleActive
                    ? `→${slice.renderScale.toFixed(2)}`
                    : ''}
                  {slice.adaptiveRayActive || slice.adaptiveScaleActive ? ' · hybrid' : ''}
                </small>
              </dd>
            </div>
            <div>
              <dt>Hybrid CPU/GPU</dt>
              <dd>
                {slice.hybridMode}
                <small>
                  {' '}· qual. {(slice.hybridQualityRetention * 100).toFixed(0)}%
                  {' · '}sub≤{slice.maxSubstepsBudget}
                </small>
                <span
                  className="perf-hud__hybrid-bar"
                  title={`Rétention qualité hybrid ${(slice.hybridQualityRetention * 100).toFixed(0)} %`}
                >
                  <span
                    className="perf-hud__hybrid-bar-fill"
                    style={{
                      transform: `scaleX(${Math.max(0.04, Math.min(1, slice.hybridQualityRetention)).toFixed(3)})`,
                    }}
                    data-level={
                      slice.hybridQualityRetention > 0.9
                        ? 'ok'
                        : slice.hybridQualityRetention > 0.65
                          ? 'warn'
                          : 'bad'
                    }
                  />
                </span>
              </dd>
            </div>
            <div>
              <dt>Budget profil</dt>
              <dd>
                {profile.role}
                <small>
                  {' '}· ombres {profile.shadowsEnabled ? 'on' : 'off'}
                  {' · '}sampling {profile.cheapVolumeSampling ? 'cheap' : 'full'}
                  {' · '}denoise {profile.defaultDenoise ? 'on' : 'off'}
                  {' · '}RCAS {profile.defaultSharpen ? 'on' : 'off'}
                  {' · '}bloom {profile.defaultBloom ? 'on' : 'off'}
                  {' · '}dpr≤{profile.maxPixelRatio}
                </small>
              </dd>
            </div>
            <div>
              <dt>Pression</dt>
              <dd>
                {slice.adaptivePressureActive
                  ? `${slice.effectivePressureIterations}→${slice.pressureIterations}`
                  : slice.pressureIterations}
                {' '}it.
              </dd>
            </div>
            <div>
              <dt>Émission</dt>
              <dd>
                {slice.emissionEnabled ? 'on' : 'off'}
                <small> · {slice.activeEmitters} actif(s)</small>
              </dd>
            </div>
            <div>
              <dt>Canvas</dt>
              <dd>
                {slice.canvasLabel}
                {slice.pixelRatio > 0 && (
                  <small> · dpr {slice.pixelRatio.toFixed(2)}</small>
                )}
              </dd>
            </div>
            <div>
              <dt>VRAM est.</dt>
              <dd>
                ~{slice.workingSetMiB > 0 ? slice.workingSetMiB.toFixed(0) : '—'} MiB
              </dd>
            </div>
            <div>
              <dt>Adapter</dt>
              <dd>{slice.adapterLabel}</dd>
            </div>
          </>
        )}
        {!isVolume && (
          <div>
            <dt>MG / CFL</dt>
            <dd>
              {slice.pressureLevels || '—'} niv.
              <small> · CFL {slice.cflLevels || '—'}</small>
            </dd>
          </div>
        )}
        <div>
          <dt>Sous-pas / disp.</dt>
          <dd>
            {slice.substeps} · {slice.dispatches}
          </dd>
        </div>
        {isVolume && (
          <div>
            <dt>Émission frame</dt>
            <dd>
              {slice.resolveDispatched ? 'resolve on' : 'resolve off'}
              <small>
                {' '}· {slice.emittedSampleWork.toLocaleString('fr-FR')} samples
                {' · '}{slice.activeEmitterSlots} slot(s)
              </small>
            </dd>
          </div>
        )}
        <div>
          <dt>Surcharge</dt>
          <dd>
            {slice.overloadFrames}
            <small>
              {' '}frames · drop {slice.droppedSimulationSeconds.toFixed(2)} s
            </small>
          </dd>
        </div>
        <div>
          <dt>Temps simulé</dt>
          <dd>{slice.simulatedSeconds.toFixed(2)} s</dd>
        </div>
        {phase && (
          <div>
            <dt>Phase</dt>
            <dd>{phase}</dd>
          </div>
        )}
        {slice.suspended && (
          <div>
            <dt>État</dt>
            <dd>onglet masqué</dd>
          </div>
        )}
      </dl>

      <div className="perf-hud__advice" data-level={advice.severity}>
        <strong>{advice.headline}</strong>
        {advice.recommendations.length > 0 && (
          <ul>
            {advice.recommendations.slice(0, 3).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {advice.levers.length > 0 && (
          <p className="perf-hud__levers">
            Leviers : {advice.levers.map((lever) => lever.label).join(' · ')}
          </p>
        )}
      </div>

      <div className="perf-hud__actions">
        <button type="button" className="perf-hud__action" onClick={() => void onCopy()}>
          {copyState === 'ok' ? 'Copié' : copyState === 'err' ? 'Échec copie' : 'Copier JSON'}
        </button>
        {onDownloadSnapshot && (
          <button type="button" className="perf-hud__action" onClick={onDownloadSnapshot}>
            Télécharger
          </button>
        )}
      </div>
    </>
  );
}

export function PerformanceHud({
  backend,
  quality = 'safe',
  metricsStore,
  phase,
  scenarioKey,
  scenarioLabel,
  detailPlacement = 'hud',
  hideSummary = false,
  onCopySnapshot,
  onDownloadSnapshot,
  onCreateAgentDebugSnapshot,
  onCaptureGpuPassProfile,
}: PerformanceHudProps) {
  const [expanded, setExpanded] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const isVolume = backend === 'volume3d';
  const activeMetrics = useActiveRuntimeMetrics(metricsStore, backend);
  const volumeMetrics = isVolume ? activeMetrics as VolumeMetrics : null;
  const planarMetrics = isVolume ? null : activeMetrics as SimulationMetrics;
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const capabilities = isVolume ? volumeMetrics?.capabilities : planarMetrics?.capabilities;
  const showDetailInDrawer = detailPlacement === 'drawer';
  const showDetailInHud = !showDetailInDrawer && expanded;
  const [drawerHost, setDrawerHost] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!showDetailInDrawer) {
      setDrawerHost(null);
      return;
    }
    setDrawerHost(document.getElementById('workbench-profiler-slot'));
  }, [showDetailInDrawer]);

  const slice = useMemo(
    () => buildPerformanceHudSlice(isVolume, volumeMetrics, planarMetrics, profile),
    [isVolume, volumeMetrics, planarMetrics, profile],
  );

  const performanceSessionSample = useMemo(() => ({
    backend,
    quality: isVolume ? quality : null,
    phase: phase ?? null,
    fps: slice.fps,
    frameCpuMs: slice.frameCpuMs,
    frameCpuP95Ms: slice.frameCpuP95Ms,
    frameIntervalMs: slice.frameIntervalMs,
    frameIntervalP95Ms: slice.frameIntervalP95Ms,
    simulationCpuMs: slice.simulationCpuMs,
    simulationCpuP95Ms: slice.simulationCpuP95Ms,
    renderCpuMs: slice.renderCpuMs,
    renderCpuP95Ms: slice.renderCpuP95Ms,
    gpuTimingStatus: slice.gpuTimingStatus,
    gpuComputeMs: slice.gpuComputeMs,
    gpuComputeP95Ms: slice.gpuComputeP95Ms,
    gpuRenderMs: slice.gpuRenderMs,
    gpuRenderP95Ms: slice.gpuRenderP95Ms,
    substeps: slice.substeps,
    dispatches: slice.dispatches,
    overloadFrames: slice.overloadFrames,
    droppedSimulationSeconds: slice.droppedSimulationSeconds,
    simulatedSeconds: slice.simulatedSeconds,
    pressureIterations: slice.pressureIterations,
    effectivePressureIterations: slice.effectivePressureIterations,
    raySteps: slice.raySteps,
    effectiveRaySteps: slice.effectiveRaySteps,
    renderScale: slice.renderScale,
    effectiveRenderScale: slice.effectiveRenderScale,
  }), [backend, isVolume, phase, quality, slice]);
  const performanceSessionContext = useMemo(() => {
    const adapterParts = capabilities
      ? [
        capabilities.adapterVendor,
        capabilities.adapterArchitecture,
        capabilities.adapterDevice,
        capabilities.adapterDescription,
        capabilities.adapterIsFallback === null
          ? null
          : capabilities.adapterIsFallback ? 'fallback' : 'hardware',
      ].filter((value): value is string => Boolean(value))
      : [];
    return {
      applicationVersion: FLAME_LAB_VERSION,
      userAgent: navigator.userAgent,
      adapterKey: adapterParts.length > 0 ? adapterParts.join('|') : null,
      adapterLabel: slice.adapterLabel === '—' ? null : slice.adapterLabel,
      backend,
      quality: isVolume ? quality : null,
      gridKey: slice.gridLabel,
      viewportKey: slice.canvasLabel === '—' || slice.pixelRatio <= 0
        ? null
        : `${slice.canvasLabel}@${slice.pixelRatio.toFixed(3)}`,
      scenarioKey,
      scenarioLabel,
    };
  }, [backend, capabilities, isVolume, quality, scenarioKey, scenarioLabel, slice]);
  const performanceSession = usePerformanceSessionRecorder(
    performanceSessionSample,
    performanceSessionContext,
  );

  const advice = useMemo(
    () => analyzePerformance({
      backend,
      quality,
      fps: slice.fps,
      frameCpuMs: slice.frameCpuMs,
      frameCpuP95Ms: slice.frameCpuP95Ms,
      frameIntervalMs: slice.frameIntervalMs,
      frameIntervalP95Ms: slice.frameIntervalP95Ms,
      simulationCpuMs: slice.simulationCpuMs,
      renderCpuMs: slice.renderCpuMs,
      gpuTimingStatus: slice.gpuTimingStatus,
      gpuComputeMs: slice.gpuComputeMs,
      gpuComputeP95Ms: slice.gpuComputeP95Ms,
      gpuRenderMs: slice.gpuRenderMs,
      gpuRenderP95Ms: slice.gpuRenderP95Ms,
      overloadFrames: slice.overloadFrames,
      droppedSimulationSeconds: slice.droppedSimulationSeconds,
      substeps: slice.substeps,
      dispatches: slice.dispatches,
      pressureIterations: slice.pressureIterations,
      effectivePressureIterations: slice.effectivePressureIterations,
      raySteps: slice.raySteps,
      effectiveRaySteps: slice.effectiveRaySteps,
      adaptiveRayActive: slice.adaptiveRayActive,
      hybridMode: slice.hybridMode,
      renderScale: slice.renderScale,
      effectiveRenderScale: slice.effectiveRenderScale,
      emissionEnabled: slice.emissionEnabled,
      activeEmitterCount: slice.activeEmitters,
      emittedSampleWork: slice.emittedSampleWork,
      resolveDispatched: slice.resolveDispatched,
    }),
    [backend, quality, slice],
  );

  const health = budgetHint(slice.fps, slice.frameCpuP95Ms, slice.overloadFrames);
  const displayLevel = advice.severity === 'idle' ? health.level : advice.severity;
  const gpuReady = slice.gpuTimingStatus === 'active' && slice.gpuTimingSamples > 0;
  const frameBudgetRatio = clamp01(slice.frameCpuMs / FRAME_BUDGET_MS);
  const frameBudgetLevel = budgetLevel(slice.frameCpuMs / FRAME_BUDGET_MS);
  const simShare = advice.scores.simShare;
  const renderShare = advice.scores.renderShare;

  const handleCopy = async () => {
    try {
      if (onCopySnapshot) {
        onCopySnapshot();
      } else {
        const snapshot = createPerformanceSnapshot({
          backend,
          quality,
          volumeMetrics,
          planarMetrics,
          phase,
        });
        await navigator.clipboard.writeText(`${JSON.stringify(snapshot, null, 2)}\n`);
      }
      setCopyState('ok');
      window.setTimeout(() => setCopyState('idle'), 1400);
    } catch {
      setCopyState('err');
      window.setTimeout(() => setCopyState('idle'), 1600);
    }
  };

  const detail = (
    <div className="perf-hud__detail-stack" data-placement={detailPlacement}>
      <PerformanceSessionPanel
        recorder={performanceSession}
        performanceSnapshot={createPerformanceSnapshot({
          backend,
          quality,
          volumeMetrics,
          planarMetrics,
          phase,
        })}
        onCreateAgentDebugSnapshot={onCreateAgentDebugSnapshot}
        gpuResources={slice.gpuResources}
        gpuTimingStatus={slice.gpuTimingStatus}
        onCaptureGpuPassProfile={onCaptureGpuPassProfile}
        backend={backend}
      />
      <PerformanceHudExpanded
        advice={advice}
        copyState={copyState}
        gpuReady={gpuReady}
        isVolume={isVolume}
        onCopy={handleCopy}
        onDownloadSnapshot={onDownloadSnapshot}
        phase={phase}
        profile={profile}
        quality={quality}
        slice={slice}
      />
    </div>
  );

  if (hideSummary) {
    return (
      <div
        className="perf-hud"
        data-level={displayLevel}
        data-bottleneck={advice.bottleneck}
        data-placement="drawer"
        data-backend={backend}
        data-workspace="true"
      >
        {detail}
      </div>
    );
  }

  return (
    <div
      className="perf-hud"
      data-level={displayLevel}
      data-bottleneck={advice.bottleneck}
      data-expanded={showDetailInHud ? 'true' : 'false'}
      data-placement={detailPlacement}
      data-backend={backend}
    >
      <button
        type="button"
        className="perf-hud__summary"
        onClick={() => {
          if (showDetailInDrawer) return;
          setExpanded((value) => !value);
        }}
        aria-expanded={showDetailInHud}
        title={showDetailInDrawer
          ? `${advice.headline} — détail dans le drawer Profiler`
          : `${advice.headline} — clic pour détail / leviers`}
      >
        <span className="perf-hud__fps" data-level={displayLevel}>
          {formatFps(slice.fps)}
          <small>fps</small>
        </span>
        <span
          className="perf-hud__chip"
          title={`Frametime rAF ${formatMs(slice.frameIntervalMs)} ms · p50 ${formatMs(slice.frameIntervalP50Ms)} · p95 ${formatMs(slice.frameIntervalP95Ms)} — intervalle affichage, distinct du CPU frame.`}
        >
          FT {formatMs(slice.frameIntervalP50Ms || slice.frameIntervalMs)}
          <small>ms</small>
        </span>
        <span className="perf-hud__chip">
          CPU {formatMs(slice.frameCpuMs)}
          <small>ms</small>
        </span>
        <span
          className="perf-hud__chip"
          data-muted={!gpuReady ? 'true' : 'false'}
          data-timing-source={gpuReady ? 'timestamp-query' : 'unavailable'}
          title={gpuReady
            ? 'Durée GPU issue des timestamp queries basse fréquence.'
            : `GPU timing ${slice.gpuTimingStatus} · CPU submission proxy disponible dans le détail.`}
        >
          GPU {gpuReady
            ? formatMs(Math.max(slice.gpuComputeMs, slice.gpuRenderMs))
            : '—'}
          <small>{gpuReady ? 'ms' : 'unavailable'}</small>
        </span>
        {performanceSession.status === 'recording' && (
          <span className="perf-hud__chip perf-hud__chip--recording">
            REC {performanceSession.progress.sampleCount}
          </span>
        )}
        <span className="perf-hud__chip perf-hud__chip--status" data-level={displayLevel}>
          {slice.suspended ? 'pause' : bottleneckChipLabel(advice)}
        </span>
        {!showDetailInDrawer && (
          <span className="perf-hud__toggle" aria-hidden="true">
            {expanded ? '▾' : '▸'}
          </span>
        )}
      </button>

      <div
        className="perf-hud__budget"
        title={`Budget frame 60 Hz = ${FRAME_BUDGET_MS.toFixed(1)} ms · CPU frame ${formatMs(slice.frameCpuMs)} ms`}
        data-level={frameBudgetLevel}
      >
        <div
          className="perf-hud__budget-fill"
          style={{ transform: `scaleX(${Math.min(1, frameBudgetRatio).toFixed(3)})` }}
        />
        <div
          className="perf-hud__budget-split"
          style={{
            ['--sim-share' as string]: `${(simShare * 100).toFixed(1)}%`,
            ['--render-share' as string]: `${(renderShare * 100).toFixed(1)}%`,
          }}
        />
      </div>

      {showDetailInHud && detail}
      {showDetailInDrawer && drawerHost && createPortal(detail, drawerHost)}
    </div>
  );
}

function bottleneckChipLabel(advice: PerformanceAdvice): string {
  switch (advice.bottleneck) {
    case 'gpu-render': return 'GPU render';
    case 'gpu-compute': return 'GPU compute';
    case 'cpu-simulation': return 'CPU sim';
    case 'cpu-frame': return 'CPU frame';
    case 'display-pacing': return 'rAF';
    case 'sim-overload': return 'surcharge';
    case 'balanced': return 'stable';
    case 'idle': return 'attente';
    default: return advice.severity === 'ok' ? 'stable' : advice.severity;
  }
}
