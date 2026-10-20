#!/usr/bin/env node
/** Offline C28 tables and local evidence gallery. No browser/GPU activity. */
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { json, verdict } from './browser-qualification-analysis.mjs';
const directory = resolve(process.argv[2]);
const report = JSON.parse(await readFile(join(directory, 'campaign.json'), 'utf8'));
const coldDirectory = process.argv[3] && resolve(process.argv[3]);
const cold = coldDirectory && JSON.parse(await readFile(join(coldDirectory, 'campaign.json'), 'utf8'));
const escape = (s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const number = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) : '—';
const rows = [], markdown = [], cards = [], qualifications = [];
for (const browser of report.browsers) {
  const firstFor = (r) => cold?.browsers.find((b) => b.id === browser.id)?.runs.find((c) => c.preset === r.preset)?.firstPixel;
  const qualified = { ...browser, runs: browser.runs.map((r) => ({ ...r, firstPixel: firstFor(r) ?? r.firstPixel })) };
  qualifications.push({ id: browser.id, verdict: verdict(qualified), version: browser.version ?? browser.installedVersion });
  markdown.push(`### ${browser.id} ${browser.version ?? browser.installedVersion ?? ''}`, '', `Verdict : **${verdict(qualified)}**.`, '');
  if (browser.launchError) { markdown.push('```text', browser.launchError, '```', ''); continue; }
  markdown.push('| Recette | WebGPU / adaptateur | Prêt (ms) | Seuil C22 après 1er rAF (ms) | Médiane fps | p95 ms | Fluidité |',
    '| --- | --- | ---: | ---: | ---: | ---: | --- |');
  for (const r of browser.runs) {
    const s = r.performance?.statistics;
    const ready = r.studio?.observer?.phases.find((p) => p.phase === 'ready')?.atMs;
    const isCold = Boolean(firstFor(r)), first = firstFor(r) ?? r.firstPixel;
    markdown.push(`| ${r.preset} | ${r.gpu?.present} / ${r.gpu?.adapter} | ${number(ready)} | ${number(first?.fromFirstRafMs)}${first && !first.valid ? ' (invalide)' : ''} | ${number(s?.medianFps, 2)} | ${number(s?.p95IntervalMs, 2)} | ${r.performance ? r.performance.meetsCriterion ? 'PASS' : 'FAIL' : 'non mesurable'} |`);
    const path = `${browser.id}/${r.preset}`;
    rows.push({ browser: browser.id, version: browser.version, preset: r.preset, gpu: r.gpu?.present, adapter: r.gpu?.adapter,
      phase: r.studio?.phase, readyMs: ready, firstPixelFromRafMs: first?.fromFirstRafMs, firstPixelValid: first?.valid,
      firstPixelCache: isCold ? 'fresh-process-and-profile' : 'warm-process',
      medianFps: s?.medianFps, p95Ms: s?.p95IntervalMs, performanceValid: r.performance?.valid,
      meetsFluidity: r.performance?.meetsCriterion, message: r.studio?.message, evidence: `${path}/result.json` });
    const pixelPath = isCold ? `${relative(directory, coldDirectory)}/${path}/first-pixel` : `${path}/first-pixel`;
    cards.push(`<article><h2>${escape(browser.id)} · ${escape(r.preset)}</h2><a href="${path}/studio-8s.png"><img src="${path}/studio-8s.png" alt="Studio à 8 secondes"></a><p>${escape(r.studio?.phase)} · ${number(s?.medianFps, 2)} fps · p95 ${number(s?.p95IntervalMs, 2)} ms</p><p>${escape(r.studio?.message)}</p><a href="${path}/result.json">Mesures brutes</a>${first ? ` · <a href="${pixelPath}/analysis.json">Analyse C22 ${isCold ? 'froid' : 'chaud'}</a> · <a href="${pixelPath}/previous.png">Précédente</a> · <a href="${pixelPath}/selected.png">Retenue</a>` : ''}</article>`);
  }
  markdown.push('');
}
await writeFile(join(directory, 'summary.md'), markdown.join('\n') + '\n');
await writeFile(join(directory, 'measurements.json'), json(rows));
await writeFile(join(directory, 'qualification.json'), json({ qualifications, production: report.startedAt, cold: cold?.startedAt }));
const fields = Object.keys(rows[0] ?? {}), csv = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
await writeFile(join(directory, 'measurements.csv'), [fields.map(csv).join(','), ...rows.map((r) => fields.map((f) => csv(r[f])).join(','))].join('\n') + '\n');
await writeFile(join(directory, 'index.html'), `<!doctype html><html lang="fr"><meta charset="utf-8"><title>C28 · Qualification macOS</title><style>body{background:#141414;color:#eee;font:16px system-ui;margin:32px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(450px,1fr));gap:24px}img{width:100%}a{color:#ffc17b}article{border:1px solid #555;padding:16px}</style><h1>C28 · Captures réelles du studio à 8 s</h1><p>Machine partagée. <a href="campaign.json">Conditions et provenance</a> · <a href="summary.md">Tableaux</a> · <a href="measurements.csv">CSV</a></p><main>${cards.join('')}</main></html>`);
console.log(`[C28] ${rows.length} lignes, tableaux/CSV/planche : ${directory}`);
