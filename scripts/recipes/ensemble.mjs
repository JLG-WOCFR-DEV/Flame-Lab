#!/usr/bin/env node
/** C47 ensemble parity and robustness (Bois, then C48 per recipe). Rule fixed in Git before any wasm capture. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DERIVED_KEYS, PNG, median } from './analysis.mjs';
import { PARITY_FRAME_KEYS, parityReference } from './parity.mjs';
import { TIMES } from './config.mjs';
import { ENSEMBLE_IDS, ENSEMBLE_SETS, candidateOverrides, ensembleMembers } from './members.mjs';

/**
 * nullFailureRate: P(two size-8 samples of one continuous law fail mutual
 * median-in-range containment), simulated on CPU (≈0.0741–0.0759), rounded up.
 * A recipe passes with at most allowedFailures(K) failing informative checks.
 */
export const ENSEMBLE_RULE = Object.freeze({ method: 'C47-ensemble-parity-v1', members: 8,
  nullFailureRate: 0.076, alpha: 0.05, presence: 'majority', flameLoss: 'median' });
// ceilingFrames also counts smoke (10/12 in every nominal member since C46):
// published, but only flame contact (ceilingHotFrames) decides (amended before candidate results).
export const ROBUSTNESS = Object.freeze({ maxHotAreaDrift: 0.25, ceilingHotFrames: 0,
  lookTimes: Object.freeze([8, 12]), lookAreaRelative: 0.1, lookTopPixels: 8 });

function binomialTail(k, p, f) {
  let cumulative = 0;
  for (let i = 0; i <= f; i++) {
    let log = i * Math.log(p) + (k - i) * Math.log1p(-p);
    for (let j = 1; j <= i; j++) log += Math.log(k - j + 1) - Math.log(j);
    cumulative += Math.exp(log);
  }
  return 1 - cumulative;
}
/** Smallest F with P(Binomial(K, p₀) > F) ≤ α. */
export function allowedFailures(k, rule = ENSEMBLE_RULE) {
  assert.ok(Number.isInteger(k) && k >= 0);
  let f = 0;
  while (f < k && binomialTail(k, rule.nullFailureRate, f) > rule.alpha) f++;
  return f;
}

const present = (values) => values.filter((v) => v !== null && v !== undefined);
const majority = (values) => { const ones = values.filter(Boolean).length; return ones * 2 === values.length ? 0.5 : Number(ones * 2 > values.length); };

/** One indicator, reference ensemble `a` against ensemble `b`. */
export function compareIndicator(key, a, b) {
  assert.equal(a.length, ENSEMBLE_RULE.members); assert.equal(b.length, ENSEMBLE_RULE.members);
  for (const v of [...a, ...b]) assert.ok(v === null || Number.isFinite(v), `Valeur non finie : ${key}`);
  const all = [...a, ...b];
  const informative = !all.every((v) => v === all[0]);
  const base = { key, informative, medianA: null, medianB: null };
  const presenceA = majority(a.map((v) => v !== null)), presenceB = majority(b.map((v) => v !== null));
  if (presenceA !== presenceB) return { ...base, pass: false, reason: 'présence' };
  if (presenceA !== 1) return { ...base, pass: true, reason: 'absent' };
  const pa = present(a), pb = present(b);
  if (key === 'bluePresent') {
    const pass = majority(pa) === majority(pb);
    return { ...base, medianA: majority(pa), medianB: majority(pb), pass, reason: pass ? 'majorité' : 'majorité différente' };
  }
  const ma = median(pa), mb = median(pb);
  const { allowance } = parityReference({ centre: ma }, key);
  const within = Math.abs(mb - ma) <= allowance + 1e-9;
  const inRange = (m, values) => m >= Math.min(...values) && m <= Math.max(...values);
  const contained = inRange(mb, pa) && inRange(ma, pb);
  return { ...base, medianA: ma, medianB: mb, allowance, rangeA: [Math.min(...pa), Math.max(...pa)],
    rangeB: [Math.min(...pb), Math.max(...pb)], pass: within || contained, reason: within ? 'tolérance C44' : contained ? 'contenance' : 'hors règle' };
}

