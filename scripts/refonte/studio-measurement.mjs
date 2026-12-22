/** C21 browser-side observer. Serialized by Playwright; public CPU metadata only. */
export function installStudioSampler() {
  if (new URLSearchParams(location.search).get('measure') !== '1') return false;
  const core = window.__FLAME_CORE__;
  if (!core || window.__C21_MEASURE__) throw new Error('Cœur absent ou relevé déjà installé.');
  let raf, timer, unsubscribe, resolveDone, rejectDone, start, measurementStart, end;
  let raw, previousQuality, done;
  const quality = () => structuredClone(core.quality);
  const settings = () => ({ maxSubsteps: core.quality.maxSubsteps, pressureCycles: core.quality.pressureCycles,
    renderScale: core.renderParams.renderScale, raySteps: core.renderParams.raySteps, detailOctaves: core.renderParams.detailOctaves,
    suggestedTier: core.quality.suggestedTier });
  const event = (e) => raw?.events.push({ type: e.type, atMs: performance.now(),
    state: document.visibilityState, focused: document.hasFocus(), target: e.target?.id,
    button: e.button, key: e.key, trusted: e.isTrusted, x: e.clientX, y: e.clientY });
  const events = ['visibilitychange', 'focus', 'blur', 'pointerdown', 'pointerup', 'pointercancel', 'keydown', 'keyup'];
  const cleanup = () => {
    cancelAnimationFrame(raf); clearTimeout(timer); unsubscribe?.(); unsubscribe = undefined;
    for (const type of events) window.removeEventListener(type, event, true);
  };
  const boundary = () => ({ atMs: performance.now(), quality: quality(), renderParams: structuredClone(core.renderParams),
    running: core.isRunning, paused: core.isPaused });
  const finish = (failure) => {
    cleanup();
    if (failure) { rejectDone(new Error(failure)); return; }
    raw.end = boundary(); raw.visibilityAtEnd = document.visibilityState;
    resolveDone(raw);
  };
  window.__C21_MEASURE__ = {
    begin({ warmupMs = 5000, measureMs = 15000 } = {}) {
      if (unsubscribe) throw new Error('Relevé déjà en cours.');
      start = undefined; measurementStart = undefined; end = undefined; previousQuality = '';
      raw = { warmupMs, measureMs, rafTimestampsMs: [], coreFrames: [], qualityChanges: [], events: [],
        visibilityAtStart: document.visibilityState, focusedAtStart: document.hasFocus(), begin: boundary() };
      done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
      // Attach a rejection handler immediately, including while Node drives gestures.
      void done.catch(() => {});
      for (const type of events) window.addEventListener(type, event, true);
      unsubscribe = core.onMetrics((m) => {
        const atMs = performance.now(), q = settings();
        raw.coreFrames.push({ atMs, rafMs: Number(document.timeline.currentTime), substeps: m.substeps,
          simulationTime: m.simulationTime, droppedSeconds: m.droppedSeconds, cpuFrameMs: m.cpuFrameMs,
          dispatchesPerStep: m.dispatchesPerStep, activity: { ...m.activity }, ...q });
        const key = JSON.stringify(q);
        if (key !== previousQuality) { raw.qualityChanges.push({ atMs, quality: quality(), renderParams: structuredClone(core.renderParams) }); previousQuality = key; }
      });
      const tick = (t) => {
        start ??= t;
        if (measurementStart === undefined && t - start >= warmupMs) {
          measurementStart = t; end = t + measureMs;
          raw.measurementStartMs = t; raw.warmupElapsedMs = t - start; raw.start = boundary();
        }
        if (measurementStart !== undefined) raw.rafTimestampsMs.push(t);
        if (end !== undefined && t >= end) { finish(); return; }
        raf = requestAnimationFrame(tick);
      };
      timer = setTimeout(() => finish('Délai du relevé dépassé.'), warmupMs + measureMs + 30000);
      raf = requestAnimationFrame(tick);
    },
    get measuring() { return measurementStart !== undefined; },
    result() { return done; },
    mark(label) { raw.events.push({ type: 'mark', label, atMs: performance.now() }); },
    dispose() { cleanup(); delete window.__C21_MEASURE__; },
  };
  return true;
}

