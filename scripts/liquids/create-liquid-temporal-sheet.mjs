#!/usr/bin/env node
/** Read a completed thermal campaign and assemble its recorded heated captures. */
import { constants, closeSync, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const MARKER = '<!-- flame-lab-liquid-temporal-sheet-v1 -->';
const USAGE = 'Usage: node scripts/liquids/create-liquid-temporal-sheet.mjs --report <report.json> --out <sheet.html> [--force]';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const html = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

function argsOf(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!['--report', '--out', '--force', '--help'].includes(key) || key in args) throw new Error(`Option inconnue ou répétée : ${key}`);
    if (key === '--force' || key === '--help') args[key] = true;
    else {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Valeur absente : ${key}`);
      args[key] = value;
    }
  }
  if (!args['--help'] && (!args['--report'] || !args['--out'])) throw new Error(USAGE);
  return args;
}
function localPath(value, root) {
  if (typeof value !== 'string' || !value || value.includes('\0')
    || /^[a-z][a-z\d+.-]*:\/\//i.test(value) || value.startsWith('//') || value.startsWith('\\\\')) {
    throw new Error('Chemin local requis.');
  }
  return resolve(root, value);
}
function filePath(value, root, extension) {
  const path = localPath(value, root);
  if (extname(path).toLowerCase() !== extension || !existsSync(path) || !statSync(path).isFile()) {
    throw new Error(`Fichier ${extension} absent ou invalide : ${value}`);
  }
  return path;
}
function href(outDir, target) {
  const path = relative(outDir, target);
  if (isAbsolute(path)) throw new Error('HTML et captures doivent partager le même volume.');
  return './' + path.split(sep).map(encodeURIComponent).join('/');
}
function sameState(a, b) {
  return a.steps === b.steps && a.time === b.time && a.fieldSha256 === b.fieldSha256
    && isDeepStrictEqual(a.ledger, b.ledger) && isDeepStrictEqual(a.thermalLedger, b.thermalLedger);
}
function loadReport(input) {
  const file = filePath(input, process.cwd(), '.json');
  let report;
  try { report = JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`Rapport JSON invalide : ${error.message}`); }
  if (!object(report) || report.schema !== 'flame-lab-liquid-thermal-campaign-v1'
    || report.ok !== true || report.error || !Array.isArray(report.checkpoints)
    || !Array.isArray(report.screenshots) || !Array.isArray(report.heatedCaptures)
    || report.heatedCaptures.length === 0) throw new Error('Campagne incomplète, échouée ou sans captures temporelles validées.');
  const checkpoints = new Map();
  for (const ck of report.checkpoints) {
    if (!object(ck) || typeof ck.label !== 'string' || !ck.label || checkpoints.has(ck.label)
      || !Number.isSafeInteger(ck.steps) || ck.steps < 0 || !Number.isFinite(ck.time) || ck.time < 0
      || !hash(ck.fieldSha256) || !object(ck.ledger) || !object(ck.thermalLedger)) {
      throw new Error('Checkpoint invalide ou label répété.');
    }
    checkpoints.set(ck.label, ck);
  }
  const reportDir = dirname(file);
  const screenshots = new Set(report.screenshots.map(path => localPath(path, reportDir)));
  const images = [];
  const rawSnapshots = [];
  const seen = new Set();
  let previousSteps = -1;
  let previousTime = -1;
  const captures = report.heatedCaptures.map(item => {
    if (!object(item) || !/^heated(?:-step-\d+)?$/.test(item.label) || seen.has(item.label)) {
      throw new Error('Label de capture chauffée invalide ou répété.');
    }
    seen.add(item.label);
    const base = checkpoints.get(item.label);
    if (!base || item.steps !== base.steps || item.time !== base.time || item.fieldSha256 !== base.fieldSha256
      || item.steps <= previousSteps || item.time <= previousTime
      || localPath(item.rawSnapshot, reportDir) !== localPath(base.rawSnapshot, reportDir)) {
      throw new Error(`${item.label} : métadonnées de capture différentes du checkpoint chauffé.`);
    }
    previousSteps = item.steps;
    previousTime = item.time;
    rawSnapshots.push(filePath(base.rawSnapshot, reportDir, '.json'));
    const prefix = item.label === 'heated' ? 'display' : `${item.label}-display`;
    const modes = {};
    for (const mode of ['visual', 'diagnostic']) {
      const ck = checkpoints.get(`${prefix}-${mode}`);
      const path = filePath(item[mode], reportDir, '.png');
      if (!ck || !sameState(base, ck) || basename(path) !== `${prefix}-${mode}.png`
        || !screenshots.has(path)) throw new Error(`${item.label}/${mode} : image ou état affiché incohérent.`);
      rawSnapshots.push(filePath(ck.rawSnapshot, reportDir, '.json'));
      modes[mode] = path;
      images.push(path);
    }
    const temperatures = base.inventory?.phaseMaximumTemperatureK;
    const burnedFuel = base.thermalLedger.burnedFuel;
    if (!Number.isFinite(temperatures?.gas) || !Number.isFinite(temperatures?.fuel)
      || !Number.isFinite(burnedFuel)) throw new Error(`${item.label} : mesures thermiques absentes.`);
    return { label: item.label, checkpoint: base, ...modes, gasK: temperatures.gas,
      fuelK: temperatures.fuel, burnedFuel };
  });
  return { file, report, captures, protectedPaths: [file, ...images, ...rawSnapshots] };
}
function render(data, outDir) {
  const { report, captures } = data;
  const d = report.fixture?.domain;
  const grid = Number.isSafeInteger(d?.nx) && Number.isSafeInteger(d?.ny) ? `${d.nx} × ${d.ny}` : 'non renseignée';
  const sections = captures.map(({ label, checkpoint, visual, diagnostic, gasK, fuelK, burnedFuel }, index) => {
    const metric = `<dl><div><dt>Temps simulé</dt><dd>${html(checkpoint.time)} s</dd></div>
      <div><dt>Sous-pas</dt><dd>${html(checkpoint.steps)}</dd></div>
      <div><dt>Grille</dt><dd>${html(grid)}</dd></div>
      <div><dt>Pic T gaz</dt><dd>${html(gasK)} K</dd></div>
      <div><dt>Pic T combustible liquide</dt><dd>${html(fuelK)} K</dd></div>
      <div><dt>burnedFuel cumulé</dt><dd>${html(burnedFuel)} kg</dd></div>
      <div><dt>SHA-256 champs</dt><dd>${html(checkpoint.fieldSha256)}</dd></div></dl>`;
    const figure = (mode, path) => {
      const url = html(href(outDir, path));
      const title = `${label} · ${mode} · ${checkpoint.time} s`;
      return `<figure><figcaption>${html(mode)} · ${html(label)}</figcaption><a href="${url}" aria-label="Agrandir ${html(title)}"><img src="${url}" alt="${html(title)}" loading="lazy"></a><p><a href="${url}">Ouvrir le PNG original</a></p></figure>`;
    };
    return `<section id="instant-${index + 1}"><h2>${html(label)}</h2>${metric}<div class="pair">${figure('Visuel', visual)}${figure('Diagnostic', diagnostic)}</div></section>`;
  }).join('\n');
  return `<!DOCTYPE html>\n${MARKER}\n<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'">
<title>Série temporelle liquide · Flame Lab</title><style>
:root{font-family:system-ui,sans-serif;color:#1c2734;background:#fafbfc}*{box-sizing:border-box}
body{max-width:84rem;margin:auto;padding:1.5rem;line-height:1.5}a{color:#1753a4}a:focus-visible{outline:3px solid #1768d5;outline-offset:3px}
h1{font-size:1.7rem}h2{font-size:1.25rem;margin-top:2.3rem}section{border-top:1px solid #b9c5d2;padding-top:.4rem}
.note{background:#edf2f7;border-left:3px solid #607994;padding:.75rem 1rem}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
figure{min-width:0;margin:0;border:1px solid #bdc7d3;border-radius:.4rem;overflow:hidden}figcaption,figure p{margin:0;padding:.6rem .8rem}
img{display:block;width:100%;height:auto;background:#111}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.4rem 1rem;font-size:.87rem}
dl div{min-width:0}dt{color:#516174}dd{margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
@media(max-width:700px){.pair{grid-template-columns:1fr}}@media print{body{max-width:none}section,figure{break-inside:avoid}.pair{display:block}figure{margin-bottom:1rem}img{max-height:14cm;object-fit:contain}}
</style></head><body><header><h1>Série temporelle des captures chauffées</h1>
<p class="note">Rapport : <a href="${html(href(outDir, data.file))}">${html(basename(data.file))}</a> · ${captures.length} instants validés · rendu Visuel et Diagnostic enregistrés pour chaque instant.</p>
<p>Les températures et burnedFuel proviennent des checkpoints du rapport, sans mesure déduite des pixels. Cette planche ne certifie ni la fidélité à Fire-X, ni une physique prédictive, ni le coût GPU du rendu.</p></header>
<main>${sections}</main><footer><p>Galerie hors ligne ; les PNG originaux restent à leur emplacement de campagne.</p></footer></body></html>\n`;
}
function writeOutput(path, body, protectedPaths, force) {
  if (extname(path).toLowerCase() !== '.html') throw new Error('--out doit être un fichier .html.');
  const canonical = value => existsSync(value) ? realpathSync(value) : resolve(value);
  if (protectedPaths.some(input => canonical(input) === canonical(path))) throw new Error('La sortie désigne une entrée protégée.');
  let before;
  try { before = lstatSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (before) {
    if (!force || !before.isFile() || before.isSymbolicLink() || before.nlink !== 1
      || !readFileSync(path, 'utf8').startsWith(`<!DOCTYPE html>\n${MARKER}\n`)) {
      throw new Error('Sortie existante : --force remplace uniquement une planche générée, sans lien partagé.');
    }
  }
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, before ? constants.O_RDWR | constants.O_NOFOLLOW : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
  try {
    const current = fstatSync(fd);
    if (before && (current.dev !== before.dev || current.ino !== before.ino || current.nlink !== 1
      || current.size !== before.size || current.mtimeMs !== before.mtimeMs)) throw new Error('La sortie a changé pendant la génération.');
    if (before) ftruncateSync(fd, 0);
    const bytes = Buffer.from(body, 'utf8');
    let offset = 0;
    while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset, offset);
  } finally { closeSync(fd); }
}
try {
  const args = argsOf(process.argv.slice(2));
  if (args['--help']) console.log(USAGE);
  else {
    const data = loadReport(args['--report']);
    const output = localPath(args['--out'], process.cwd());
    writeOutput(output, render(data, dirname(output)), data.protectedPaths, Boolean(args['--force']));
    console.log(`Planche temporelle écrite : ${output}`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
