#!/usr/bin/env node
/** Rebuild reviewable summaries from recorded C22 evidence, without a browser. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { stats } from './first-pixel-analysis.mjs';
const dir = resolve(process.argv[2] ?? 'artifacts/refonte/C22/production');
const report = JSON.parse(await readFile(join(dir, 'campaign.json'), 'utf8'));
const csv = (rows) => rows.map((r) => r.map((v) => JSON.stringify(v ?? '')).join(',')).join('\n') + '\n';
const rows = [['id', 'valid', 'navigation_ms', 'first_raf_ms', 'from_first_raf_ms', 'previous_ms', 'previous_coverage', 'coverage', 'confirmation_ms', 'mask_pixels', 'reference_ms', 'preview_first_visible_ms', 'simulation_visible_ms', 'bench_preview_hidden_ms', 'image_minus_simulation_marker_ms']];
const phases = [['id', 'phase', 'start_ms', 'end_ms', 'duration_ms']];
const markerNames = ['flame-preview:first-visible', 'flame-preview:simulation-visible', 'flame-core:bench:preview-hidden'];
const groups = new Map();
const comparisons = new Map();
const escape = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const cards = [];
let onsetProof = '';
try {
  const id = '01-bougie-bench-cold';
  const onset = JSON.parse(await readFile(join(dir, id, 'visual-onset.json'), 'utf8'));
  const threshold = report.runs.find((run) => run.id === id)?.analysis.navigationMs;
  onsetProof = `<section><h2>Contrôle visuel complémentaire — Bougie, banc froid</h2><p>Image précédente sans flamme : ${onset.previous.navigationMs.toFixed(1)} ms. Première image montrant la base bleue/blanche : ${onset.navigationMs.toFixed(1)} ms, premier rAF +${onset.fromFirstRafMs.toFixed(1)} ms. Ce contrôle inclut le bleu/blanc dans une zone au-dessus de la cire, Y ≥ 60, ≥1 pixel sur trois captures ; il est distinct du masque chaud à 20 %, atteint à ${threshold?.toFixed(1)} ms. Il démontre que la règle imposée peut retarder l’apparition visible. Les images complètes sont conservées.</p><div class="images"><figure><img src="${id}/onset-previous.png" alt="Image sans flamme"><figcaption>Précédente</figcaption></figure><figure><img src="${id}/onset-selected.png" alt="Flamme bleue et blanche simulée visible"><figcaption>Première apparition constatée</figcaption></figure></div><p><a href="${id}/visual-onset.json">Diagnostic complémentaire brut</a></p></section>`;
} catch (error) { if (error.code !== 'ENOENT') throw error; }
for (const run of report.runs) {
  const a = run.analysis;
  const raw = JSON.parse(await readFile(join(dir, run.id, 'raw.json'), 'utf8'));
  const markers = Object.fromEntries(markerNames.map((name) => [name, raw.entries.find((e) => e.name === name)?.startTime]));
  const simulationMarker = markers['flame-preview:simulation-visible'] ?? markers['flame-core:bench:preview-hidden'];
  rows.push([run.id, a.valid, a.navigationMs, a.firstRafMs, a.fromFirstRafMs, a.previous?.navigationMs,
    a.previous?.coverage, a.selected?.coverage, a.confirmation?.navigationMs, a.maskPixels, a.reference.navigationMs,
    ...Object.values(markers), a.navigationMs === null || simulationMarker === undefined ? null : a.navigationMs - simulationMarker]);
  for (const e of raw.entries.filter((e) => e.entryType === 'measure' && e.name.startsWith('flame-core:'))) {
    const phase = e.name.split(':').at(-1), key = `${run.surface}/${run.mode}/${phase}`;
    phases.push([run.id, phase, e.startTime, e.startTime + e.duration, e.duration]);
    const list = groups.get(key) ?? []; list.push(e.duration); groups.set(key, list);
  }
  for (const name of markerNames) {
    const t = markers[name]; if (t === undefined) continue;
    const key = `${run.surface}/${run.mode}/${name}`;
    const list = comparisons.get(key) ?? []; list.push({ marker: t, delta: a.navigationMs === null ? null : a.navigationMs - t }); comparisons.set(key, list);
  }
  cards.push(`<section><h2>${escape(run.id)}</h2><p>${a.valid ? 'Valide' : escape(a.reasons.join('; '))} · navigation ${a.navigationMs?.toFixed(1)} ms · premier rAF +${a.fromFirstRafMs?.toFixed(1)} ms · masque ${a.maskPixels} px · ROI ${a.roi?.join(', ')}</p><div class="images">${[
    ['previous.png', `Précédente : ${a.previous?.navigationMs.toFixed(1)} ms · ${((a.previous?.coverage ?? 0) * 100).toFixed(2)} %`],
    ['selected.png', `Retenue : ${a.selected?.navigationMs.toFixed(1)} ms · ${((a.selected?.coverage ?? 0) * 100).toFixed(2)} %`],
    ['reference.png', `Référence : ${a.reference.navigationMs.toFixed(1)} ms`], ['mask.png', 'Masque de flamme chaude']
  ].map(([file, caption]) => `<figure><a href="${run.id}/${file}"><img loading="lazy" src="${run.id}/${file}" alt="${escape(caption)}"></a><figcaption>${escape(caption)}</figcaption></figure>`).join('')}</div><p><a href="${run.id}/raw.json">Brut</a> · <a href="${run.id}/analysis.json">Analyse</a></p></section>`);
}
await writeFile(join(dir, 'measurements.csv'), csv(rows));
await writeFile(join(dir, 'phases.csv'), csv(phases));
const f = (s) => s ? `${s.median.toFixed(1)} [${s.min.toFixed(1)}–${s.max.toFixed(1)}]` : '—';
const table = ['| Interface/cache/phase | n | Durée médiane [min–max], ms |', '| --- | ---: | ---: |'];
for (const [key, list] of groups) table.push(`| ${key} | ${list.length} | ${f(stats(list))} |`);
await writeFile(join(dir, 'phases.md'), table.join('\n') + '\n');
const comparison = ['| Interface/cache/marqueur | n | Marqueur depuis navigation, ms | Image − marqueur, ms |', '| --- | ---: | ---: | ---: |'];
for (const [key, list] of comparisons) comparison.push(`| ${key} | ${list.length} | ${f(stats(list.map((v) => v.marker)))} | ${f(stats(list.map((v) => v.delta)))} |`);
await writeFile(join(dir, 'markers.md'), comparison.join('\n') + '\n');
await writeFile(join(dir, 'index.html'), `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>C22 — Premier pixel simulé</title><style>body{font:15px system-ui;background:#111;color:#eee;margin:24px}a{color:#ffbd86}.images{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}figure{margin:0}img{width:100%;background:#000}section{border-top:1px solid #555;padding:20px 0}figcaption{padding:8px}h2{font-size:18px}@media(max-width:700px){.images{grid-template-columns:1fr}}</style><h1>C22 — Détection d’image du premier affichage simulé</h1><p>Chrome visible, 1280×900, DPR 1. Les aperçus et l’interface sont masqués par CSS. Les images proviennent du screencast CDP ; aucun rendu additionnel. « Retenue » signifie ≥20 % du masque de référence sur trois images successives. Cela peut être postérieur à une petite flamme déjà visible. Tous les effets sont visuels.</p><p><a href="summary.md">Mesures</a> · <a href="measurements.csv">CSV brut</a> · <a href="markers.md">Marqueurs</a> · <a href="phases.md">Phases</a></p>${onsetProof}${cards.join('\n')}</html>`);
console.log(`[C22] Rapport régénéré : ${report.runs.length} mesures.`);
