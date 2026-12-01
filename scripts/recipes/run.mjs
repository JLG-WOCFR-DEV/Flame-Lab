#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { captureCampaign, ROOT } from './capture.mjs';
import { IDS } from './config.mjs';
import { compareRun } from './analysis.mjs';
import { readCapture, writeBaselines, readBaseline, checkObservedCamera } from './baseline.mjs';
import { writeReport, writeCalibration } from './report.mjs';

export function options(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    out: { type: 'string' }, port: { type: 'string', default: '5277' }, engine: { type: 'string' },
    recipes: { type: 'string' }, from: { type: 'string' }, regression: { type: 'string' },
    parity: { type: 'boolean' }, 'self-test': { type: 'boolean' }, help: { type: 'boolean' },
  } });
  const mode = positionals[0] ?? 'check';
  assert.ok(['check', 'baseline', 'capture'].includes(mode) && positionals.length <= 1, 'Mode attendu : check, baseline ou capture.');
  const port = Number(values.port);
  assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535, 'Port dédié ≥ 5200 requis.');
  assert.ok(values.regression === undefined || values.regression === 'c25', 'Seule la surcharge c25 est définie.');
  const ids = values.recipes?.split(',') ?? (values.regression ? ['bois'] : IDS);
  assert.ok(ids.length > 0 && new Set(ids).size === ids.length && ids.every((id) => IDS.includes(id)), 'Recettes absentes, dupliquées ou inconnues.');
  if (values.regression) assert.deepEqual(ids, ['bois'], 'La surcharge C25 concerne uniquement Bois.');
  if (mode === 'baseline') {
    assert.equal(values.engine, undefined, 'Références TSL uniquement.');
    assert.equal(values.regression, undefined, 'Une régression ne peut pas devenir référence.');
  }
  if (values.parity) {
    assert.equal(mode, 'check', '--parity est réservé à check ; références TSL en lecture seule.');
    assert.ok(['tsl', 'wasm'].includes(values.engine), '--parity exige --engine tsl ou wasm.');
    assert.equal(values.regression, undefined, 'Parité sans surcharge injectée.');
  }
  assert.ok(!(values.from && values.out), '--from réanalyse sur place ; ne pas fournir --out.');
  return { ...values, mode, ids, port };
}

async function main() {
  const opts = options(process.argv.slice(2));
  if (opts.help) {
    console.log(`npm run recipes:baseline -- [--recipes brasier] [--out artifacts/refonte/C37/<nouveau-dossier>]
npm run recipes:check -- [--parity --engine wasm | --engine <id>] [--recipes bois,torche] [--regression c25] [--out <nouveau-dossier>]
Les deux commandes : --port 5277 ; --from <capture-complète> pour analyse hors GPU.
npm run recipes:check -- --self-test : tests CPU de l'oracle, sans serveur.
node scripts/recipes/run.mjs capture : captures de calibration uniquement (aucun verdict).
Baseline = 3 passages par recette sélectionnée ; check = 1 passage. Serveur Portly arrêté en finally.
Le contrôle C25 doit ÉCHOUER (code 1) ; le rapport doit signaler croissance tardive et plafond.
Hors verdict (C75) : node scripts/recipes/look.mjs <spec.json> --out <dossier> rend des variantes de rendu
sur un même champ figé (images, coût GPU par passe, séquences) ; node scripts/recipes/sheet.mjs en fait une
planche PNG ; node scripts/recipes/sharpness.mjs mesure netteté et scintillement de ces captures.`);
    return;
  }
  if (opts['self-test']) {
    const result = spawnSync(process.execPath, ['--test', 'scripts/recipes/test.mjs'], { cwd: ROOT, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1; return;
  }
  const out = resolve(ROOT, opts.from ?? opts.out ?? `artifacts/refonte/${opts.parity ? 'C44' : 'C37'}/${opts.mode}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  const baselineDirectory = join(ROOT, 'baselines/recipes');
  // Check all required references before reserving the GPU or opening a browser.
  const references = opts.mode === 'check' ? await Promise.all(opts.ids.map((id) => readBaseline(baselineDirectory, id))) : null;
  if (!opts.from) {
    await mkdir(dirname(out), { recursive: true });
    await captureCampaign({ out, ids: opts.ids, rounds: opts.mode === 'baseline' ? 3 : 1,
      port: opts.port, engine: opts.engine, regression: opts.regression === 'c25' });
  }
  const report = await readCapture(out);
  assert.equal(report.ensemble ?? null, null, 'Capture d’ensemble : utiliser recipes:ensemble, jamais check ni baseline.');
  report.parity = Boolean(opts.parity);
  assert.deepEqual(report.ids, opts.ids); assert.equal(report.engineQuery, opts.engine ?? null);
  assert.equal(report.regression, opts.regression === 'c25');
  await writeFile(join(out, 'measurements.json'), JSON.stringify(report.runs, null, 2) + '\n');
  if (opts.mode === 'baseline') {
    const baselines = await writeBaselines(report, out, baselineDirectory);
    await writeCalibration(out, report);
    console.log(`[recipes:baseline] ${baselines.length} références, trois passages chacune : ${baselineDirectory}`);
  } else if (opts.mode === 'check') {
    const comparisons = report.runs.map((run) => {
      const baseline = references.find((b) => b.id === run.id);
      checkObservedCamera(run, baseline);
      return { run, baseline, differences: compareRun(run, baseline, { parity: opts.parity }) };
    });
    const summary = await writeReport(out, comparisons, report);
    for (const { run, differences } of comparisons) console.log(`[recipes:check] ${run.id} : ${differences.length ? `ÉCHEC (${differences.length} écarts)` : 'PASS'}`);
    for (const failure of summary.failures) console.log(`  ${failure.id} ${failure.time ?? 'dérivé'} / ${failure.key} : ${failure.actual} ; attendu ${failure.expected} ± ${failure.tolerance}`);
    console.log(`[recipes:check] Rapport : ${join(out, 'report.html')}`);
    if (opts.regression) console.log(`[recipes:check] Contrôle négatif C25 : ${JSON.stringify(summary.regressionDetection)}`);
    process.exitCode = summary.passed ? 0 : 1;
  } else console.log(`[recipes] Calibration capturée : ${out}. Aucun verdict de non-régression.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[recipes] ${error.stack}`); process.exitCode = 1; });
}
