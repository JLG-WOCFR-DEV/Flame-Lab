import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addPerformanceSessionMarker,
  appendPerformanceSessionSample,
  createPerformanceSession,
  finishPerformanceSession,
  type PerformanceSessionDraft,
  type PerformanceSessionContext,
  type PerformanceSessionContextInput,
  type PerformanceSessionReport,
  type PerformanceSessionSampleInput,
} from '../diagnostics/performanceSession';
import {
  beginRuntimeProfiling,
  endRuntimeProfiling,
  getRuntimeEvents,
  getRuntimeTimingSamples,
  recordRuntimeEvent,
} from '../diagnostics/runtimeProfiler';
import {
  beginFrameIntervalSession,
  endFrameIntervalSession,
} from '../diagnostics/frameIntervalSession';

export type PerformanceSessionStatus = 'idle' | 'recording' | 'complete';

export interface PerformanceSessionProgress {
  durationMs: number;
  sampleCount: number;
  markerCount: number;
  droppedSampleCount: number;
}

export interface PerformanceSessionRecorder {
  status: PerformanceSessionStatus;
  progress: PerformanceSessionProgress;
  report: PerformanceSessionReport | null;
  start(): void;
  mark(label?: string): void;
  stop(): PerformanceSessionReport | null;
  reset(): void;
}

const EMPTY_PROGRESS: PerformanceSessionProgress = {
  durationMs: 0,
  sampleCount: 0,
  markerCount: 0,
  droppedSampleCount: 0,
};

function progressFrom(session: PerformanceSessionDraft): PerformanceSessionProgress {
  return {
    durationMs: session.samples.at(-1)?.elapsedMs ?? 0,
    sampleCount: session.totalSampleCount,
    markerCount: session.markers.length,
    droppedSampleCount: session.droppedSampleCount,
  };
}

/**
 * Records already-published CPU metric windows. It never requests a GPU
 * timestamp or volumetric readback and keeps the mutable buffer out of React.
 */
export function usePerformanceSessionRecorder(
  currentSample: PerformanceSessionSampleInput,
  currentContext: PerformanceSessionContextInput,
): PerformanceSessionRecorder {
  const sessionRef = useRef<PerformanceSessionDraft | null>(null);
  const contextRef = useRef<PerformanceSessionContext | null>(null);
  const [status, setStatus] = useState<PerformanceSessionStatus>('idle');
  const [progress, setProgress] = useState<PerformanceSessionProgress>(EMPTY_PROGRESS);
  const [report, setReport] = useState<PerformanceSessionReport | null>(null);

  useEffect(() => {
    if (status !== 'recording' || !sessionRef.current) return;
    const next = appendPerformanceSessionSample(sessionRef.current, currentSample);
    sessionRef.current = next;
    setProgress(progressFrom(next));
  }, [currentSample, status]);

  useEffect(() => () => endRuntimeProfiling(), []);

  const start = useCallback(() => {
    const nowMs = Date.now();
    const next = createPerformanceSession({ nowMs });
    contextRef.current = {
      ...currentContext,
      capturedAt: new Date(nowMs).toISOString(),
    };
    beginRuntimeProfiling();
    beginFrameIntervalSession({ nowMs, phase: 'measure' });
    recordRuntimeEvent({
      kind: 'session',
      scope: 'profiler',
      message: 'Session de profilage démarrée',
    }, nowMs);
    sessionRef.current = next;
    setReport(null);
    setProgress(progressFrom(next));
    setStatus('recording');
  }, [currentContext]);

  const mark = useCallback((label?: string) => {
    if (!sessionRef.current || status !== 'recording') return;
    const next = addPerformanceSessionMarker(sessionRef.current, label);
    sessionRef.current = next;
    setProgress(progressFrom(next));
  }, [status]);

  const stop = useCallback(() => {
    if (!sessionRef.current || status !== 'recording') return null;
    const nowMs = Date.now();
    endRuntimeProfiling();
    const frameIntervals = endFrameIntervalSession(nowMs);
    recordRuntimeEvent({
      kind: 'session',
      scope: 'profiler',
      message: 'Session de profilage arrêtée',
    }, nowMs);
    const nextReport = finishPerformanceSession(sessionRef.current, nowMs, {
      runtimeEvents: getRuntimeEvents({ sinceMs: sessionRef.current.startedAtMs }),
      timingSamples: getRuntimeTimingSamples({ sinceMs: sessionRef.current.startedAtMs }),
      context: contextRef.current,
      frameIntervals,
    });
    window.__FLAME_LAB_PERFORMANCE_SESSION__ = nextReport;
    window.__FLAME_LAB_FRAME_INTERVAL_SESSION__ = frameIntervals ?? undefined;
    setReport(nextReport);
    setProgress(progressFrom(sessionRef.current));
    setStatus('complete');
    return nextReport;
  }, [status]);

  const reset = useCallback(() => {
    endRuntimeProfiling();
    endFrameIntervalSession();
    sessionRef.current = null;
    contextRef.current = null;
    delete window.__FLAME_LAB_PERFORMANCE_SESSION__;
    delete window.__FLAME_LAB_FRAME_INTERVAL_SESSION__;
    setReport(null);
    setProgress(EMPTY_PROGRESS);
    setStatus('idle');
  }, []);

  return { status, progress, report, start, mark, stop, reset };
}
