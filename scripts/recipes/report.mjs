import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from './analysis.mjs';
import { PARITY } from './parity.mjs';
import { RECIPES } from './config.mjs';
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const format = (value) => value === null ? 'absent' : Number.isInteger(value) ? String(value) : value.toFixed(4);
function scaledInto(source, target, offset) {
  for (let y = 0; y < 450; y++) for (let x = 0; x < 640; x++) {
    const i = 4 * (2 * x + source.width * (2 * y));
    target.data.set(source.data.subarray(i, i + 4), 4 * (offset + x + target.width * y));
  }
}
export async function writeReport(directory, comparisons, report) {
  await mkdir(join(directory, 'comparisons'), { recursive: true });
  const title = report.parity ? 'C44 — Parité inter-moteurs' : 'C37 — Comparaison des recettes';
  const sections = [], lines = [`# ${title}`, '', `Moteur vérifié : ${report.runs.map(r => r.engine).filter((v, i, a) => a.indexOf(v) === i).join(', ')} ; tier M ; 1280×900 ; effets visuels.`, ''];
  const failures = [];
  for (const { run, baseline, differences } of comparisons) {
    const label = `${run.id} / passage ${run.round}`;
    lines.push(`## ${label} — ${differences.length ? 'ÉCHEC' : 'PASS'}`, '');
    const rows = differences.map((d) => `| ${d.time === null ? 'dérivé' : `${d.time} s`} | ${d.key} | ${format(d.actual)} | ${format(d.expected)} ± ${format(d.tolerance)} |`);
    if (rows.length) lines.push('| Instant | Indicateur | Mesuré | Référence ± tolérance |', '| --- | --- | ---: | ---: |', ...rows, '');
    else lines.push('Tous les indicateurs sont dans les tolérances.', '');
    failures.push(...differences.map((d) => ({ id: run.id, round: run.round, ...d })));
    const images = [];
    // Derived failures are illustrated by the complete timeline, so both
    // the startup and early/late comparison windows remain reviewable.
    const times = report.parity || differences.some((d) => d.time === null) ? run.frames.map((f) => f.time) : [...new Set(differences.map((d) => d.time))];
    for (const time of times) {
      const index = run.frames.findIndex((f) => f.time === time);
      const before = Buffer.from(baseline.frames[index].image.data, 'base64');
      const after = await readFile(join(directory, run.frames[index].file));
      const montage = new PNG({ width: 1280, height: 450 });
      scaledInto(PNG.sync.read(before), montage, 0); scaledInto(PNG.sync.read(after), montage, 640);
      const name = `comparisons/${run.round}-${run.id}-${String(time).replace('.', '_')}s.png`;
      await writeFile(join(directory, name), PNG.sync.write(montage));
      images.push(`<figure><figcaption>${time} s simulées — référence à gauche, mesure à droite</figcaption><a href="${name}"><img src="${name}" alt="${esc(run.id)}, ${time} secondes : référence et mesure" loading="lazy"></a><details><summary>Originaux 1280×900</summary><img src="data:image/png;base64,${baseline.frames[index].image.data}" alt="Référence originale"><img src="${run.frames[index].file}" alt="Mesure originale"></details></figure>`);
    }
    sections.push(`<section><h2>${esc(label)} — ${differences.length ? 'ÉCHEC' : 'PASS'}</h2>${differences.length ? `<table><thead><tr><th>Instant</th><th>Indicateur</th><th>Mesuré</th><th>Référence ± tolérance</th></tr></thead><tbody>${differences.map((d) => `<tr><td>${d.time ?? 'dérivé'}</td><td>${d.key}</td><td>${format(d.actual)}</td><td>${format(d.expected)} ± ${format(d.tolerance)}</td></tr>`).join('')}</tbody></table>` : '<p>Tous les indicateurs sont dans les tolérances.</p>'}${images.join('\n')}</section>`);
  }
  const summary = { schemaVersion: 1, mode: report.parity ? 'parity' : 'regression', tolerances: report.parity ? PARITY : 'C37 reference dispersion', passed: failures.length === 0, engineQuery: report.engineQuery,
    regression: report.regression, runs: comparisons.map(({ run, differences }) => ({ id: run.id, round: run.round, engine: run.engine,
      frames: run.frames, derived: run.derived, failures: differences })), failures };
  if (report.regression) {
    summary.regressionDetection = regressionDetection(failures);
    sections.unshift(`<section><h2>Contrôle négatif C25</h2><p>Croissance tardive par rapport à la référence : ${summary.regressionDetection.lateGrowth ? 'DÉTECTÉE' : 'NON DÉMONTRÉE'}. Contact plus étendu avec le plafond : ${summary.regressionDetection.ceiling ? 'DÉTECTÉ' : 'NON DÉMONTRÉ'}.</p><p>La croissance compare l’aire et le sommet moyens à 40–60 s avec la référence. La dérive interne 12–20 → 40–60 s reste mesurée séparément.</p></section>`);
    lines.push('## Contrôle négatif C25', '',
      `Croissance tardive par rapport à la référence : ${summary.regressionDetection.lateGrowth ? 'DÉTECTÉE' : 'NON DÉMONTRÉE'}.`,
      `Contact plus étendu avec le plafond : ${summary.regressionDetection.ceiling ? 'DÉTECTÉ' : 'NON DÉMONTRÉ'}.`, '',
      'La croissance tardive ci-dessus signifie une aire établie plus grande et un sommet plus haut à 40–60 s que la référence ; la dérive interne 12–20 → 40–60 reste chiffrée séparément.', '');
  }
  await writeFile(join(directory, 'comparison.json'), JSON.stringify(summary, null, 2) + '\n');
  await writeFile(join(directory, 'report.md'), lines.join('\n'));
  await writeFile(join(directory, 'report.html'), `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} — ${summary.passed ? 'PASS' : 'ÉCHEC'}</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:32px auto;padding:0 24px;max-width:1280px;color:#222;background:#fafafa}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;border-bottom:1px solid #ccc;padding:8px}section{margin:48px 0}figure{margin:32px 0}img{width:100%;height:auto}figcaption{margin:8px 0}summary{cursor:pointer}a{color:#145484}</style><h1>${title} — ${summary.passed ? 'PASS' : 'ÉCHEC'}</h1><p>Moteur demandé : ${esc(report.engineQuery ?? 'défaut TSL')} ; ${esc(report.browser)}, ${esc(report.host.cpu)}. Instants simulés, qualité figée, effets visuels. Les planches sont réduites par deux ; les originaux restent disponibles.</p><p><a href="report.md">Rapport texte</a> · <a href="comparison.json">Indicateurs et écarts</a> · <a href="capture.json">Conditions et empreintes</a></p>${sections.join('\n')}</html>`);
  return summary;
}

