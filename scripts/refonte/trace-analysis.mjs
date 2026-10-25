import assert from 'node:assert/strict';

export function stats(values) {
  assert.ok(values.length && values.every((v) => Number.isFinite(v) && v >= 0), 'Échantillons finis requis.');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
  return { count: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
    median: sorted.length % 2 ? rank(0.5) : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    p95: rank(0.95), max: sorted.at(-1) };
}

export function correlation(a, b) {
  assert.equal(a.length, b.length);
  if (a.length < 3) return null;
  const ma = stats(a).mean, mb = stats(b).mean;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; xy += x * y; xx += x * x; yy += y * y; }
  return xx * yy > 1e-12 ? xy / Math.sqrt(xx * yy) : null;
}

export function summarize(raw) {
  const intervals = raw.rafTimestampsMs.slice(1).map((t, i) => t - raw.rafTimestampsMs[i]);
  const frames = raw.frames;
  const start = raw.rafTimestampsMs[0], end = raw.rafTimestampsMs.at(-1);
  const samples = raw.gpu.filter((s) => s.rafMs >= start && (raw.engine ? s.rafMs <= end : s.rafMs < end));
  const ids = new Map(frames.map((f, i) => [f.id, i]));
  const joined = samples.map((s) => {
    const i = ids.get(s.frameId), f = frames[i];
    assert.ok(f && f.rafMs === s.rafMs, 'Échantillon GPU sans frame CPU correspondante.');
    return { frameId: s.frameId, gpuMs: s.totalMs, computeMs: s.computeMs,
      renderMs: s.renderMs, cpuMs: f.cpuMs, substeps: f.substeps,
      previousIntervalMs: f.intervalMs, nextIntervalMs: frames[i + 1]?.intervalMs ?? null };
  });
  const next = joined.filter((f) => f.nextIntervalMs !== null && f.previousIntervalMs !== null && f.substeps !== null);
  const presentStats = values => {
    const present = values.filter(v => v !== null);
    return present.length ? { ...stats(present), absent: values.length - present.length } : null;
  };
  const histogram = { under12: 0, near16_7: 0, between22and28: 0, near33_3: 0, above39: 0 };
  for (const ms of intervals) histogram[ms < 12 ? 'under12' : ms < 22 ? 'near16_7' : ms < 28 ? 'between22and28' : ms < 39 ? 'near33_3' : 'above39']++;
  const cadence = intervals.map((ms) => ms >= 12 && ms < 22 ? 1 : ms >= 28 && ms < 39 ? 2 : 0);
  const transitions = {};
  for (let i = 1; i < cadence.length; i++) { const key = `${cadence[i - 1]}->${cadence[i]}`; transitions[key] = (transitions[key] ?? 0) + 1; }
  return { raf: stats(intervals), cpu: stats(frames.map((f) => f.cpuMs)),
    gpu: samples.length ? { compute: presentStats(samples.map((s) => s.computeMs)), render: presentStats(samples.map((s) => s.renderMs)),
      simulation: presentStats(samples.map((s) => s.simulationMs)), light: presentStats(samples.map((s) => s.lightMs)),
      total: stats(samples.map((s) => s.totalMs)), span: stats(samples.map((s) => s.spanMs)),
      sections: Object.fromEntries(['simulation','light','scene','raymarch','temporal','bloom','composition'].map(section => [section, presentStats(samples.map(s => s.sections?.[section]?.ms ?? null))])),
      renderPassSum: stats(samples.map((s) => s.renderPassSumMs)) } : null,
    histogram, transitions, over20Percent: 100 * intervals.filter((v) => v > 20).length / intervals.length,
    substeps: Object.fromEntries([0, 1, 2].map((n) => [n, frames.filter((f) => f.substeps === n).length])),
    correlations: { samples: next.length, gpuToNextRaf: correlation(next.map((f) => f.gpuMs), next.map((f) => f.nextIntervalMs)),
      gpuToPreviousRaf: correlation(next.map((f) => f.gpuMs), next.map((f) => f.previousIntervalMs)),
      substepsToGpu: correlation(next.map((f) => f.substeps), next.map((f) => f.gpuMs)),
      cpuToNextRaf: correlation(next.map((f) => f.cpuMs), next.map((f) => f.nextIntervalMs)) }, joined };
}
