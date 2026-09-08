import { useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent } from 'react';
import {
  comparePerformanceBaselineVersions,
  createPerformanceBaselineContextKey,
  MIN_PERFORMANCE_BASELINE_REPETITIONS,
  performanceBaselineLibrary,
  type PerformanceBaselineEvaluation,
  type PerformanceBaselineListResult,
  type PerformanceBaselineVersionSummary,
} from '../diagnostics/performanceBaselineLibrary';
import {
  comparePerformanceSessions,
  MAX_PERFORMANCE_SESSION_IMPORT_BYTES,
  parsePerformanceSessionReport,
  type PerformanceComparisonMetric,
  type PerformanceSessionComparison,
} from '../diagnostics/performanceSessionComparison';
import type { PerformanceSessionReport } from '../diagnostics/performanceSession';
import { downloadJson } from '../utils/downloadBlob';
import { PanelIcon } from './ControlPrimitives';

interface PerformanceSessionComparisonPanelProps {
  currentReport: PerformanceSessionReport | null;
}

interface LoadedSession {
  label: string;
  report: PerformanceSessionReport;
  localSummary?: PerformanceBaselineVersionSummary;
}

type Slot = 'a' | 'b';

function compactSessionLabel(report: PerformanceSessionReport): string {
  const backend = report.backends.length === 1 ? report.backends[0] : 'multi-backend';
  const quality = report.qualities.length === 1 ? ` · ${report.qualities[0]}` : '';
  return `${backend}${quality} · ${new Date(report.generatedAt).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function formatValue(value: number, unit: PerformanceComparisonMetric['unit']): string {
  if (!Number.isFinite(value)) return '—';
  const digits = unit === 's' ? 3 : 1;
  return `${value.toFixed(digits)} ${unit}`;
}

function formatSigned(value: number, unit: PerformanceComparisonMetric['unit']): string {
  if (!Number.isFinite(value)) return '—';
  const digits = unit === 's' ? 3 : 1;
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)} ${unit}`;
}

function metricTrend(metric: PerformanceComparisonMetric): 'better' | 'stable' | 'worse' | 'empty' {
  if (!metric.available || metric.improvementPercent === null) return 'empty';
  if (metric.improvementPercent > 3) return 'better';
  if (metric.improvementPercent < -3) return 'worse';
  return 'stable';
}

interface BaselineLibraryUiState {
  library: PerformanceBaselineListResult | null;
  activeRevision: number | null;
  message: string | null;
}

type BaselineLibraryUiAction =
  | { type: 'initial-success'; library: PerformanceBaselineListResult }
  | { type: 'initial-failure'; message: string }
  | { type: 'start'; revision: number }
  | {
    type: 'success';
    revision: number;
    library: PerformanceBaselineListResult;
    message: string;
  }
  | { type: 'failure'; revision: number; message: string }
  | { type: 'finish'; revision: number };

const INITIAL_BASELINE_LIBRARY_UI_STATE: BaselineLibraryUiState = {
  library: null,
  activeRevision: null,
  message: null,
};

function baselineLibraryUiReducer(
  state: BaselineLibraryUiState,
  action: BaselineLibraryUiAction,
): BaselineLibraryUiState {
  switch (action.type) {
    case 'initial-success':
      return { ...state, library: action.library };
    case 'initial-failure':
      return { ...state, message: action.message };
    case 'start':
      return { ...state, activeRevision: action.revision, message: null };
    case 'success':
      return state.activeRevision === action.revision
        ? { ...state, library: action.library, message: action.message }
        : state;
    case 'failure':
      return state.activeRevision === action.revision
        ? { ...state, message: action.message }
        : state;
    case 'finish':
      return state.activeRevision === action.revision
        ? { ...state, activeRevision: null }
        : state;
  }
}

