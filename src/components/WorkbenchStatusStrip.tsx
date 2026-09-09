import { useRef, type ReactNode } from 'react';
import type { BackendMode, VolumeControls, VolumeFaceApertureMode, VolumeQuality } from '../types';
import { estimateGpuCostHint } from '../workbench/gpuCostHint';
import {
  volumeRealismFallbackMessage,
  volumeRealismOption,
  type VolumeRealismResolution,
} from '../interactions/realism';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import {
  usePlanarMetrics,
  useVolumeMetrics,
  type RuntimeMetricsStore,
} from '../metrics/runtimeMetricsStore';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';

export interface WorkbenchStatusStripProps {
  backend: BackendMode;
  metricsStore: RuntimeMetricsStore;
  simulationQuality?: number;
  phase?: string;
  emissionEnabled?: boolean;
  faceApertureRequested?: VolumeFaceApertureMode;
  realism?: VolumeRealismResolution;
  volumeQuality?: VolumeQuality;
  gpuCostControls?: Pick<
    VolumeControls,
    'raySteps' | 'renderScale' | 'pressureIterations' | 'simulationQuality' | 'temporalDenoise' | 'denoise' | 'bloom'
  >;
  audienceMode?: WorkbenchAudienceMode;
}

function formatMs(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return value < 10 ? value.toFixed(1) : value.toFixed(0);
}