/** Ensemble parity for one recipe; runs are the members of each side. */
export function compareRecipe(id, runsA, runsB) {
  const checks = [];
  for (let i = 0; i < TIMES.length; i++) for (const key of PARITY_FRAME_KEYS) {
    checks.push({ time: TIMES[i], ...compareIndicator(key, runsA.map((r) => r.frames[i].metrics[key]), runsB.map((r) => r.frames[i].metrics[key])) });
  }
  for (const key of DERIVED_KEYS) checks.push({ time: null, ...compareIndicator(key, runsA.map((r) => r.derived[key]), runsB.map((r) => r.derived[key])) });
  const flameLoss = TIMES.filter((_, i) => median(runsA.map((r) => r.frames[i].metrics.hotArea)) > 0
    && !(median(runsB.map((r) => r.frames[i].metrics.hotArea)) > 0));
  const informative = checks.filter((c) => c.informative).length;
  const failures = checks.filter((c) => !c.pass);
  const allowed = allowedFailures(informative);
  return { id, informative, allowed, failures, flameLoss, checks, pass: failures.length <= allowed && flameLoss.length === 0 };
}

const membersOf = (report, id) => report.runs.filter((r) => r.id === id).sort((x, y) => x.round - y.round);

/** Robustness of one Bois ensemble, and its look against the nominal ensemble. */
export function robustness(runs, nominal) {
  const r = ROBUSTNESS;
  const drifts = runs.map((run) => run.derived.hotAreaDrift);
  const late = runs.map((run) => run.derived.meanHotAreaLate);
  const ceiling = Math.max(...runs.map((run) => run.derived.ceilingFrames));
  const ceilingHot = Math.max(...runs.map((run) => run.derived.ceilingHotFrames));
  const look = r.lookTimes.map((time) => {
    const i = TIMES.indexOf(time);
    const at = (set, key) => median(set.map((run) => run.frames[i].metrics[key]));
    const area = at(runs, 'hotArea'), areaRef = at(nominal, 'hotArea'), top = at(runs, 'flameTop'), topRef = at(nominal, 'flameTop');
    return { time, area, areaRef, areaRelative: (area - areaRef) / areaRef, top, topRef,
      pass: Math.abs(area - areaRef) <= r.lookAreaRelative * areaRef + 1e-9 && Math.abs(top - topRef) <= r.lookTopPixels };
  });
  const maxDrift = Math.max(...drifts);
  const robust = maxDrift <= r.maxHotAreaDrift && ceilingHot <= r.ceilingHotFrames;
  return { maxDrift, medianDrift: median(drifts), lateMedian: median(late), lateSpread: (Math.max(...late) - Math.min(...late)) / median(late),
    ceiling, ceilingHot, look, robust, lookPreserved: look.every((l) => l.pass) };
}

/** 4×2 contact sheet of the eight members at `time` (each scaled to 320×225). */
async function contactSheet(directory, report, id, time, file) {
  const sheet = new PNG({ width: 1280, height: 450 });
  const runs = membersOf(report, id);
  for (const [n, run] of runs.entries()) {
    const frame = run.frames.find((f) => f.time === time);
    const image = PNG.sync.read(await readFile(join(directory, frame.file)));
    const ox = (n % 4) * 320, oy = Math.floor(n / 4) * 225;
    for (let y = 0; y < 225; y++) for (let x = 0; x < 320; x++) {
      const i = 4 * (4 * x + image.width * 4 * y);
      sheet.data.set(image.data.subarray(i, i + 4), 4 * (ox + x + 1280 * (oy + y)));
    }
  }
  await writeFile(file, PNG.sync.write(sheet));
}