export function intervalStatistics(timestamps) {
  const intervals = timestamps.slice(1).map((t, i) => t - timestamps[i]);
  if (!intervals.length || !intervals.every((v) => Number.isFinite(v) && v > 0)) throw new Error('Intervalles rAF positifs requis.');
  const sorted = [...intervals].sort((a, b) => a - b);
  const rates = intervals.map((ms) => 1000 / ms).sort((a, b) => a - b);
  const median = (a) => a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  return { count: intervals.length, elapsedMs: timestamps.at(-1) - timestamps[0], medianFps: median(rates),
    meanFps: intervals.length * 1000 / (timestamps.at(-1) - timestamps[0]),
    p50IntervalMs: median(sorted),
    p95IntervalMs: sorted[Math.ceil(sorted.length * 0.95) - 1], p99IntervalMs: sorted[Math.ceil(sorted.length * 0.99) - 1],
    maxIntervalMs: sorted.at(-1), over20Percent: 100 * intervals.filter((v) => v > 20).length / intervals.length,
    over50Percent: 100 * intervals.filter((v) => v > 50).length / intervals.length };
}

function summarizeQuality(frames, minScaleFloor, minOctavesFloor) {
  if (!frames.length) return null;
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  const metric = (key) => {
    const values = frames.map((f) => f[key]).filter((v) => Number.isFinite(v));
    if (!values.length) return null;
    return { min: Math.min(...values), median: median(values), max: Math.max(...values) };
  };
  const scales = frames.map((f) => f.renderScale).filter((v) => Number.isFinite(v));
  const octaves = frames.map((f) => f.detailOctaves).filter((v) => Number.isFinite(v));
  return {
    renderScale: metric('renderScale'),
    raySteps: metric('raySteps'),
    detailOctaves: metric('detailOctaves'),
    scaleAtOrAboveShare: (threshold) => scales.length ? scales.filter((v) => v >= threshold - 1e-9).length / scales.length : null,
    octavesAtOrAboveShare: (threshold) => octaves.length ? octaves.filter((v) => v >= threshold).length / octaves.length : null,
    underScaleFloorShare: minScaleFloor !== undefined && scales.length ? scales.filter((v) => v < minScaleFloor - 1e-9).length / scales.length : null,
    underOctavesFloorShare: minOctavesFloor !== undefined && octaves.length ? octaves.filter((v) => v < minOctavesFloor).length / octaves.length : null,
  };
}

export function evaluateProfileGoal(summary, goal = {}) {
  const failures = [];
  if (!summary?.valid) failures.push(`fenêtre invalide: ${(summary?.invalidReasons ?? []).join(', ') || 'inconnue'}`);
  const stats = summary?.statistics;
  if (goal.minFps !== undefined && !(stats?.medianFps >= goal.minFps)) {
    failures.push(`cadence médiane ${stats?.medianFps?.toFixed(2) ?? 'n/a'} < ${goal.minFps} i/s`);
  }
  if (goal.maxP95Ms !== undefined && !(stats?.p95IntervalMs <= goal.maxP95Ms)) {
    failures.push(`p95 ${stats?.p95IntervalMs?.toFixed(2) ?? 'n/a'} ms > ${goal.maxP95Ms} ms`);
  }
  const minSimSpeed = goal.minSimSpeed ?? 0.97;
  if (minSimSpeed !== null && !(summary?.simSpeedRatio >= minSimSpeed)) {
    failures.push(`vitesse simulée ${summary?.simSpeedRatio?.toFixed(3) ?? 'n/a'} < ${minSimSpeed}`);
  }
  if (goal.minScale !== undefined && goal.minScaleShare !== undefined) {
    const share = summary?.effectiveQuality?.scaleAtOrAboveShare?.(goal.minScale) ?? summary?.scaleShares?.[goal.minScale] ?? null;
    if (!(share >= goal.minScaleShare)) {
      failures.push(`part d’images avec échelle >= ${goal.minScale}: ${share === null ? 'n/a' : (share * 100).toFixed(1) + '%'} < ${(goal.minScaleShare * 100).toFixed(1)}%`);
    }
  }
  if (goal.minOctaves !== undefined && goal.minOctavesShare !== undefined) {
    const share = summary?.effectiveQuality?.octavesAtOrAboveShare?.(goal.minOctaves) ?? summary?.octaveShares?.[goal.minOctaves] ?? null;
    if (!(share >= goal.minOctavesShare)) {
      failures.push(`part d’images avec octaves >= ${goal.minOctaves}: ${share === null ? 'n/a' : (share * 100).toFixed(1) + '%'} < ${(goal.minOctavesShare * 100).toFixed(1)}%`);
    }
  }
  return { pass: failures.length === 0, failures };
}