function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  const frac = Math.floor((safe - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${frac}`;
}

function formatPlanarGrid(resolution: number | undefined): string {
  if (typeof resolution === 'number' && Number.isFinite(resolution) && resolution > 0) {
    return `${Math.round(resolution)}²`;
  }
  return '—';
}

export function WorkbenchStatusStrip({
  backend,
  metricsStore,
  simulationQuality = 1,
  phase,
  emissionEnabled = true,
  faceApertureRequested = 'sdf',
  realism,
  volumeQuality,
  gpuCostControls,
  audienceMode = 'creation',
}: WorkbenchStatusStripProps) {
  const isVolume = backend === 'volume3d';
  const creation = audienceMode === 'creation';
  const gpuDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const gpuSummaryRef = useRef<HTMLElement | null>(null);
  const volume = useVolumeMetrics(metricsStore);
  const planar = usePlanarMetrics(metricsStore);
  const fpsRaw = isVolume ? volume.fps : planar.fps;
  const fps = typeof fpsRaw === 'number' && Number.isFinite(fpsRaw) ? fpsRaw : 0;
  const gpuC = isVolume ? volume.gpuComputeMs : (planar.gpuComputeMs ?? 0);
  const gpuR = isVolume ? volume.gpuRenderMs : (planar.gpuRenderMs ?? 0);
  const hybrid = isVolume ? volume.hybridMode : '—';
  const requestedRay = isVolume ? volume.raySteps : 0;
  const effectiveRay = isVolume ? (volume.effectiveRaySteps ?? requestedRay) : 0;
  const rayAdapted = isVolume
    && volume.adaptiveRayActive
    && effectiveRay > 0
    && requestedRay > 0;
  const grid = isVolume
    ? (volume.grid?.join('×') ?? '—')
    : formatPlanarGrid(planar.gridResolution);
  const simPct = Math.round(Math.min(1, Math.max(0.25, simulationQuality)) * 100);
  const gpuStatus = isVolume ? volume.gpuTimingStatus : planar.gpuTimingStatus;
  const overload = isVolume ? volume.overloadFrames : (planar.overloadFrames ?? 0);
  const simTimeRaw = isVolume ? volume.simulatedSeconds : planar.simulatedSeconds;
  const simTime = typeof simTimeRaw === 'number' && Number.isFinite(simTimeRaw) ? simTimeRaw : 0;
  const viewScale = typeof planar.viewScale === 'number' && Number.isFinite(planar.viewScale)
    ? planar.viewScale
    : 1;
  const cropped = !isVolume && viewScale > 1.005;
  const densifyOn = !isVolume && isPlanarMacDensifyEnabled();
  const densified = densifyOn
    && typeof planar.gridResolution === 'number'
    && planar.gridResolution > 768;
  const experimentalAperture = isVolume
    && faceApertureRequested !== 'sdf';
  const costHint = isVolume && volumeQuality && gpuCostControls
    ? estimateGpuCostHint(volumeQuality, gpuCostControls)
    : null;
  const costTone = costHint?.band === 'heavy'
    ? 'warn'
    : costHint?.band === 'light' ? 'ok' : undefined;

  const gpuMsItem = (
    <span className="workbench-status-strip__item" title="GPU compute / render (timestamp si dispo)">
      <b>{formatMs(gpuC)}/{formatMs(gpuR)}</b>
      <small>GPU ms · {gpuStatus ?? '—'}</small>
    </span>
  );
  const hybridItem = isVolume
    ? (
      <span
        className="workbench-status-strip__item"
        data-tone={rayAdapted || hybrid === 'overload' ? 'warn' : undefined}
        title={rayAdapted
          ? `Qualité automatique · ${hybrid} · rendu ${Math.round(effectiveRay)} pas (cible ${Math.round(requestedRay)}) · échelle ${(volume.effectiveRenderScale ?? volume.renderScale).toFixed(2)}`
          : 'Mode hybrid CPU/GPU'}
      >
        <b>{rayAdapted ? `${Math.round(effectiveRay)}→${Math.round(requestedRay)}` : (hybrid ?? '—')}</b>
        <small>{rayAdapted ? (hybrid ?? 'hybrid') : 'hybrid'}</small>
      </span>
    )
    : null;
  const gridItem = (
    <span className="workbench-status-strip__item" title={isVolume ? 'Grille fluide' : 'Grille MAC réelle (pas le crop UV)'}>
      <b>{grid}</b>
      <small>grille</small>
    </span>
  );
  const simItem = isVolume
    ? (
      <span
        className="workbench-status-strip__item"
        data-tone={simPct < 100 ? 'warn' : undefined}
        title={simPct < 100
          ? 'Fidélité simulation réduite — approximation, pas de physique exacte'
          : 'Fidélité simulation (approx. si < 100 %)'}
      >
        <b>{simPct}%</b>
        <small>{simPct < 100 ? 'approx' : 'simu'}</small>
      </span>
    )
    : null;

  const closeGpuDetails = () => {
    const node = gpuDetailsRef.current;
    if (!node?.open) return;
    node.open = false;
    gpuSummaryRef.current?.focus();
  };

  const gpuTelemetry: ReactNode = (
    <>
      {gpuMsItem}
      {hybridItem}
      {gridItem}
      {simItem}
    </>
  );

  return (
    <footer className="workbench-status-strip" aria-label="État runtime">
      <span className="workbench-status-strip__item" title="Temps simulé">
        <b className="tabular-nums">{formatTimecode(simTime)}</b>
        <small>t</small>
      </span>
      <span className="workbench-status-strip__item" data-tone={phase === 'error' ? 'bad' : 'ok'}>
        <b>{fps > 0 ? fps.toFixed(0) : '—'}</b>
        <small>FPS</small>
      </span>
      {creation ? (
        <details
          ref={gpuDetailsRef}
          className="workbench-status-strip__gpu"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.preventDefault();
              closeGpuDetails();
              return;
            }
            const space = event.key === ' ' || event.code === 'Space';
            if (!space) return;
            const target = event.target;
            if (
              target === gpuSummaryRef.current
              || (target instanceof Node && Boolean(gpuSummaryRef.current?.contains(target)))
            ) {
              event.preventDefault();
            }
          }}
        >
          <summary
            ref={gpuSummaryRef}
            className="workbench-status-strip__item workbench-status-strip__gpu-summary"
            data-band={costHint?.band}
            data-tone={costTone}
            title={costHint
              ? `Estimation relative (pas un SLA) · ${costHint.detail}`
              : 'Mesures GPU compute et rendu'}
            aria-label="Mesures GPU"
          >
            <b>{costHint?.compactLabel ?? 'GPU'}</b>
            <small>{costHint ? 'coût' : 'mesures'}</small>
          </summary>
          <div
            className="workbench-status-strip__gpu-panel"
            role="group"
            aria-label="Mesures GPU détaillées"
          >
            {gpuTelemetry}
          </div>
        </details>
      ) : (
        <>
          {gpuMsItem}
          {costHint && (
            <span
              className="workbench-status-strip__item"
              data-band={costHint.band}
              data-tone={costTone}
              title={`Estimation relative (pas un SLA) · ${costHint.detail}`}
            >
              <b>{costHint.compactLabel}</b>
              <small>coût</small>
            </span>
          )}
          {hybridItem}
          {gridItem}
          {simItem}
        </>
      )}
      {cropped && (
        <span
          className="workbench-status-strip__item"
          data-tone="warn"
          title={densifyOn
            ? 'Crop UV immédiat. Au focus, MAC peut passer à 1024² et les champs sont réinitialisés.'
            : 'Zoom 2D = crop UV. La grille MAC ne change pas.'}
        >
          <b>crop UV</b>
          <small>{Math.round(viewScale * 100)}%</small>
        </span>
      )}
      {densified && (
        <span
          className="workbench-status-strip__item"
          data-tone="warn"
          title="Rebuild 1024² : les champs MAC ont été réinitialisés (pas un remap conservatif)."
        >
          <b>reset MAC</b>
          <small>densify</small>
        </span>
      )}
      {isVolume && !emissionEnabled && (
        <span
          className="workbench-status-strip__item"
          data-tone="warn"
          title="Injection coupée : ce n’est pas une extinction physique."
        >
          <b>off</b>
          <small>injection</small>
        </span>
      )}
      {isVolume && realism && realism.requested !== realism.active && (
        <span
          className="workbench-status-strip__item"
          data-tone="warn"
          title={volumeRealismFallbackMessage(realism) ?? 'Fallback de réalisme actif'}
        >
          <b>{volumeRealismOption(realism.active).compactLabel}</b>
          <small>actif · fallback</small>
        </span>
      )}
      {experimentalAperture && (
        <span
          className="workbench-status-strip__item"
          data-tone="warn"
          title="Mode d’aperture expérimental — fallback SDF possible"
        >
          <b>{faceApertureRequested === 'geometric-cutcell' ? 'cut-cell' : 'contour'}</b>
          <small>aperture</small>
        </span>
      )}
      {overload > 0 && (
        <span className="workbench-status-strip__item" data-tone="warn">
          <b>{overload}</b>
          <small>surcharge</small>
        </span>
      )}
      <span className="workbench-status-strip__item workbench-status-strip__item--end">
        <b>{isVolume ? 'Volume3D' : 'Planar2D'}</b>
        <small>backend</small>
      </span>
    </footer>
  );
}
