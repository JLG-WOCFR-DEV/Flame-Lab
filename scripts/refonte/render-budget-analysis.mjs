// C83: pure CPU reduction of the render-budget campaign (no GPU, no browser).
// Apple GPUs overlap and nest the begin/end stamps of render passes: the output pass
// opens first and the raymarch, temporal and bloom passes run inside it. The frame
// total is therefore the UNION of its ranges (rangeTiming, src/core-app/traceTiming.ts),
// never a sum nor an attribution by end order (C83 review: [0,10] + [2,5] is 10, not 8).
// Each pass is reported by its own duration (end − start); those durations overlap and
// do not add up to the total.
import { rangeTiming } from '../../src/core-app/traceTiming.ts';

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};
const round3 = (value) => Math.round(value * 1000) / 1000;

/** Label each range of one frame by the renderer call it belongs to (call order per kind). */
export function labelFrame(ranges, calls) {
  const order = (r) => Number(String(r.uid).split(':')[1]);
  const named = [];
  let mismatched = false;
  for (const kind of ['compute', 'render']) {
    const group = ranges.filter((r) => r.kind === kind).sort((a, b) => order(a) - order(b));
    const names = calls.filter((c) => c.kind === kind).map((c) => c.label);
    if (names.length !== group.length) mismatched = true;
    group.forEach((r, i) => named.push({ ...r, label: `${r.section}/${names.length === group.length ? names[i] : `${kind}:${r.section}`}` }));
  }
  return { named, mismatched };
}

/** Union, span and plain sum of one frame's ranges, plus each pass's own duration. */
export function frameBudget(ranges) {
  const { unionMs, spanMs } = rangeTiming(ranges);
  const byLabel = {};
  let sumMs = 0;
  for (const r of ranges) {
    const ms = Number(BigInt(r.endNs) - BigInt(r.startNs)) / 1e6;
    sumMs += ms;
    const key = r.label ?? r.section;
    byLabel[key] = (byLabel[key] ?? 0) + ms;
  }
  return { unionMs, spanMs, sumMs, byLabel };
}

/** Per-frame medians of a window: union total, span, sum, and each pass's own duration. */
export function summarizeBudget(ranges, calls) {
  const frames = new Map();
  for (const r of ranges) {
    if (!frames.has(r.frameIndex)) frames.set(r.frameIndex, []);
    frames.get(r.frameIndex).push(r);
  }
  const unions = [], spans = [], sums = [], perLabel = {};
  let mismatches = 0;
  for (const [f, group] of frames) {
    const { named, mismatched } = labelFrame(group, calls.filter((c) => c.f === f));
    if (mismatched) mismatches += 1;
    const budget = frameBudget(named);
    unions.push(budget.unionMs); spans.push(budget.spanMs); sums.push(budget.sumMs);
    for (const [key, ms] of Object.entries(budget.byLabel)) (perLabel[key] ??= []).push(ms);
  }
  const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const durationMedianByLabel = Object.fromEntries(Object.entries(perLabel)
    .map(([k, v]) => [k, round3(median(v))]).sort((a, b) => b[1] - a[1]));
  // The raymarch is the volume render pass (FlameVolumeRenderer volumeScene).
  const marchKey = Object.keys(perLabel).find((k) => k.startsWith('raymarch/'));
  return {
    frames: frames.size, mismatches,
    unionMedianMs: median(unions), unionMeanMs: mean(unions), spanMedianMs: median(spans), sumMedianMs: median(sums),
    marchMedianMs: marchKey ? median(perLabel[marchKey]) : null, durationMedianByLabel,
  };
}

/** Rounds alternate A/B… and the full reverse, so the witness is measured first and last. */
export function roundOrder(variants, round) {
  return round % 2 ? [...variants].reverse() : [...variants];
}

/** Node-side bound on a page call, in case the page itself stops answering. */
export function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })])
    .finally(() => clearTimeout(timer));
}

/**
 * C83 second review: wait for the machine-wide GPU campaign lock, but not forever. `acquire`
 * throws « Campagne GPU déjà active… » while another campaign holds it; any other error, or
 * the deadline, rejects with a clear message.
 */
export async function waitForCampaignLock(acquire, { timeoutMs, pollMs = 10000, log = () => {} }) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { return await acquire(); }
    catch (error) {
      if (!String(error?.message).startsWith('Campagne GPU déjà active')) throw error;
      if (Date.now() + pollMs > deadline) {
        throw new Error(`Verrou GPU toujours tenu après ${Math.round(timeoutMs / 1000)} s : campagne abandonnée (${error.message})`);
      }
      log(error.message);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
}