export function regressionDetection(failures) {
  const lateArea = failures.some((f) => f.id === 'bois' && f.key === 'meanHotAreaLate' && f.actual > f.expected);
  const lateTop = failures.some((f) => f.id === 'bois' && f.key === 'meanFlameTopLate' && f.actual < f.expected);
  const ceiling = failures.some((f) => f.id === 'bois' && f.key.startsWith('ceiling') && f.actual > f.expected
    && (f.time === null || f.time >= 20));
  return { lateGrowth: lateArea && lateTop, ceiling, detected: lateArea && lateTop && ceiling };
}

export async function writeCalibration(directory, report) {
  const outline = (image, box, color) => {
    const [x0, y0, x1, y1] = box.map(Math.round);
    const set = (x, y) => { if (x >= 0 && y >= 0 && x < image.width && y < image.height) image.data.set([...color, 255], 4 * (x + y * image.width)); };
    for (let x = x0; x < x1; x++) { set(x, y0); set(x, y1 - 1); }
    for (let y = y0; y < y1; y++) { set(x0, y); set(x1 - 1, y); }
  };
  const sections = [];
  for (const id of report.ids) {
    const run = report.runs.find((r) => r.id === id && r.round === Math.min(2, report.rounds));
    const zones = RECIPES[id], frame = run.frames.find((f) => f.time === 40);
    const image = PNG.sync.read(await readFile(join(directory, frame.file)));
    outline(image, zones.roi, [255, 160, 40]); outline(image, zones.smokeRoi, [80, 230, 130]);
    if (zones.blueRoi) outline(image, zones.blueRoi, [0, 180, 255]);
    outline(image, [zones.roi[0], zones.ceiling[0], zones.roi[2], zones.ceiling[1]], [255, 60, 80]);
    const file = `${id}-zones.png`;
    await writeFile(join(directory, file), PNG.sync.write(image));
    sections.push(`<section><h2>${esc(id)}</h2><p>Orange : aire chaude et sommet, hors accessoires chauds de l’image à 0 s (masque dilaté de 2 px) ; vert : fumée ; cyan : base bleue ; rouge : projection du plafond.</p><img src="${file}" alt="Zones calibrées ${esc(id)}"><pre>${esc(JSON.stringify(zones, null, 2))}</pre><div class="timeline">${[run.background, ...run.frames].map((f) => `<figure><a href="${f.file}"><img src="${f.file}" alt="${id} à ${f.time} secondes"></a><figcaption>${f.time} s simulées</figcaption></figure>`).join('')}</div><pre>${esc(JSON.stringify(run.derived, null, 2))}</pre></section>`);
  }
  await writeFile(join(directory, 'calibration.html'), `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>C37 — Calibration</title><style>body{font:16px/1.5 system-ui;max-width:1280px;margin:32px auto;padding:0 24px}img{width:100%;height:auto}.timeline{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}figure{margin:0}pre{overflow:auto}section{border-top:1px solid #999;margin:40px 0;padding:20px 0}@media(max-width:800px){.timeline{grid-template-columns:repeat(2,1fr)}}</style><h1>C37 — Zones et chronologie</h1><p>Captures réelles, effets visuels ; 1280×900, tier M, qualité figée. Passage illustré : ${Math.min(2, report.rounds)}. Les rectangles sont fixes avant la campagne de référence. Les images s'ouvrent à leur taille native.</p>${sections.join('\n')}</html>`);
}
