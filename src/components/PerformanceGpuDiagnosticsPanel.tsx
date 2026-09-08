import { useState } from 'react';
import {
  GPU_PASS_PROFILE_DEFAULT_SAMPLE_COUNT,
  formatGpuPassProfileExport,
  gpuPassProfileFileName,
  type CaptureGpuPassProfileOptions,
  type GpuPassProfileReport,
} from '../diagnostics/gpuPassProfiler';
import type { GpuResourceTelemetrySnapshot, GpuTimingStatus } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import { PanelIcon } from './ControlPrimitives';

interface PerformanceGpuDiagnosticsPanelProps {
  resources: GpuResourceTelemetrySnapshot;
  gpuTimingStatus: GpuTimingStatus;
  onCapture?: (options?: CaptureGpuPassProfileOptions) => Promise<GpuPassProfileReport>;
  medianSampleCount?: number;
  isPlanar?: boolean;
}

type CaptureState = 'idle' | 'capturing' | 'complete' | 'error';

function formatMiB(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return value >= 100 ? value.toFixed(0) : value.toFixed(1);
}

function formatMs(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—';
  return value < 1 ? value.toFixed(3) : value.toFixed(2);
}

function formatShare(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(value >= 0.1 ? 0 : 1)} %`;
}

function formatPercentBar(share: number): number {
  if (!Number.isFinite(share) || share <= 0) return 0;
  return Math.min(100, Math.max(0, share * 100));
}

export function PerformanceGpuDiagnosticsPanel({
  resources,
  gpuTimingStatus,
  onCapture,
  medianSampleCount,
  isPlanar = false,
}: PerformanceGpuDiagnosticsPanelProps) {
  const medianCount = Math.max(
    2,
    medianSampleCount ?? GPU_PASS_PROFILE_DEFAULT_SAMPLE_COUNT,
  );
  const [state, setState] = useState<CaptureState>('idle');
  const [report, setReport] = useState<GpuPassProfileReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastMode, setLastMode] = useState<'single' | 'median'>('single');
  const lastResourceEvent = resources.recentEvents.at(-1) ?? null;

  const capture = async (mode: 'single' | 'median') => {
    if (!onCapture || state === 'capturing') return;
    setState('capturing');
    setError(null);
    setLastMode(mode);
    try {
      const next = await onCapture(
        mode === 'median'
          ? { sampleCount: medianCount }
          : { sampleCount: 1 },
      );
      setReport(next);
      setState('complete');
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : 'Capture GPU échouée.');
      setState('error');
    }
  };

  const exportReport = () => {
    if (!report) return;
    const blob = new Blob([formatGpuPassProfileExport(report)], {
      type: 'application/json;charset=utf-8',
    });
    downloadBlob(blob, gpuPassProfileFileName(report));
  };

  const context = report?.context ?? null;
  const bottleneckId = report?.bottleneckGroupId ?? null;

  return (
    <section className="perf-gpu" aria-label="Diagnostic GPU et ressources">
      <div className="perf-gpu__heading">
        <span className="perf-gpu__title">
          <PanelIcon name="cube" size={14} />
          <strong>Ressources GPU</strong>
        </span>
        <small>{isPlanar ? 'Planar natif · rAF' : 'Three-managed · v2'}</small>
      </div>

      <dl className="perf-gpu__resources">
        <div>
          <dt>Mémoire observée</dt>
          <dd>{formatMiB(resources.totalMiB)} Mio <small>pic {formatMiB(resources.peakTotalMiB)}</small></dd>
        </div>
        <div>
          <dt>RT · textures · buffers</dt>
          <dd>{resources.activeRenderTargets} · {resources.activeTextures} · {resources.activeBuffers}</dd>
        </div>
        <div>
          <dt>Cycle observé</dt>
          <dd>+{resources.observedCreates} · −{resources.observedDestroys} <small>{resources.resizeRequests} resize</small></dd>
        </div>
      </dl>

      {lastResourceEvent && (
        <p className="perf-gpu__event">
          <span>{lastResourceEvent.kind === 'resize' ? 'Dernier resize' : 'Dernière variation'}</span>
          <b>{lastResourceEvent.reason}</b>
        </p>
      )}

      {onCapture ? (
        <div className="perf-gpu__actions">
          <button
            type="button"
            className="perf-hud__action perf-gpu__capture"
            onClick={() => void capture('single')}
            disabled={state === 'capturing' || gpuTimingStatus === 'unavailable'}
            data-tip={isPlanar ? 'Capturer une frame rAF (déclenché par l’utilisateur)' : 'Capturer un sous-pas GPU (déclenché par l’utilisateur)'}
          >
            <PanelIcon name="speed" size={14} />
            <span>
              {state === 'capturing' && lastMode === 'single'
                ? 'Capture en cours…'
                : isPlanar
                  ? 'Capturer une frame rAF'
                  : 'Capturer un sous-pas'}
            </span>
          </button>
          <button
            type="button"
            className="perf-hud__action perf-gpu__capture perf-gpu__capture--secondary"
            onClick={() => void capture('median')}
            disabled={state === 'capturing' || gpuTimingStatus === 'unavailable'}
            data-tip={`Médiane de ${medianCount} échantillons indépendants (plus stable, plus long)`}
          >
            <PanelIcon name="speed" size={14} />
            <span>
              {state === 'capturing' && lastMode === 'median'
                ? `Médiane ×${medianCount}…`
                : `Médiane ×${medianCount}`}
            </span>
          </button>
        </div>
      ) : (
        <p className="perf-gpu__note">Capture GPU indisponible sur ce backend.</p>
      )}

      {error && <p className="perf-gpu__message" data-state="error" role="alert">{error}</p>}

      {report && state === 'complete' && (
        <div className="perf-gpu__report" role="status" aria-live="polite">
          <p className="perf-gpu__totals">
            <span>
              Frame
              {report.captureMode === 'multi-sample-median'
                ? ` · médiane ×${report.sampleCount}`
                : ' · 1 sous-pas'}
            </span>
            <b>
              compute {formatMs(report.totalComputeMs)} ms · render {formatMs(report.totalRenderMs)} ms
            </b>
          </p>
          <p className="perf-gpu__totals">
            <span>Sous-pas attribué · résidu frame</span>
            <b>
              {formatMs(report.capturedGroupMs)} ms
              {' · '}
              {formatMs(report.frameResidualComputeMs)} ms
              {report.substepShareOfFrameCompute != null && (
                <small> ({formatShare(report.substepShareOfFrameCompute)} du compute frame)</small>
              )}
            </b>
          </p>

          {context && (
            <p className="perf-gpu__context" title="Contexte capturé avec le sous-pas (pas un SLA)">
              <span>
                {context.quality}
                {' · '}
                {context.grid.join('×')}
                {' · '}
                P {context.effectivePressureIterations}
                {context.effectivePressureIterations !== context.pressureIterations
                  ? `→${context.pressureIterations}`
                  : ''}
                {' · '}
                {context.substepsInFrame} sub
                {' · '}
                {context.hybridMode}
              </span>
              <small>
                ray {context.effectiveRaySteps}
                {context.effectiveRaySteps !== context.raySteps ? `→${context.raySteps}` : ''}
                {' · scale '}
                {context.effectiveRenderScale.toFixed(2)}
              </small>
            </p>
          )}

          <ol aria-label="Durées GPU du sous-pas capturé">
            {report.groups.map((group) => {
              const isBottleneck = group.id === bottleneckId;
              return (
                <li
                  key={group.id}
                  data-bottleneck={isBottleneck ? 'true' : undefined}
                  className="perf-gpu__group"
                >
                  <div className="perf-gpu__group-row">
                    <span>
                      {group.label}
                      {isBottleneck ? ' · goulot' : ''}
                      <small>
                        {' '}
                        {group.dispatches} disp.
                        {group.msPerDispatch != null && (
                          <> · {formatMs(group.msPerDispatch)} ms/disp</>
                        )}
                        {group.sampleSpreadMs != null && group.sampleSpreadMs > 0 && (
                          <> · Δ{formatMs(group.sampleSpreadMs)}</>
                        )}
                      </small>
                    </span>
                    <b>
                      {formatMs(group.durationMs)} ms
                      <small> {formatShare(group.shareOfCaptured)}</small>
                    </b>
                  </div>
                  <div
                    className="perf-gpu__bar"
                    role="presentation"
                    aria-hidden="true"
                  >
                    <i style={{ width: `${formatPercentBar(group.shareOfCaptured)}%` }} />
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="perf-gpu__report-actions">
            <button
              type="button"
              className="perf-hud__action perf-gpu__export"
              data-tip="Exporter le profil GPU en JSON local"
              onClick={exportReport}
            >
              <PanelIcon name="download" size={14} />
              <span>Exporter JSON</span>
            </button>
          </div>

          <p className="perf-gpu__note">
            Attribution split-submit d’un sous-pas — pas une baseline FPS.
            Le résidu frame inclut les autres sous-pas et l’overhead, pas des groupes manquants.
          </p>
        </div>
      )}
    </section>
  );
}