export function summarizeStudio(raw, from = raw.rafTimestampsMs[0], to = raw.rafTimestampsMs.at(-1), { nested = false } = {}) {
  const timestamps = raw.rafTimestampsMs.filter((t) => t >= from && t <= to);
  const statistics = intervalStatistics(timestamps);
  const frames = raw.coreFrames.filter((f) => f.rafMs >= from && f.rafMs <= to);
  const last = frames.at(-1), first = frames[0];
  const invalidReasons = [];
  if (raw.visibilityAtStart !== 'visible' || raw.visibilityAtEnd !== 'visible'
    || raw.events.some((e) => e.type === 'visibilitychange' && e.state !== 'visible')) invalidReasons.push('Onglet masqué.');
  if (!first || !last || last.simulationTime <= first.simulationTime) invalidReasons.push('Simulation sans progression.');
  const skipped = timestamps.slice(1).filter((t, i) => t - timestamps[i] > 250).length;
  if (frames.length < statistics.count - skipped - 2) invalidReasons.push('Frames du cœur manquantes.');
  if (!raw.start?.running || raw.start?.paused || !raw.end?.running || raw.end?.paused) invalidReasons.push('Cœur arrêté ou en pause.');
  const simulationSeconds = last && first ? last.simulationTime - first.simulationTime : null;
  const simSpeedRatio = simulationSeconds !== null && statistics.elapsedMs > 0
    ? simulationSeconds / (statistics.elapsedMs / 1000) : null;
  const qStats = summarizeQuality(frames, raw.start?.renderParams?.renderScale, raw.start?.renderParams?.detailOctaves);
  const effectiveQuality = qStats ? {
    renderScale: qStats.renderScale,
    raySteps: qStats.raySteps,
    detailOctaves: qStats.detailOctaves,
    underScaleFloorShare: qStats.underScaleFloorShare,
    underOctavesFloorShare: qStats.underOctavesFloorShare,
    scaleAtOrAboveShare: qStats.scaleAtOrAboveShare,
    octavesAtOrAboveShare: qStats.octavesAtOrAboveShare,
  } : null;
  const scaleShares = qStats ? Object.fromEntries([0.5, 0.75, 0.85, 1].map((t) => [t, qStats.scaleAtOrAboveShare(t)])) : null;
  const octaveShares = qStats ? Object.fromEntries([0, 1, 2].map((t) => [t, qStats.octavesAtOrAboveShare(t)])) : null;
  const last20s = !nested && statistics.elapsedMs >= 25000 ? summarizeStudio(raw, to - 20000, to, { nested: true }) : null;
  return { statistics, valid: !invalidReasons.length, invalidReasons,
    meetsCriterion: !invalidReasons.length && statistics.medianFps >= 55 && statistics.p95IntervalMs <= 20,
    substeps: Object.fromEntries([0, 1, 2].map((n) => [n, frames.filter((f) => f.substeps === n).length])),
    finalSettings: last && { substeps: last.substeps, maxSubsteps: last.maxSubsteps, pressureCycles: last.pressureCycles,
      renderScale: last.renderScale, raySteps: last.raySteps, detailOctaves: last.detailOctaves, suggestedTier: last.suggestedTier },
    // C83: the range the governor held over the window, beside the final values.
    windowSettings: frames.length ? Object.fromEntries(['renderScale', 'raySteps', 'detailOctaves'].map((key) => {
      const values = frames.map((f) => f[key]).filter((v) => v !== undefined);
      return [key, values.length ? [Math.min(...values), Math.max(...values)] : null];
    })) : null,
    qualityChangeCount: Array.isArray(raw.qualityChanges) ? raw.qualityChanges.length : 0,
    effectiveQuality, scaleShares, octaveShares,
    simSpeedRatio, simulationSeconds,
    droppedSeconds: last && first ? last.droppedSeconds - first.droppedSeconds : null,
    ...(nested ? {} : { last20s }) };
}