function usePerformanceComparisonSlots(currentReport: PerformanceSessionReport | null) {
  const [baseline, setBaseline] = useState<LoadedSession | null>(null);
  const [candidate, setCandidate] = useState<LoadedSession | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRevisionRef = useRef<Record<Slot, number>>({ a: 0, b: 0 });
  const comparison = useMemo(() => (
    baseline && candidate
      ? comparePerformanceSessions(baseline.report, candidate.report, {
        allowApplicationVersionDifference: Boolean(
          baseline.localSummary && candidate.localSummary,
        ),
      })
      : null
  ), [baseline, candidate]);
  const localEvaluation = useMemo(() => (
    baseline?.localSummary && candidate?.localSummary
      ? comparePerformanceBaselineVersions(baseline.localSummary, candidate.localSummary)
      : null
  ), [baseline, candidate]);

  const setSlot = (slot: Slot, session: LoadedSession | null) => {
    if (slot === 'a') setBaseline(session);
    else setCandidate(session);
    setError(null);
  };
  const useCurrent = (slot: Slot) => {
    if (!currentReport) return;
    setSlot(slot, {
      label: `Session actuelle · ${compactSessionLabel(currentReport)}`,
      report: parsePerformanceSessionReport(currentReport),
    });
  };
  const useLocalSummary = (slot: Slot, summary: PerformanceBaselineVersionSummary) => {
    setSlot(slot, {
      label: `Médiane ${summary.applicationVersion} · ${summary.repetitionCount} répétitions`,
      report: parsePerformanceSessionReport(summary.medianReport),
      localSummary: summary,
    });
  };
  const loadFile = async (slot: Slot, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_PERFORMANCE_SESSION_IMPORT_BYTES) {
      setError(`Le rapport dépasse la limite de ${(MAX_PERFORMANCE_SESSION_IMPORT_BYTES / 1024 / 1024).toFixed(0)} Mio.`);
      return;
    }
    const revision = loadRevisionRef.current[slot] + 1;
    loadRevisionRef.current[slot] = revision;
    setLoadingSlot(slot);
    setError(null);
    try {
      const parsed = parsePerformanceSessionReport(JSON.parse(await file.text()) as unknown);
      if (loadRevisionRef.current[slot] !== revision) return;
      setSlot(slot, { label: file.name.slice(0, 120), report: parsed });
    } catch (loadError) {
      if (loadRevisionRef.current[slot] !== revision) return;
      setError(loadError instanceof Error ? loadError.message : 'Rapport JSON illisible.');
    } finally {
      if (loadRevisionRef.current[slot] === revision) setLoadingSlot(null);
    }
  };
  const reset = () => {
    loadRevisionRef.current.a += 1;
    loadRevisionRef.current.b += 1;
    setBaseline(null);
    setCandidate(null);
    setLoadingSlot(null);
    setError(null);
  };

  return {
    baseline,
    candidate,
    comparison,
    localEvaluation,
    loadingSlot,
    error,
    loadFile,
    reset,
    useCurrent,
    useLocalSummary,
  };
}