const fmt = (v) => v === null || v === undefined ? 'absent' : Number.isInteger(v) ? String(v) : Number(v).toFixed(3);
function parityMarkdown(title, results) {
  const lines = [`# ${title}`, '', `Règle ${ENSEMBLE_RULE.method} : 8 membres, p₀ = ${ENSEMBLE_RULE.nullFailureRate}, α = ${ENSEMBLE_RULE.alpha}. Effets visuels.`, '',
    '| Recette | Verdict | Échecs | Tolérés | Indicateurs informatifs | Perte de flamme |', '| --- | --- | ---: | ---: | ---: | --- |'];
  for (const r of results) lines.push(`| ${r.id} | ${r.pass ? 'PASS' : 'ÉCHEC'} | ${r.failures.length} | ${r.allowed} | ${r.informative} | ${r.flameLoss.length ? r.flameLoss.join(', ') : 'aucune'} |`);
  for (const r of results.filter((x) => x.failures.length)) {
    lines.push('', `## ${r.id}`, '', '| Instant | Indicateur | Médiane A [min–max] | Médiane B [min–max] | Tolérance C44 | Motif |', '| --- | --- | --- | --- | ---: | --- |');
    for (const c of r.failures) lines.push(`| ${c.time === null ? 'dérivé' : `${c.time} s`} | ${c.key} | ${fmt(c.medianA)} [${(c.rangeA ?? []).map(fmt).join('–')}] | ${fmt(c.medianB)} [${(c.rangeB ?? []).map(fmt).join('–')}] | ${fmt(c.allowance)} | ${c.reason} |`);
  }
  return lines.join('\n') + '\n';
}

export function options(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    set: { type: 'string' }, engine: { type: 'string' }, candidate: { type: 'string' }, recipes: { type: 'string' },
    port: { type: 'string', default: '5277' }, out: { type: 'string' }, reference: { type: 'string' }, compare: { type: 'string', multiple: true },
    nominal: { type: 'string' }, title: { type: 'string' }, recipe: { type: 'string', default: 'bois' },
  } });
  const mode = positionals[0];
  assert.ok(['capture', 'compare', 'robustness'].includes(mode) && positionals.length === 1, 'Mode attendu : capture, compare ou robustness.');
  assert.ok(values.out, '--out <nouveau-dossier> requis.');
  if (mode === 'capture') {
    assert.ok(ENSEMBLE_SETS[values.set], '--set S1 ou S2 requis.');
    assert.ok(values.engine === undefined || ['tsl', 'wasm'].includes(values.engine), '--engine tsl ou wasm.');
    const port = Number(values.port);
    assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535, 'Port dédié ≥ 5200 requis.');
    const ids = values.recipes?.split(',') ?? [...ENSEMBLE_IDS];
    assert.ok(ids.length > 0 && new Set(ids).size === ids.length && ids.every((id) => ENSEMBLE_IDS.includes(id)), 'Recettes d’ensemble : bois, torche, brasier.');
    if (values.candidate !== undefined) for (const id of ids) candidateOverrides(id, values.candidate);
    return { mode, set: values.set, engine: values.engine, candidate: values.candidate ?? null, ids, port, out: values.out };
  }
  if (mode === 'compare') assert.ok(values.reference && values.compare?.length === 1, '--reference <capture> --compare <capture>.');
  if (mode === 'robustness') {
    assert.ok(values.nominal && values.compare?.length >= 1, '--nominal <capture> --compare <capture>...');
    assert.ok(ENSEMBLE_IDS.includes(values.recipe), 'Recette d’ensemble : bois, torche, brasier.');
  }
  return { mode, ...values };
}

