import { useState } from 'react';
import type { PerformanceSessionRecorder } from './usePerformanceSessionRecorder';
import { downloadJson } from '../utils/downloadBlob';
import { PanelIcon } from './ControlPrimitives';
import { PerformanceSessionComparisonPanel } from './PerformanceSessionComparisonPanel';
import { PerformanceGpuDiagnosticsPanel } from './PerformanceGpuDiagnosticsPanel';
import { PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT } from '../diagnostics/planarGpuPassProfile';
import type { BackendMode, GpuResourceTelemetrySnapshot, GpuTimingStatus } from '../types';
import type { GpuPassProfileReport } from '../diagnostics/gpuPassProfiler';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import {
  createDiagnosticBundle,
  diagnosticBundleFileName,
} from '../diagnostics/diagnosticBundle';
import type { PerformanceSnapshot } from './performanceSnapshot';
import { FLAME_LAB_VERSION } from '../version';

interface PerformanceSessionPanelProps {
  recorder: PerformanceSessionRecorder;
  performanceSnapshot: PerformanceSnapshot;
  onCreateAgentDebugSnapshot?: () => AgentDebugSnapshot;
  gpuResources?: GpuResourceTelemetrySnapshot;
  gpuTimingStatus: GpuTimingStatus;
  onCaptureGpuPassProfile?: (options?: { sampleCount?: number }) => Promise<GpuPassProfileReport>;
  backend?: BackendMode;
}

type CopyState = 'idle' | 'ok' | 'error';
type DiagnosticExportState = 'idle' | 'ok' | 'error';

function formatDuration(valueMs: number): string {
  if (!Number.isFinite(valueMs) || valueMs <= 0) return '0 s';
  const seconds = valueMs / 1_000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

function formatMetric(value: number, suffix: string): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return `${value.toFixed(1)} ${suffix}`;
}

function sessionFileName(generatedAt: string): string {
  const stamp = generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  return `flame-lab-performance-session-${stamp}.json`;
}

function timingScopeLabel(scope: string): string {
  return scope
    .replace('volume.', '3D · ')
    .replace('planar.', '2D · ')
    .replace('render-postprocess', 'rendu + postprocess')
    .replace('simulation-submit', 'simulation + soumission')
    .replace('simulation', 'simulation')
    .replace('render', 'rendu');
}