function useLocalPerformanceBaselineLibrary(currentReport: PerformanceSessionReport | null) {
  const [state, dispatch] = useReducer(
    baselineLibraryUiReducer,
    INITIAL_BASELINE_LIBRARY_UI_STATE,
  );
  const revisionRef = useRef(0);

  useEffect(() => {
    const revision = revisionRef.current + 1;
    revisionRef.current = revision;
    void performanceBaselineLibrary.list().then((result) => {
      if (revisionRef.current === revision) {
        dispatch({ type: 'initial-success', library: result });
      }
    }).catch((loadError: unknown) => {
      if (revisionRef.current !== revision) return;
      dispatch({
        type: 'initial-failure',
        message: loadError instanceof Error
          ? loadError.message
          : 'Bibliothèque de baselines illisible.',
      });
    });
    return () => {
      revisionRef.current += 1;
    };
  }, []);

  const updateLibrary = async (
    operation: () => Promise<PerformanceBaselineListResult>,
    successMessage: (result: PerformanceBaselineListResult) => string,
  ) => {
    const revision = revisionRef.current + 1;
    revisionRef.current = revision;
    dispatch({ type: 'start', revision });
    try {
      const result = await operation();
      if (revisionRef.current !== revision) return;
      dispatch({
        type: 'success',
        revision,
        library: result,
        message: result.storage.message ?? successMessage(result),
      });
    } catch (operationError) {
      if (revisionRef.current !== revision) return;
      dispatch({
        type: 'failure',
        revision,
        message: operationError instanceof Error
          ? operationError.message
          : 'Opération de baseline impossible.',
      });
    } finally {
      dispatch({ type: 'finish', revision });
    }
  };

  const touchVersion = (summary: PerformanceBaselineVersionSummary) => updateLibrary(
    () => performanceBaselineLibrary.touchVersion(
      summary.contextKey,
      summary.applicationVersion,
    ),
    () => `Baseline ${summary.applicationVersion} marquée comme récemment utilisée.`,
  );
  const addCurrent = () => {
    if (!currentReport) return Promise.resolve();
    return updateLibrary(
      () => performanceBaselineLibrary.addReport(currentReport),
      (result) => {
        if ('duplicate' in result && result.duplicate === true) {
          return 'Cette session est déjà enregistrée; elle ne compte pas comme nouvelle répétition.';
        }
        const currentContextKey = createPerformanceBaselineContextKey(currentReport);
        const latest = result.summaries.find(({ applicationVersion, contextKey }) => (
          contextKey === currentContextKey
          && applicationVersion === currentReport.context?.applicationVersion
        ));
        const message = latest?.eligible
          ? `Répétition enregistrée · médiane éligible (${latest.repetitionCount}).`
          : `Répétition enregistrée · ${latest?.repetitionCount ?? 1}/${MIN_PERFORMANCE_BASELINE_REPETITIONS} avant verdict.`;
        return 'evictedIds' in result
          && Array.isArray(result.evictedIds)
          && result.evictedIds.length > 0
          ? `${message} LRU : ${result.evictedIds.length} ancienne(s) entrée(s) évincée(s).`
          : message;
      },
    );
  };
  const deleteVersion = (summary: PerformanceBaselineVersionSummary) => {
    if (!window.confirm(
      `Supprimer les ${summary.repetitionCount} répétitions locales de ${summary.applicationVersion} ?`,
    )) return;
    void updateLibrary(
      () => performanceBaselineLibrary.deleteVersion(
        summary.contextKey,
        summary.applicationVersion,
      ),
      () => `Baseline ${summary.applicationVersion} supprimée.`,
    );
  };
  const exportVersion = async (summary: PerformanceBaselineVersionSummary) => {
    const revision = revisionRef.current + 1;
    revisionRef.current = revision;
    dispatch({ type: 'start', revision });
    try {
      const touched = await performanceBaselineLibrary.touchVersion(
        summary.contextKey,
        summary.applicationVersion,
      );
      if (revisionRef.current !== revision) return;
      dispatch({
        type: 'success',
        revision,
        library: touched,
        message: touched.storage.message ?? `Baseline ${summary.applicationVersion} exportée.`,
      });
      const payload = await performanceBaselineLibrary.exportVersion(
        summary.contextKey,
        summary.applicationVersion,
      );
      if (revisionRef.current !== revision) return;
      downloadJson(
        `flame-lab-baseline-${summary.applicationVersion}-${Date.now()}.json`,
        payload,
      );
    } catch (exportError) {
      if (revisionRef.current !== revision) return;
      dispatch({
        type: 'failure',
        revision,
        message: exportError instanceof Error ? exportError.message : 'Export impossible.',
      });
    } finally {
      dispatch({ type: 'finish', revision });
    }
  };

  return {
    library: state.library,
    libraryBusy: state.activeRevision !== null,
    libraryMessage: state.message,
    addCurrent,
    deleteVersion,
    exportVersion,
    touchVersion,
  };
}

type ComparisonSlots = ReturnType<typeof usePerformanceComparisonSlots>;
type LocalBaselineLibrary = ReturnType<typeof useLocalPerformanceBaselineLibrary>;