async function main() {
  const opts = options(process.argv.slice(2));
  const root = resolve(import.meta.dirname, '../..');
  const out = resolve(root, opts.out);
  // Imported lazily: compare/robustness need no browser stack.
  const { readCapture } = await import('./baseline.mjs');
  if (opts.mode === 'capture') {
    const { captureCampaign } = await import('./capture.mjs');
    await captureCampaign({ out, ids: opts.ids, port: opts.port, engine: opts.engine,
      members: ensembleMembers(opts.ids, opts.set, opts.candidate), ensemble: { rule: ENSEMBLE_RULE.method, set: opts.set, candidate: opts.candidate } });
    const report = await readCapture(out);
    console.log(`[recipes:ensemble] ${report.runs.length} passages ${opts.set}${opts.candidate ? ` / ${opts.candidate}` : ''} : ${out}`);
    return;
  }
  await mkdir(out, { recursive: false });
  if (opts.mode === 'compare') {
    const a = await readCapture(resolve(root, opts.reference)), b = await readCapture(resolve(root, opts.compare[0]));
    assert.ok(a.ensemble && b.ensemble, 'Deux captures d’ensemble requises.');
    assert.equal(a.ensemble.candidate, b.ensemble.candidate, 'Même recette candidate requise des deux côtés.');
    const ids = a.ids.filter((id) => b.ids.includes(id));
    assert.ok(ids.length > 0);
    const results = ids.map((id) => compareRecipe(id, membersOf(a, id), membersOf(b, id)));
    const summary = { rule: ENSEMBLE_RULE, reference: { directory: opts.reference, engine: a.engineQuery ?? 'tsl', set: a.ensemble.set, commit: a.commit },
      compared: { directory: opts.compare[0], engine: b.engineQuery ?? 'tsl', set: b.ensemble.set, commit: b.commit }, results, passed: results.every((r) => r.pass) };
    await writeFile(join(out, 'comparison.json'), JSON.stringify(summary, null, 2) + '\n');
    await writeFile(join(out, 'report.md'), parityMarkdown(opts.title ?? `C47 — ${summary.compared.engine} ${b.ensemble.set} contre ${summary.reference.engine} ${a.ensemble.set}`, results));
    for (const r of results) console.log(`[recipes:ensemble] ${r.id} : ${r.pass ? 'PASS' : 'ÉCHEC'} (${r.failures.length} échecs, ${r.allowed} tolérés sur ${r.informative})`);
    process.exitCode = summary.passed ? 0 : 1;
    return;
  }
  const nominal = await readCapture(resolve(root, opts.nominal));
  assert.equal(nominal.ensemble?.candidate ?? null, null, 'Le nominal est l’ensemble sans candidat.');
  const id = opts.recipe;
  assert.ok(nominal.ids.includes(id), `Le nominal ne contient pas ${id}.`);
  const rows = [];
  for (const directory of [opts.nominal, ...opts.compare]) {
    const report = directory === opts.nominal ? nominal : await readCapture(resolve(root, directory));
    assert.ok(report.ensemble && report.ids.includes(id));
    const label = report.ensemble.candidate ?? 'nominal';
    const result = robustness(membersOf(report, id), membersOf(nominal, id));
    rows.push({ recipe: id, label, engine: report.engineQuery ?? 'tsl', directory, ...result });
    for (const time of [12, 60]) await contactSheet(resolve(root, directory), report, id, time, join(out, `${label}-${report.engineQuery ?? 'tsl'}-${time}s.png`));
  }
  await writeFile(join(out, 'robustness.json'), JSON.stringify({ criteria: ROBUSTNESS, rows }, null, 2) + '\n');
  const lines = [id === 'bois' ? '# C47 — Robustesse du Bois' : `# Robustesse — ${id}`, '', 'Ensembles S1 de 8 trajectoires. Effets visuels.', '',
    '| Réglage | Moteur | Dérive max | Dérive médiane | Aire tardive médiane | Étendue relative | Plafond | Robuste | Aire 8 s / 12 s vs nominal | Sommet 8 s / 12 s | Look préservé |',
    '| --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | --- |'];
  for (const r of rows) lines.push(`| ${r.label} | ${r.engine} | ${fmt(r.maxDrift)} | ${fmt(r.medianDrift)} | ${fmt(r.lateMedian)} | ${fmt(r.lateSpread)} | ${r.ceiling}/${r.ceilingHot} | ${r.robust ? 'oui' : 'non'} | ${r.look.map((l) => `${(100 * l.areaRelative).toFixed(1)} %`).join(' / ')} | ${r.look.map((l) => `${fmt(l.top)} (${fmt(l.topRef)})`).join(' / ')} | ${r.lookPreserved ? 'oui' : 'non'} |`);
  await writeFile(join(out, 'report.md'), lines.join('\n') + '\n');
  console.log(lines.slice(4).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.stack ?? error); process.exitCode = 1; });
}
