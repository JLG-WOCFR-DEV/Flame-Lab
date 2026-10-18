#!/usr/bin/env node
/** Offline liquid gallery. Grok proposal, reviewed and integrated by Codex.
 * Only reads existing reports/PNG and writes the requested HTML. No GPU/network.
 */
import { constants, closeSync, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { loadCaptureManifest } from './liquidVisualCaptureManifest.mjs';

const MARKER = '<!-- flame-lab-liquid-visual-sheet-v1 -->';
const USAGE = `Usage: node scripts/liquids/create-liquid-visual-sheet.mjs
  --water <report.json> --control <report.json> --out <sheet.html>
  [--captures <manifest.json>] [--force]

Reads existing reports and listed PNG files. Relative screenshot paths are
relative to their report. No capture, server, simulation or scientific verdict.
--captures associates explicit visual/diagnostic PNG with report checkpoints.
--force replaces only HTML previously produced by this generator.
--help displays this message.`;
const PHASES = [
  { id: 'initial', title: 'Initial', water: 'initial', control: 'initial' },
  { id: 'igniter-off', title: 'Allumeur retiré · avant intervention', water: 'igniter-off', control: 'igniter-off' },
  { id: 'intervention', title: 'Intervention · eau et témoin', water: 'water-added', control: 'water-free-control' },
  { id: 'after-water', title: 'Après intervention', water: 'after-water', control: 'after-water' },
  { id: 'pause-stable', title: 'Pause', water: 'pause-stable', control: 'pause-stable' },
];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const validLedger = value => object(value) && Object.keys(value).length > 0
  && Object.values(value).every(item => typeof item === 'number' && Number.isFinite(item));

function options(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!['--water', '--control', '--out', '--captures', '--force', '--help', '-h'].includes(key)) throw new Error(`Option inconnue : ${key}`);
    const name = key === '-h' ? 'help' : key.slice(2);
    if (name in out) throw new Error(`Option répétée : ${key}`);
    if (name === 'force' || name === 'help') out[name] = true;
    else {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`Valeur absente : ${key}`);
      out[name] = value;
    }
  }
  if (!out.help && ['water', 'control', 'out'].some(key => !out[key])) throw new Error(USAGE);
  return out;
}
function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
function localPath(value, root) {
  if (typeof value !== 'string' || !value || value.includes('\0') || /^[a-z][a-z\d+.-]*:\/\//i.test(value)
    || value.startsWith('//') || value.startsWith('\\\\')) throw new Error('Chemin local requis.');
  return resolve(root, value);
}
function hrefFrom(outDir, target) {
  const path = relative(outDir, target);
  if (isAbsolute(path)) throw new Error('HTML et fichiers doivent partager le même volume.');
  return './' + path.split(sep).map(part => encodeURIComponent(part)).join('/');
}
function loadReport(path, role) {
  const file = localPath(path, process.cwd());
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${role} : rapport illisible ou JSON invalide (${error.message})`); }
  if (!object(data) || data.schema !== 'flame-lab-liquid-thermal-campaign-v1'
    || typeof data.ok !== 'boolean' || !object(data.config)
    || !Array.isArray(data.checkpoints) || data.checkpoints.length === 0 || !Array.isArray(data.screenshots)) {
    throw new Error(`${role} : rapport thermique incomplet ou schéma non pris en charge.`);
  }
  const labels = new Set();
  for (const item of data.checkpoints) {
    if (!object(item) || typeof item.label !== 'string' || !item.label || labels.has(item.label)
      || !Number.isFinite(item.time) || item.time < 0 || !Number.isSafeInteger(item.steps) || item.steps < 0) {
      throw new Error(`${role} : checkpoint invalide ou label répété.`);
    }
    labels.add(item.label);
  }
  const shots = data.screenshots.map(entry => {
    const path = localPath(entry, dirname(file));
    const exists = existsSync(path) && statSync(path).isFile();
    return { path, base: basename(path).toLowerCase(), exists };
  });
  return { file, data, shots, role };
}
const checkpointOf = (report, label) => report.data.checkpoints.find(item => item.label === label);
function gridOf(report) {
  const d = report.data.fixture?.domain;
  return d && Number.isSafeInteger(d.nx) && d.nx > 0 && Number.isSafeInteger(d.ny) && d.ny > 0 ? `${d.nx} × ${d.ny}` : 'non renseignée';
}
function imageOf(report, name) {
  const matches = report.shots.filter(shot => shot.base === name.toLowerCase());
  if (matches.length > 1) return { status: 'plusieurs PNG listés portent ce nom' };
  const hit = matches[0];
  return hit?.exists ? { ...hit, status: 'ok' } : { status: hit ? 'PNG listé, fichier absent' : 'aucun PNG listé pour cette vue' };
}
function sameState(a, b) {
  return Boolean(a && b && validHash(a.fieldSha256) && validHash(b.fieldSha256)
    && validLedger(a.ledger) && validLedger(b.ledger) && validLedger(a.thermalLedger) && validLedger(b.thermalLedger)
    && a.time === b.time && a.steps === b.steps && a.fieldSha256 === b.fieldSha256
    && isDeepStrictEqual(a.ledger, b.ledger) && isDeepStrictEqual(a.thermalLedger, b.thermalLedger));
}
function metadata(report, ck, mode, label) {
  const entries = [['campagne', report.role], ['mode', mode], ['checkpoint', label], ['grille', gridOf(report)],
    ['temps simulé', ck ? `${ck.time} s` : 'non renseigné'], ['sous-pas', ck?.steps ?? 'non renseignés']];
  if (validHash(ck?.fieldSha256)) entries.push(['SHA-256 des champs', ck.fieldSha256]);
  return `<dl>${entries.map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`;
}
function figureBlock(report, label, fileName, mode, outDir, id, capture = undefined) {
  const checkpointLabel = capture?.checkpointLabel ?? label;
  const ck = capture?.checkpoint ?? checkpointOf(report, label);
  const found = capture === undefined ? imageOf(report, fileName)
    : capture ? { path: capture.path, status: 'ok' } : { status: 'aucune capture déclarée pour ce mode' };
  let body;
  if (!ck) body = '<div class="missing"><strong>Checkpoint absent</strong><span>Aucun état de ce nom dans le rapport.</span></div>';
  else if (found.status !== 'ok') body = `<div class="missing"><strong>Non capturé</strong><span>${escapeHtml(found.status)}</span></div>`;
  else {
    const href = escapeHtml(hrefFrom(outDir, found.path));
    const description = escapeHtml(`${report.role} · ${mode} · ${checkpointLabel} · ${ck.time} s`);
    body = `<a class="shot" href="${href}" aria-label="Agrandir : ${description}"><img src="${href}" alt="${description}" loading="lazy"></a>
      <p class="zoom-link"><a href="${href}">Ouvrir le PNG original — ${description}</a></p>`;
  }
  return `<figure id="${escapeHtml(id)}"><figcaption><h3>${escapeHtml(report.role)} · ${escapeHtml(mode)}</h3>
    ${metadata(report, ck, mode, checkpointLabel)}</figcaption>${body}</figure>`;
}
function heatedSection(report, outDir, id, captures, role) {
  const visualCapture = captures ? captures.get(role, 'heated', 'visual') ?? null : undefined;
  const diagnosticCapture = captures ? captures.get(role, 'heated', 'diagnostic') ?? null : undefined;
  const visual = checkpointOf(report, 'display-visual');
  const diagnostic = checkpointOf(report, 'display-diagnostic');
  const heated = checkpointOf(report, 'heated');
  const match = captures
    ? Boolean(visualCapture && diagnosticCapture && sameState(visualCapture.checkpoint, diagnosticCapture.checkpoint))
    : sameState(visual, diagnostic) && sameState(visual, heated);
  return `<section id="${id}"><h2>Heated · ${escapeHtml(report.role)} · Visuel et Diagnostic</h2>
    <p class="${match ? 'note' : 'warn'}">${captures
      ? match ? 'Les checkpoints associés aux deux captures déclarent les mêmes champs, temps et bilans.' : 'Paire Visuel / Diagnostic absente ou identité des états non établie par les métadonnées.'
      : match ? 'Mêmes champs, temps et bilans enregistrés pour les deux affichages et heated.' : 'Identité des états Visuel / Diagnostic / heated non établie par les métadonnées.'}</p>
    <div class="row">${figureBlock(report, captures ? 'heated' : 'display-visual', 'display-visual.png', 'Visuel', outDir, `${id}-visual`, visualCapture)}
    ${figureBlock(report, captures ? 'heated' : 'display-diagnostic', 'display-diagnostic.png', 'Diagnostic', outDir, `${id}-diagnostic`, diagnosticCapture)}</div></section>`;
}
function phaseSection(phase, water, control, outDir, captures) {
  if (captures) return `<section id="${phase.id}"><h2>${phase.title}</h2>
    <p>Captures déclarées par mode. Une case vide signale une capture manquante.</p>
    ${['visual', 'diagnostic'].map(mode => `<div class="row">
    ${figureBlock(water, phase.water, '', mode === 'visual' ? 'Visuel' : 'Diagnostic', outDir,
      `${phase.id}-water-${mode}`, captures.get('water', phase.id, mode) ?? null)}
    ${figureBlock(control, phase.control, '', mode === 'visual' ? 'Visuel' : 'Diagnostic', outDir,
      `${phase.id}-control-${mode}`, captures.get('control', phase.id, mode) ?? null)}
    </div>`).join('\n')}</section>`;
  // The current --compare-display campaign restores Visual after heated.
  // Older reports do not establish a display mode for phase PNGs.
  const mode = report => report.data.config.compareDisplay === true ? 'Visuel (parcours --compare-display)' : 'non renseigné';
  return `<section id="${phase.id}"><h2>${phase.title}</h2>
    <p>La série Diagnostic complète à ces instants reste à capturer.</p><div class="row">
    ${figureBlock(water, phase.water, `${phase.water}.png`, mode(water), outDir, `${phase.id}-water`)}
    ${figureBlock(control, phase.control, `${phase.control}.png`, mode(control), outDir, `${phase.id}-control`)}
    </div></section>`;
}
function makeHtml(water, control, outDir, manifest) {
  const roles = water.data.config.waterControl === false && control.data.config.waterControl === true;
  const paired = roles && sameState(checkpointOf(water, 'igniter-off'), checkpointOf(control, 'igniter-off'));
  const nav = [['heated-water', 'Heated · eau'], ['heated-control', 'Heated · témoin'], ...PHASES.map(p => [p.id, p.title]), ['lire', 'Comment lire']]
    .map(([id, label]) => `<a href="#${id}">${escapeHtml(label)}</a>`).join('');
  const reportLine = report => `<p>${escapeHtml(report.role)} : <a href="${escapeHtml(hrefFrom(outDir, report.file))}">${escapeHtml(basename(dirname(report.file)))}/${escapeHtml(basename(report.file))}</a>
    · rapport ${report.data.ok ? 'réussi' : 'échoué'} · waterControl=${escapeHtml(report.data.config.waterControl ?? 'non renseigné')}</p>`;
  return `<!DOCTYPE html>
${MARKER}
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Planche visuelle liquides — Flame Lab</title>
<style>
:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; color: #18212e; background: #fafbfc; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 76rem; padding: 1.5rem 1rem 3rem; line-height: 1.5; }
a { color: #174fa0; text-underline-offset: .2em; }
a:focus-visible { outline: 3px solid #1768d5; outline-offset: 3px; }
.skip { position: absolute; top: -5rem; }
.skip:focus { top: .25rem; background: #fff; padding: .5rem; }
h1 { font-size: 1.65rem; margin-bottom: .4rem; } h2 { font-size: 1.2rem; margin: 2rem 0 .6rem; } h3 { font-size: 1rem; margin: 0 0 .6rem; }
nav { display: flex; flex-wrap: wrap; gap: .6rem 1.1rem; margin: 1.4rem 0; }
.banner, .note, .warn, .read { padding: .75rem 1rem; margin: .8rem 0; border-left: 3px solid #8295ad; background: #edf1f6; }
.warn { border-color: #966300; background: #fff0cf; } .note { border-color: #497752; background: #eaf2ec; }
.row { display: grid; grid-template-columns: minmax(0,1fr); gap: 1rem; margin: 1rem 0 1.5rem; }
@media (min-width: 800px) { .row { grid-template-columns: repeat(2,minmax(0,1fr)); } }
figure { min-width: 0; margin: 0; border: 1px solid #bdc7d3; border-radius: .5rem; }
figcaption { padding: .9rem; } dl { margin: 0; font-size: .84rem; } dl div { display: flex; flex-wrap: wrap; gap: .2rem .5rem; }
dt { color: #495668; } dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.shot { display: block; } .shot img { display: block; width: 100%; height: auto; background: #111; }
.zoom-link { padding: .6rem .9rem; margin: 0; font-size: .85rem; overflow-wrap: anywhere; }
.missing { min-height: 10rem; margin: .5rem; padding: 1rem; display: flex; flex-direction: column; justify-content: center; text-align: center; gap: .4rem; border: 1px dashed #8492a3; }
footer { margin-top: 2rem; font-size: .9rem; }
@media (prefers-color-scheme: dark) {
 :root { color: #e7edf5; background: #101720; } a { color: #a0c9ff; } dt { color: #b3c0d0; }
 .banner, .read { background: #202d3c; } .warn { background: #392d14; } .note { background: #1b3123; }
 figure { border-color: #4b6079; } .skip:focus { background: #101720; }
}
@media print {
 :root { color-scheme: light; color: #000; background: #fff; } body { max-width: none; padding: 0; }
 nav, .zoom-link, .skip { display: none; } a, dt { color: #000; } a { text-decoration: none; }
 .banner, .note, .warn, .read { color: #000; background: #fff; border-color: #555; }
 figure, .banner, .note, .warn, .read { break-inside: avoid; } h2 { break-after: avoid; }
 .row { display: block; } figure { margin-bottom: 1rem; } .shot img { max-height: 15cm; object-fit: contain; }
}
</style></head><body>
<a class="skip" href="#main">Aller aux comparaisons</a>
<header><h1>Planche visuelle liquides</h1><p>Captures existantes et états enregistrés · Flame Lab 2D</p></header>
<nav aria-label="Checkpoints">${nav}</nav>
<div class="banner">${reportLine(water)}${reportLine(control)}${manifest
    ? `<p>captures : <a href="${escapeHtml(hrefFrom(outDir, manifest.file))}">${escapeHtml(basename(manifest.file))}</a> · manifeste v1</p>` : ''}</div>
<p class="${paired ? 'note' : 'warn'}">${paired ? 'Avant intervention : mêmes time, steps, fieldSha256 et bilans enregistrés à igniter-off.' : 'États initiaux non appariés : métadonnées absentes, différentes ou rôles eau/témoin incohérents.'}</p>
<p>Cette concordance de métadonnées ne relit pas les champs bruts et ne remplace pas le comparateur numérique. Après intervention, un même nombre de sous-pas ne signifie pas une même durée simulée.</p>
<main id="main">
${heatedSection(water, outDir, 'heated-water', manifest, 'water')}
${heatedSection(control, outDir, 'heated-control', manifest, 'control')}
${PHASES.map(p => phaseSection(p, water, control, outDir, manifest)).join('\n')}
<section id="lire" class="read"><h2>Comment lire cette planche</h2><ul>
<li>Chaleur résiduelle ≠ combustion mesurée : consulter burnedFuel et les intervalles de campagne.</li>
<li>Voile visuel ≠ condensation simulée.</li><li>Après l’eau : même budget de sous-pas ≠ même durée simulée.</li>
<li>Coût GPU d’affichage non mesuré. Référence Fire-X qualitative, sans parité revendiquée.</li>
</ul><p>Les images conservent leur cadrage original. Une case n’est remplie que si son PNG est listé, présent et associé à un checkpoint dans le même rapport.</p></section>
</main><footer>Galerie hors ligne. Cliquer sur une image ouvre son PNG original ; le retour du navigateur ramène à la planche.</footer>
</body></html>\n`;
}
function writeOutput(outPath, html, reports, force, extraProtectedPaths = []) {
  if (extname(outPath).toLowerCase() !== '.html') throw new Error('--out doit se terminer par .html.');
  const protectedPaths = [...extraProtectedPaths, ...reports.flatMap(r => [r.file, ...r.shots.map(s => s.path),
    ...r.data.checkpoints.filter(c => typeof c.rawSnapshot === 'string').map(c => localPath(c.rawSnapshot, dirname(r.file)))])];
  const canonical = path => existsSync(path) ? realpathSync(path) : resolve(path);
  if (protectedPaths.some(path => canonical(path) === canonical(outPath))) throw new Error('La sortie désigne une entrée protégée.');
  let before;
  try { before = lstatSync(outPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (before) {
    if (!force) throw new Error('La sortie existe déjà. Utiliser --force pour remplacer une planche générée.');
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) throw new Error('La sortie doit être un fichier régulier sans lien partagé.');
    if (!readFileSync(outPath, 'utf8').startsWith(`<!DOCTYPE html>\n${MARKER}\n`)) throw new Error('--force ne remplace que les planches produites par ce générateur.');
  }
  mkdirSync(dirname(outPath), { recursive: true });
  const fd = openSync(outPath, before ? constants.O_RDWR | constants.O_NOFOLLOW : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
  try {
    const current = fstatSync(fd);
    if (before && (current.dev !== before.dev || current.ino !== before.ino || current.nlink !== 1 || current.size !== before.size || current.mtimeMs !== before.mtimeMs)) throw new Error('La sortie a changé pendant la génération.');
    if (before) ftruncateSync(fd, 0);
    const bytes = Buffer.from(html, 'utf8');
    let offset = 0;
    while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset, offset);
  } finally { closeSync(fd); }
}
try {
  const args = options(process.argv.slice(2));
  if (args.help) console.log(USAGE);
  else {
    const water = loadReport(args.water, 'Eau');
    const control = loadReport(args.control, 'Témoin');
    const captures = args.captures ? loadCaptureManifest(localPath(args.captures, process.cwd()), { water, control }) : null;
    const output = localPath(args.out, process.cwd());
    const html = makeHtml(water, control, dirname(output), captures);
    writeOutput(output, html, [water, control], args.force, captures ? [captures.file, ...captures.images] : []);
    console.log(`Planche écrite : ${output}`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