function ComparisonInputs({
  currentReport,
  slots,
}: {
  currentReport: PerformanceSessionReport | null;
  slots: ComparisonSlots;
}) {
  return (
    <>
      <div className="perf-compare__heading">
        <div>
          <strong>Comparer A/B</strong>
          <span>A = référence · B = candidate</span>
        </div>
        {(slots.baseline || slots.candidate) && (
          <button
            type="button"
            className="perf-compare__reset"
            onClick={slots.reset}
            aria-label="Effacer la comparaison"
            data-tip="Effacer la comparaison"
          >
            <PanelIcon name="trash" size={13} />
          </button>
        )}
      </div>
      <div className="perf-compare__slots">
        {(['a', 'b'] as const).map((slot) => {
          const loaded = slot === 'a' ? slots.baseline : slots.candidate;
          return (
            <label className="perf-compare__slot" data-loaded={loaded ? 'true' : 'false'} key={slot}>
              <input
                type="file"
                accept=".json,application/json"
                aria-label={`Charger le rapport ${slot.toUpperCase()}`}
                onChange={(event) => void slots.loadFile(slot, event)}
                disabled={slots.loadingSlot !== null}
              />
              <PanelIcon name="upload" size={13} />
              <span>
                <b>{slot.toUpperCase()}</b>
                <small>{slots.loadingSlot === slot ? 'Lecture…' : loaded?.label ?? 'Charger un rapport'}</small>
              </span>
            </label>
          );
        })}
      </div>
      {currentReport && (
        <div className="perf-compare__current-actions">
          <span>Session terminée</span>
          <button type="button" onClick={() => slots.useCurrent('a')}>Utiliser en A</button>
          <button type="button" onClick={() => slots.useCurrent('b')}>Utiliser en B</button>
        </div>
      )}
    </>
  );
}

function LocalBaselineLibraryView({
  currentReport,
  baselineLibrary,
  onUseSummary,
}: {
  currentReport: PerformanceSessionReport | null;
  baselineLibrary: LocalBaselineLibrary;
  onUseSummary: (slot: Slot, summary: PerformanceBaselineVersionSummary) => void;
}) {
  const { library, libraryBusy, libraryMessage } = baselineLibrary;
  return (
    <>
      <div
        className="perf-compare__current-actions"
        aria-label="Bibliothèque de baselines locales"
        aria-busy={libraryBusy}
      >
        <span>
          Baselines locales · {library?.records.length ?? 0} entrée
          {(library?.records.length ?? 0) > 1 ? 's' : ''}
          {library ? ` · ${(library.totalBytes / 1024 / 1024).toFixed(1)} Mio` : ''}
        </span>
        <button
          type="button"
          onClick={() => void baselineLibrary.addCurrent()}
          disabled={!currentReport || libraryBusy}
        >
          Ajouter la répétition
        </button>
      </div>
      {library?.summaries.map((summary) => {
        const context = summary.medianReport.context!;
        return (
          <div
            className="perf-compare__current-actions"
            key={`${summary.contextKey}\u0000${summary.applicationVersion}`}
          >
            <span title={`${context.userAgent} · ${context.adapterLabel ?? context.adapterKey}`}>
              {summary.applicationVersion} · {context.backend}
              {context.quality ? `/${context.quality}` : ''}
              {' · '}{summary.repetitionCount}/{MIN_PERFORMANCE_BASELINE_REPETITIONS}
              {summary.eligible ? ' · médiane éligible' : ' · aucun verdict'}
            </span>
            <button type="button" aria-label={`Utiliser la médiane ${summary.applicationVersion} en A`} onClick={() => onUseSummary('a', summary)} disabled={libraryBusy}>A</button>
            <button type="button" aria-label={`Utiliser la médiane ${summary.applicationVersion} en B`} onClick={() => onUseSummary('b', summary)} disabled={libraryBusy}>B</button>
            <button type="button" aria-label={`Exporter la baseline ${summary.applicationVersion}`} onClick={() => void baselineLibrary.exportVersion(summary)} disabled={libraryBusy}>Exporter</button>
            <button type="button" aria-label={`Supprimer la baseline ${summary.applicationVersion}`} onClick={() => baselineLibrary.deleteVersion(summary)} disabled={libraryBusy}>Supprimer</button>
          </div>
        );
      })}
      {(library?.storage.message || libraryMessage || (library?.warnings.length ?? 0) > 0) && (
        <p
          className="perf-compare__message"
          data-state={library?.storage.mode === 'memory-fallback'
            || (library?.warnings.length ?? 0) > 0 ? 'error' : 'stable'}
          role="status"
        >
          {library?.storage.message ?? libraryMessage ?? library?.warnings[0]}
        </p>
      )}
    </>
  );
}

