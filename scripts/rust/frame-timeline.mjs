#!/usr/bin/env node
/** C56: per-frame timeline of a C17/C44 GPU trace (startNs/endNs ranges). Pure; times in ms.
 * Origin of every *Start/*End is the end of the frame's simulation. Usage (offline):
 * node scripts/rust/frame-timeline.mjs artifacts/refonte/C51/gpu-paired-2 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const PASSES = ['scene', 'light', 'raymarch', 'temporal', 'bloom', 'composition'];
export const METRICS = ['total', 'simulation', 'during', 'tail', 'sceneStart', 'sceneEnd', 'lightEnd', 'raymarchStart', 'raymarchEnd', 'bloomEnd', 'compositionEnd'];
const union = intervals => {
  let total = 0, start = 0, end = -Infinity;
  for (const [a, b] of intervals.toSorted((x, y) => x[0] - y[0])) {
    if (a > end) { if (end > -Infinity) total += end - start; start = a; end = b; } else end = Math.max(end, b);
  }
  return end > -Infinity ? total + end - start : 0;
};
export function frameTimeline(ranges) {
  // Nanosecond ticks exceed 2^53 only after ~104 days of uptime; subtract the frame origin as BigInt first.
  const t0 = ranges.reduce((m, r) => (BigInt(r.startNs) < m ? BigInt(r.startNs) : m), BigInt(ranges[0].startNs));
  const rs = ranges.map(r => ({ section: r.section, a: Number(BigInt(r.startNs) - t0) / 1e6, b: Number(BigInt(r.endNs) - t0) / 1e6 }));
  const sim = rs.filter(r => r.section === 'simulation'), other = rs.filter(r => r.section !== 'simulation');
  if (!sim.length || !other.length) throw Error('Image sans simulation ou sans rendu.');
  const s0 = Math.min(...sim.map(r => r.a)), s1 = Math.max(...sim.map(r => r.b)), end = Math.max(...rs.map(r => r.b));
  const edge = (section, pick, f) => { const v = rs.filter(r => r.section === section).map(pick); return v.length ? f(...v) - s1 : null; };
  return {
    total: union(rs.map(r => [r.a, r.b])), simulation: s1 - s0,
    // Render/scene work inside the simulation window, i.e. hidden by the overlap.
    during: union(other.filter(r => r.a < s1 && r.b > s0).map(r => [Math.max(r.a, s0), Math.min(r.b, s1)])),
    tail: end - s1,
    sceneStart: edge('scene', r => r.a, Math.min), sceneEnd: edge('scene', r => r.b, Math.max),
    lightEnd: edge('light', r => r.b, Math.max), raymarchStart: edge('raymarch', r => r.a, Math.min),
    raymarchEnd: edge('raymarch', r => r.b, Math.max), bloomEnd: edge('bloom', r => r.b, Math.max),
    compositionEnd: edge('composition', r => r.b, Math.max),
  };
}
/** C57: a frame without simulation (paused, held field). Origin: the frame's first pass start. */
export const RENDER_METRICS = ['total', 'sceneEnd', 'lightEnd', 'raymarchStart', 'raymarchEnd', 'bloomEnd', 'compositionEnd'];
export function renderTimeline(ranges) {
  if (!ranges.length || ranges.some(r => r.section === 'simulation')) throw Error('Image tenue attendue : rendu sans simulation.');
  const t0 = ranges.reduce((m, r) => (BigInt(r.startNs) < m ? BigInt(r.startNs) : m), BigInt(ranges[0].startNs));
  const rs = ranges.map(r => ({ section: r.section, a: Number(BigInt(r.startNs) - t0) / 1e6, b: Number(BigInt(r.endNs) - t0) / 1e6 }));
  const edge = (section, pick, f) => { const v = rs.filter(r => r.section === section).map(pick); return v.length ? f(...v) : null; };
  return { total: union(rs.map(r => [r.a, r.b])), sceneEnd: edge('scene', r => r.b, Math.max), lightEnd: edge('light', r => r.b, Math.max),
    raymarchStart: edge('raymarch', r => r.a, Math.min), raymarchEnd: edge('raymarch', r => r.b, Math.max),
    bloomEnd: edge('bloom', r => r.b, Math.max), compositionEnd: edge('composition', r => r.b, Math.max) };
}
export const median = values => { const s = values.filter(Number.isFinite).toSorted((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };
/** Median of each metric over a page's frames. */
export function pageTimeline(gpu) {
  const frames = gpu.map(g => frameTimeline(g.ranges));
  return Object.fromEntries(METRICS.map(k => [k, median(frames.map(f => f[k]))]));
}
export function pageRenderTimeline(gpu) {
  const frames = gpu.map(g => renderTimeline(g.ranges));
  return Object.fromEntries(RENDER_METRICS.map(k => [k, median(frames.map(f => f[k]))]));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (!dir) throw Error('Usage : frame-timeline.mjs <dossier de traces C17/C44>');
  const pages = {};
  for (const name of (await readdir(dir)).filter(n => /^\d\d-[a-z]+-(tsl|wasm)\.json$/.test(n)).sort()) {
    const [pair, preset, engine] = name.slice(0, -5).split('-');
    const { raw } = JSON.parse(await readFile(join(dir, name), 'utf8'));
    (pages[preset] ??= {})[pair] = { ...(pages[preset]?.[pair] ?? {}), [engine]: pageTimeline(raw.gpu) };
  }
  for (const [preset, pairs] of Object.entries(pages)) {
    const rows = Object.values(pairs).filter(p => p.tsl && p.wasm);
    console.log(`\n${preset} (${rows.length} paires ; médiane des médianes de page, ms ; origine : fin de simulation)`);
    console.log('métrique'.padEnd(16) + 'TSL'.padStart(9) + 'wasm'.padStart(9) + 'w−T'.padStart(9));
    for (const k of METRICS) {
      const t = median(rows.map(r => r.tsl[k])), w = median(rows.map(r => r.wasm[k])), d = median(rows.map(r => r.wasm[k] - r.tsl[k]));
      if (t !== null && w !== null) console.log(k.padEnd(16) + t.toFixed(3).padStart(9) + w.toFixed(3).padStart(9) + ((d >= 0 ? '+' : '') + d.toFixed(3)).padStart(9));
    }
  }
}