export function PerformanceSessionPanel({
  recorder,
  performanceSnapshot,
  onCreateAgentDebugSnapshot,
  gpuResources,
  gpuTimingStatus,
  onCaptureGpuPassProfile,
  backend = 'volume3d',
}: PerformanceSessionPanelProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [diagnosticExportState, setDiagnosticExportState] = useState<DiagnosticExportState>('idle');
  const { progress, report, status } = recorder;
  const noteworthyEvents = report?.runtimeEvents.filter(({ kind }) => kind !== 'session').slice(-3) ?? [];

  const copyReport = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(`${JSON.stringify(report, null, 2)}\n`);
      setCopyState('ok');
      window.setTimeout(() => setCopyState('idle'), 1_400);
    } catch {
      setCopyState('error');
      window.setTimeout(() => setCopyState('idle'), 1_600);
    }
  };

  const exportDiagnosticBundle = () => {
    if (!onCreateAgentDebugSnapshot) return;
    try {
      const bundle = createDiagnosticBundle({
        applicationVersion: FLAME_LAB_VERSION,
        performanceSnapshot,
        performanceSession: report,
        agentDebugSnapshot: onCreateAgentDebugSnapshot(),
      });
      downloadJson(diagnosticBundleFileName(bundle.generatedAt), bundle);
      setDiagnosticExportState('ok');
      window.setTimeout(() => setDiagnosticExportState('idle'), 1_600);
    } catch {
      setDiagnosticExportState('error');
      window.setTimeout(() => setDiagnosticExportState('idle'), 2_000);
    }
  };

  return (
    <section className="perf-session" aria-label="Session de profilage">
      <div className="perf-session__heading">
        <div>
          <strong>Session de profilage</strong>
          <span role="status" aria-live="polite" data-state={status}>
            {status === 'recording'
              ? `Enregistrement · ${progress.sampleCount} fenêtres · ${formatDuration(progress.durationMs)}`
              : status === 'complete'
                ? `Terminée · ${report?.totalSampleCount ?? 0} fenêtres · ${formatDuration(report?.durationMs ?? 0)}`
                : 'Prête · métriques publiées uniquement'}
          </span>
        </div>
        {status === 'recording' && <span className="perf-session__recording" aria-label="Enregistrement actif" />}
      </div>

      {status === 'idle' && (
        <p className="perf-session__note">
          Capture les fenêtres publiées, les événements runtime et les scopes CPU User Timing. Aucun readback supplémentaire.
        </p>
      )}

      {report && (
        <>
          <dl className="perf-session__summary">
            <div>
              <dt>FPS p05</dt>
              <dd>{formatMetric(report.statistics.fps.p05, 'fps')}</dd>
            </div>
            <div>
              <dt>CPU frame p95</dt>
              <dd>{formatMetric(report.statistics.frameCpuP95Ms.p95, 'ms')}</dd>
            </div>
            <div>
              <dt>GPU rendu p95</dt>
              <dd>{formatMetric(report.statistics.gpuRenderP95Ms.p95, 'ms')}</dd>
            </div>
            <div>
              <dt>Fenêtres &lt;45 fps</dt>
              <dd>{report.incidents.fpsUnder45Samples}</dd>
            </div>
            <div>
              <dt>Scopes CPU</dt>
              <dd>{report.timingSamples.length}</dd>
            </div>
            <div>
              <dt>Événements</dt>
              <dd>{report.runtimeEvents.length}</dd>
            </div>
          </dl>
          <p className="perf-session__delta">
            Δ surcharge {report.incidents.overloadFramesDelta.toFixed(0)} frame(s)
            {' · '}Δ temps perdu {report.incidents.droppedSimulationSecondsDelta.toFixed(3)} s
            {report.droppedSampleCount > 0 && ` · ${report.droppedSampleCount} fenêtre(s) tronquée(s)`}
          </p>
          {report.markers.length > 0 && (
            <ol className="perf-session__markers" aria-label="Derniers repères de session">
              {report.markers.slice(-3).map((item) => (
                <li key={`${item.capturedAt}-${item.sampleIndex}-${item.kind}-${item.label}`}>
                  <span>{formatDuration(item.elapsedMs)}</span>
                  <strong>{item.label}</strong>
                </li>
              ))}
            </ol>
          )}
          {report.timingSummaries.length > 0 && (
            <div className="perf-session__trace">
              <strong>Scopes CPU les plus coûteux</strong>
              <ol aria-label="Scopes CPU User Timing">
                {report.timingSummaries.slice(0, 3).map((timing) => (
                  <li key={timing.scope}>
                    <span>{timingScopeLabel(timing.scope)}</span>
                    <b>p95 {formatMetric(timing.p95Ms, 'ms')} · {timing.sampleCount}</b>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {noteworthyEvents.length > 0 && (
            <div className="perf-session__trace">
              <strong>Événements corrélés</strong>
              <ol aria-label="Derniers événements runtime">
                {noteworthyEvents.map((event) => (
                  <li key={event.id}>
                    <span>{event.scope}</span>
                    <b>{event.message}</b>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {report.warnings.length > 0 && (
            <p className="perf-session__warning">{report.warnings.slice(0, 2).join(' ')}</p>
          )}
        </>
      )}

      <div className="perf-session__actions">
        {status === 'idle' && (
          <button type="button" className="perf-hud__action" data-tip="Démarrer une session de profilage" onClick={recorder.start}>
            <PanelIcon name="speed" size={14} />
            <span>Démarrer</span>
          </button>
        )}
        {status === 'recording' && (
          <>
            <button type="button" className="perf-hud__action" data-tip="Placer un repère dans la session" onClick={() => recorder.mark()}>
              <PanelIcon name="plus" size={14} />
              <span>Repère</span>
            </button>
            <button type="button" className="perf-hud__action" data-tip="Arrêter l’enregistrement" onClick={() => recorder.stop()}>
              <PanelIcon name="stop" size={14} />
              <span>Arrêter</span>
            </button>
          </>
        )}
        {status === 'complete' && report && (
          <>
            <button type="button" className="perf-hud__action" data-tip="Nouvelle session de profilage" onClick={recorder.start}>
              <PanelIcon name="refresh" size={14} />
              <span>Nouvelle</span>
            </button>
            <button type="button" className="perf-hud__action" data-tip="Copier le rapport JSON" onClick={() => void copyReport()}>
              <PanelIcon name="copy" size={14} />
              <span>{copyState === 'ok' ? 'Copié' : copyState === 'error' ? 'Échec' : 'Copier'}</span>
            </button>
            <button
              type="button"
              className="perf-hud__action"
              data-tip="Exporter le rapport JSON"
              onClick={() => downloadJson(sessionFileName(report.generatedAt), report)}
            >
              <PanelIcon name="download" size={14} />
              <span>Exporter</span>
            </button>
            <button type="button" className="perf-hud__action" data-tip="Effacer le rapport de session" onClick={recorder.reset}>
              <PanelIcon name="trash" size={14} />
              <span>Effacer</span>
            </button>
          </>
        )}
      </div>
      <section className="perf-diagnostic" aria-labelledby="perf-diagnostic-title">
        <div className="perf-diagnostic__heading">
          <span className="perf-diagnostic__icon"><PanelIcon name="shield" size={15} /></span>
          <div>
            <strong id="perf-diagnostic-title">Diagnostic partageable</strong>
            <small>Artefact JSON versionné · export local uniquement</small>
          </div>
        </div>
        <dl className="perf-diagnostic__privacy">
          <div>
            <dt>Inclus</dt>
            <dd>Environnement, performances, session, événements et erreurs filtrées.</dd>
          </div>
          <div>
            <dt>Exclus</dt>
            <dd>Scène, assets importés, stockage local et champs GPU.</dd>
          </div>
        </dl>
        <button
          type="button"
          className="perf-hud__action perf-diagnostic__export"
          data-tip="Exporter un diagnostic JSON sans scène ni champs GPU"
          onClick={exportDiagnosticBundle}
          disabled={!onCreateAgentDebugSnapshot}
        >
          <PanelIcon name="download" size={14} />
          <span>
            {diagnosticExportState === 'ok'
              ? 'Diagnostic exporté'
              : diagnosticExportState === 'error'
                ? 'Échec de l’export'
                : 'Exporter le diagnostic'}
          </span>
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {diagnosticExportState === 'ok'
            ? 'Le diagnostic a été exporté.'
            : diagnosticExportState === 'error'
              ? 'Le diagnostic n’a pas pu être exporté.'
              : ''}
        </span>
      </section>
      <PerformanceSessionComparisonPanel currentReport={report} />
      {gpuResources && (
        <PerformanceGpuDiagnosticsPanel
          key={backend}
          resources={gpuResources}
          gpuTimingStatus={gpuTimingStatus}
          onCapture={onCaptureGpuPassProfile}
          medianSampleCount={backend === 'planar2d' ? PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT : undefined}
          isPlanar={backend === 'planar2d'}
        />
      )}
    </section>
  );
}