function comparisonStatusMessage(
  comparison: PerformanceSessionComparison,
  localEvaluation: PerformanceBaselineEvaluation | null,
): string {
  if (localEvaluation?.status === 'insufficient-repetitions') {
    return `Médianes affichées sans verdict · ${localEvaluation.baselineRepetitions}/${MIN_PERFORMANCE_BASELINE_REPETITIONS} en A et ${localEvaluation.candidateRepetitions}/${MIN_PERFORMANCE_BASELINE_REPETITIONS} en B.`;
  }
  if (localEvaluation?.status === 'incompatible') {
    return `Comparaison locale refusée · ${localEvaluation.issues.join(' ')}`;
  }
  if (comparison.status === 'incompatible') {
    return `Comparaison refusée · ${comparison.issues.join(' ')}`;
  }
  if (comparison.status === 'incomplete-context') {
    return `Comparaison indicative · ${comparison.warnings.join(' ')}`;
  }
  if (comparison.verdict === 'improvement') {
    return localEvaluation
      ? 'Médianes locales 5×5 ou plus · tendance favorable, pas un SLA'
      : 'Contexte identique · tendance favorable';
  }
  if (comparison.verdict === 'regression') {
    return localEvaluation
      ? 'Médianes locales 5×5 ou plus · régression possible, sans significativité ni SLA'
      : 'Contexte identique · variation défavorable indicative; 5 répétitions par version requises pour une régression possible';
  }
  if (comparison.verdict === 'stable') {
    return localEvaluation
      ? 'Médianes locales 5×5 ou plus · variation sous ±3 %, pas un SLA'
      : 'Contexte identique · variation sous ±3 %';
  }
  return 'Contexte identique · métriques insuffisantes';
}

function ComparisonResultView({
  comparison,
  localEvaluation,
}: {
  comparison: PerformanceSessionComparison | null;
  localEvaluation: PerformanceBaselineEvaluation | null;
}) {
  if (!comparison) return null;
  const state = localEvaluation?.status === 'insufficient-repetitions'
    ? 'incomplete-context'
    : localEvaluation?.status === 'incompatible'
      ? 'incompatible'
      : comparison.status === 'comparable'
        ? comparison.verdict
        : comparison.status;
  return (
    <div className="perf-compare__result">
      <p
        className="perf-compare__message"
        data-state={state}
        role="status"
        aria-live="polite"
      >
        {comparisonStatusMessage(comparison, localEvaluation)}
      </p>
      {comparison.metrics.length > 0 && (
        <dl className="perf-compare__metrics">
          {comparison.metrics.map((metric) => (
            <div key={metric.id} data-trend={metricTrend(metric)}>
              <dt>{metric.label}</dt>
              <dd>
                {metric.available ? (
                  <>
                    <span>{formatValue(metric.baseline, metric.unit)} → {formatValue(metric.candidate, metric.unit)}</span>
                    <strong>
                      Δ {formatSigned(metric.delta, metric.unit)}
                      {metric.deltaPercent === null
                        ? ''
                        : ` · ${metric.deltaPercent > 0 ? '+' : ''}${metric.deltaPercent.toFixed(1)} %`}
                    </strong>
                  </>
                ) : <span>Non disponible dans les deux rapports</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function PerformanceSessionComparisonPanel({
  currentReport,
}: PerformanceSessionComparisonPanelProps) {
  const slots = usePerformanceComparisonSlots(currentReport);
  const baselineLibrary = useLocalPerformanceBaselineLibrary(currentReport);
  const useLocalSummary = (slot: Slot, summary: PerformanceBaselineVersionSummary) => {
    slots.useLocalSummary(slot, summary);
    void baselineLibrary.touchVersion(summary);
  };
  return (
    <section className="perf-compare" aria-label="Comparateur de sessions A/B">
      <ComparisonInputs currentReport={currentReport} slots={slots} />
      <LocalBaselineLibraryView
        currentReport={currentReport}
        baselineLibrary={baselineLibrary}
        onUseSummary={useLocalSummary}
      />
      {slots.error && (
        <p className="perf-compare__message" data-state="error" role="alert">
          {slots.error}
        </p>
      )}
      <ComparisonResultView
        comparison={slots.comparison}
        localEvaluation={slots.localEvaluation}
      />
    </section>
  );
}
