/** C58: calm gate held during a GPU campaign. Pure verdict plus the process table it reads.
 * Never acts on foreign processes: it only waits, records and lets the caller discard a pair.
 * C61: every sample also records the whole-GPU occupancy; it covers the measured page itself,
 * so only the sample taken before a page says anything about other work on the GPU.
 */
import { execFileSync } from 'node:child_process';
import os from 'node:os';

export const CALM_LOAD = 4;
export const WAIT_STEP_MS = 15000;
export const WATCH_STEP_MS = 5000;
export const PAUSE_CAP_MS = 12 * 3600 * 1000;
export const MAX_ATTEMPTS = 3;
export const SUITES = [
  ['suite Playwright', /playwright test/],
  ['Chrome headless', /chrome-headless-shell/],
  ['compilation/validation', /validate:project|cargo\b.*\btest\b|(^|\/)rustc\s/],
];
/** C61: largest gap of median GPU times between two arms still read as the same machine state. */
export const ARM_TOLERANCE = 0.03;
/** Transient guards that discard and redo a pair instead of stopping the campaign. */
export const TRANSIENT = /Horloge non déterministe/;

/** `ps -Ao pid=,ppid=,command=` → [{pid, ppid, command}]. */
export function parseProcesses(text) {
  return text.split('\n').map(line => line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command }));
}
/** The campaign's own tree: its ancestors (npm, chain shell) and the descendants of the campaign
 * itself (Chrome). Never the descendants of an ancestor: a sibling suite stays foreign. */
export function ownTree(processes, self) {
  const parent = new Map(processes.map(p => [p.pid, p.ppid])), mine = new Set([self]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of processes) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true; }
  }
  for (let pid = parent.get(self) ?? 0; pid > 1 && !mine.has(pid); pid = parent.get(pid) ?? 0) mine.add(pid);
  return mine;
}
export function foreignSuites(processes, self) {
  const own = ownTree(processes, self), found = new Set();
  for (const p of processes) if (!own.has(p.pid)) for (const [name, pattern] of SUITES) if (pattern.test(p.command)) found.add(name);
  return [...found];
}
/** Calm when load < 4, no foreign suite and no other Flame lot; reasons say why not. */
export function calmVerdict({ load, suites = [], lots = [] }) {
  const reasons = [];
  if (!(load < CALM_LOAD)) reasons.push(`charge ${load.toFixed(2)}`);
  for (const suite of suites) reasons.push(suite);
  for (const lot of lots) reasons.push(`lot Flame ${lot}`);
  return { calm: reasons.length === 0, reasons };
}
/** A pair is admitted only if none of its pages saw a foreign suite or another Flame lot. */
export function pairDisturbance(watches) {
  const seen = new Set();
  for (const watch of watches) for (const sample of watch.samples) {
    for (const suite of sample.suites) seen.add(suite);
    for (const lot of sample.lots) seen.add(`lot Flame ${lot}`);
  }
  return [...seen];
}

/** `ioreg` IOAccelerator dump → whole-GPU occupancy in percent, null when the field is absent. */
export function parseGpuUtilization(text) {
  const match = text.match(/"Device Utilization %"\s*=\s*(\d+)/);
  return match ? Number(match[1]) : null;
}
/** Never 0 for an unreadable value: null keeps "unknown" apart from "idle". */
export function readGpuUtilization(read = () => execFileSync('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })) {
  try { return parseGpuUtilization(read()); } catch { return null; }
}
export function sample(lots) {
  const processes = parseProcesses(execFileSync('ps', ['-Ao', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  return { at: new Date().toISOString(), load: os.loadavg()[0], gpu: readGpuUtilization(), suites: foreignSuites(processes, process.pid), lots: lots() };
}
/** Waits before a page until calm; returns the pause record (null if already calm). */
export async function waitCalm(lots, { label, budget, delay, step = WAIT_STEP_MS, log = console.log, read = sample, now = Date.now }) {
  const started = now();
  let first = null;
  for (;;) {
    const s = read(lots), verdict = calmVerdict(s);
    if (verdict.calm) return first && { label, at: first.at, ms: now() - started, reasons: [...first.reasons], last: s };
    first ??= { at: s.at, reasons: new Set() };
    verdict.reasons.forEach(r => first.reasons.add(r.replace(/^charge .*/, 'charge ≥ 4')));
    if (budget.used + (now() - started) > PAUSE_CAP_MS) throw Error(`Porte de calme : plafond de pause atteint (${verdict.reasons.join(', ')}).`);
    log(`[C58 calme] ${label} : pause (${verdict.reasons.join(', ')})`);
    await delay(step);
  }
}
const median = values => { const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1; return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2; };
const armMedians = paired => new Map(paired.flatMap(({ preset, pairs }) => ['tsl', 'wasm'].filter(engine => pairs.some(p => Number.isFinite(p[engine])))
  .map(engine => [`${preset}/${engine}`, median(pairs.map(p => p[engine]).filter(Number.isFinite))])));
/** C61: largest relative gap of median GPU times between two arms (`campaign.json#paired`),
 * by recipe and engine. A ratio gap only compares arms that share a machine state. */
export function armsGap(a, b) {
  const left = armMedians(a), right = armMedians(b);
  if (!left.size || left.size !== right.size || [...left.keys()].some(key => !right.has(key))) throw Error('Bras sans les mêmes recettes et moteurs.');
  const worst = [...left].map(([key, value]) => ({ key, a: value, b: right.get(key), gap: Math.abs(value / right.get(key) - 1) }))
    .reduce((top, cell) => cell.gap > top.gap ? cell : top);
  return { ...worst, comparable: worst.gap <= ARM_TOLERANCE };
}
/** Samples every 5 s during a page; stop() returns the samples. */
export function watch(lots, step = WATCH_STEP_MS) {
  const samples = [sample(lots)];
  const timer = setInterval(() => { try { samples.push(sample(lots)); } catch (error) { samples.push({ at: new Date().toISOString(), error: error.message, load: NaN, suites: ['relevé illisible'], lots: [] }); } }, step);
  return { stop() { clearInterval(timer); samples.push(sample(lots)); return { samples, maxLoad: Math.max(...samples.map(s => s.load)) }; } };
}
/** Runs a pair until admitted. A transient guard or a disturbance seen by the watches discards
 * the whole pair (`discard` records it) and redoes it, at most MAX_ATTEMPTS times. */
export async function heldPair(run, discard) {
  for (let attempt = 1; ; attempt++) {
    const pair = { watches: [], passes: [], attempt };
    try { await run(pair); } catch (error) {
      if (!TRANSIENT.test(String(error)) || attempt >= MAX_ATTEMPTS) throw error;
      await discard(attempt, String(error.message ?? error).split('\n')[0], pair.passes);
      continue;
    }
    const disturbed = pairDisturbance(pair.watches);
    if (!disturbed.length) return pair.passes;
    if (attempt >= MAX_ATTEMPTS) throw Error(`Paire perturbée à chaque essai : ${disturbed.join(', ')}.`);
    await discard(attempt, disturbed.join(', '), pair.passes);
  }
}
