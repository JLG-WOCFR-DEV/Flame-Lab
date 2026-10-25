#!/usr/bin/env node
/** C22: compositor screencast only, offline image analysis after each cold/warm pair. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { DETECTOR, detectorFor, PNG, referenceMask, coverage, firstStable, stats } from './first-pixel-analysis.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import {initObserver,capture,analyze} from './first-pixel-measurement.mjs';
export {initObserver,capture,analyze} from './first-pixel-measurement.mjs';
const ROOT = resolve(import.meta.dirname, '../..');
const PRESETS = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'];
const VIEWPORT = { width: 1280, height: 900 };
// Visibility preserves layout, framing and preview loading/animation logic.
const CSS = `html, body { background: #0b0b0e !important; }
body * { visibility: hidden !important; }
canvas#stage, canvas#flame-viewport { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] *, #preview { visibility: hidden !important; }`;
const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const { values } = direct ? parseArgs({ options: {
  engine: { type: 'string' }, 'dev-port': { type: 'string' }, port: { type: 'string' },
  'base-url': { type: 'string', default: 'http://localhost:5222' },
  out: { type: 'string' }, presets: { type: 'string', default: PRESETS.join(',') },
  surfaces: { type: 'string', default: 'studio,bench' }, rounds: { type: 'string', default: '3' },
  'analyze-only': { type: 'boolean' }, help: { type: 'boolean' },
} }) : { values: {} };
const json = (v) => JSON.stringify(v, null, 2) + '\n';
const command = (file, args) => {
  try { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 15000 }).trim(); }
  catch (e) { return { error: e.message }; }
};
function conditions() {
  const status = JSON.parse(command('portly', ['status', '--json']));
  const active = [...status.projects.flatMap((p) => p.servers), ...status.temporaryServers].filter((s) => s.state === 'running');
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
    activeServers: active.map(({ id, directory, projectName, name, pid, port, healthy }) => ({ id, directory, projectName, name, pid, port, healthy })),
    processes: command('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: command('pmset', ['-g', 'therm']) };
}
async function hashes(directory) {
  const out = {};
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else out[relative(ROOT, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
    }
  }
  await visit(directory);
  return out;
}
function summary(report) {
  const lines = ['| Recette | Interface | Cache | n valide | Depuis navigation ms : médiane [min–max] | Depuis 1er rAF ms : médiane [min–max] | <2 s |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |'];
  const format = (s) => s ? `${s.median.toFixed(1)} [${s.min.toFixed(1)}–${s.max.toFixed(1)}]` : '—';
  for (const preset of report.presets) for (const surface of report.surfaces) for (const mode of ['cold', 'warm']) {
    const cases = report.runs.filter((r) => r.preset === preset && r.surface === surface && r.mode === mode);
    const valid = cases.filter((r) => r.analysis.valid);
    lines.push(`| ${preset} | ${surface} | ${mode} | ${valid.length}/${cases.length} | ${format(stats(valid.map((r) => r.analysis.navigationMs)))} | ${format(stats(valid.map((r) => r.analysis.fromFirstRafMs)))} | ${valid.filter((r) => r.analysis.meetsCriterion).length}/${cases.length} |`);
  }
  if (report.invalidated) lines.unshift(`**Campagne invalidée : ${report.invalidated}.** Ces temps ne qualifient rien.`, '');
  return lines.join('\n') + '\n';
}
/** Every required measurement must exist and qualify; returns the reason when one does not. */
function invalidRunsReason(report) {
  const expected = [];
  for (let round = 1; round <= report.rounds; round++) for (const preset of report.presets) for (const surface of report.surfaces) {
    for (const mode of ['cold', 'warm']) expected.push(`${String(round).padStart(2, '0')}-${preset}-${surface}-${mode}`);
  }
  const present = new Set(report.runs.map((r) => r.id));
  const missing = expected.filter((id) => !present.has(id));
  const unexpected = [...present].filter((id) => !expected.includes(id));
  const invalid = report.runs.filter((r) => !r.analysis?.valid).map((r) => r.id);
  const reasons = [
    missing.length && `${missing.length} mesure(s) absente(s) : ${missing.join(', ')}`,
    unexpected.length && `${unexpected.length} mesure(s) hors matrice : ${unexpected.join(', ')}`,
    invalid.length && `${invalid.length} mesure(s) invalide(s) : ${invalid.join(', ')}`,
  ].filter(Boolean);
  return reasons.length ? reasons.join(' ; ') : null;
}
async function main() {
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C22/campaign-${Date.now()}`);
  if (values['analyze-only']) {
    const report = JSON.parse(await readFile(join(out, 'campaign.json'), 'utf8'));
    for (const run of report.runs) run.analysis = await analyze(join(out, run.id), JSON.parse(await readFile(join(out, run.id, 'raw.json'), 'utf8')));
    report.detector = DETECTOR;
    // Reanalysis re-judges the captures only: an invalidation from the capture itself (competitor, rebuilt dist) stands.
    if (report.invalidatedBy === 'runs') { delete report.invalidated; delete report.invalidatedBy; }
    const reason = invalidRunsReason(report);
    if (reason && !report.invalidated) Object.assign(report, { invalidated: reason, invalidatedBy: 'runs' });
    await writeFile(join(out, 'campaign.json'), json(report));
    await writeFile(join(out, 'summary.md'), summary(report));
    if (report.invalidated) throw new Error(`Campagne invalidée : ${report.invalidated}`);
    return;
  }
  const presets = values.presets.split(','), surfaces = values.surfaces.split(','), rounds = Number(values.rounds);
  assert.ok(presets.every((p) => PRESETS.includes(p)) && new Set(presets).size === presets.length);
  assert.ok(surfaces.every((s) => ['studio', 'bench'].includes(s)) && new Set(surfaces).size === surfaces.length);
  assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 3);
  const base = new URL(values['base-url']);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && Number(base.port) >= 5200);
  await acquireCampaignLock('premier pixel (C22)'); // Released at process exit.
  // Any other Flame server may host a concurrent GPU campaign; only this one and the main dev server (5199) are tolerated.
  const competitors = (snapshot) => competingFlameServers(snapshot.activeServers.map((s) => ({ ...s, state: 'running' })),
    { root: ROOT, allowedPorts: [Number(base.port), 5199] }).map((s) => `${s.projectName}:${s.port}`);
  const initial = conditions();
  assert.ok(initial.activeServers.some((s) => s.port === Number(base.port) && s.healthy && s.directory === ROOT), 'Serveur Portly sain dédié au worktree requis.');
  // Timings are published as production ones: the served port must be this checkout's Vite preview of dist/.
  const portly = JSON.parse(command('portly', ['status', '--json']));
  const served = [...portly.projects.flatMap((p) => p.servers), ...(portly.temporaryServers ?? [])]
    .find((s) => s.port === Number(base.port) && s.state === 'running');
  assert.ok(served && served.directory === ROOT && /^node scripts\/refonte\/serve-first-pixel\.mjs\s*$/.test(served.command ?? ''),
    `Le port ${base.port} doit servir l’aperçu de production C22 (node scripts/refonte/serve-first-pixel.mjs) de cette copie.`);
  await readFile(join(ROOT, 'dist/index.html')); // Preview serves dist/: refuse a missing build.
  assert.deepEqual(competitors(initial), [], 'Autre serveur Flame actif.');
  await mkdir(resolve(out, '..'), { recursive: true }); // artifacts/ is ignored: absent on a clean checkout.
  await mkdir(out); // Refuse to overwrite a campaign.
  const report = { method: 'flame-core-c22-screencast-first-simulated-pixel-v1', startedAt: new Date().toISOString(),
    commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']),
    source: await hashes(join(ROOT, 'src/core')), build: await hashes(join(ROOT, 'dist')),
    scriptHashes: await hashes(join(ROOT, 'scripts/refonte')), machine: { cpu: os.cpus()[0].model, cpus: os.cpus().length,
      totalMemory: os.totalmem(), os: os.version(), architecture: os.arch(), power: command('pmset', ['-g', 'batt']) },
    baseUrl: base.href, viewport: VIEWPORT, dpr: 1, channel: 'chrome', headless: false, css: CSS,
    presets, surfaces, rounds, detector: DETECTOR, faintSourceDetector: detectorFor('fumee'), conditionsBefore: initial, runs: [] };
  const save = async () => { await writeFile(join(out, 'campaign.json'), json(report)); await writeFile(join(out, 'summary.md'), summary(report)); };
  // Concurrent GPU work or a rebuilt dist/ would corrupt the timings: stop and mark the campaign invalid.
  const invalidate = async (reason, by = 'capture') => {
    Object.assign(report, { invalidated: reason, invalidatedBy: by }); await save(); throw new Error(`Campagne invalidée : ${reason}`);
  };
  const checkCompetitors = async (when) => {
    const found = competitors(conditions());
    if (found.length) await invalidate(`serveur Flame concurrent ${when} : ${found.join(', ')}`);
  };
  await save();
  for (let round = 1; round <= rounds; round++) for (const preset of presets) for (const surface of surfaces) {
    await checkCompetitors('avant la paire');
    const profile = await mkdtemp(join(out, '.profile-'));
    let context;
    const pair = [];
    try {
      context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: false, viewport: VIEWPORT,
        deviceScaleFactor: 1, reducedMotion: 'no-preference', args: ['--window-position=0,0'],
        ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
      const browser = context.browser();
      report.browser = browser.version();
      const info = await browser.newBrowserCDPSession();
      report.gpu ??= (await info.send('SystemInfo.getInfo')).gpu;
      const processes = await info.send('SystemInfo.getProcessInfo');
      const browserPid = processes.processInfo.find((p) => p.type === 'browser')?.id;
      await info.detach();
      await context.addInitScript(initObserver);
      const page = context.pages()[0];
      await page.bringToFront();
      const cdp = await context.newCDPSession(page);
      const url = new URL(surface === 'studio' ? '/' : '/core.html', base);
      url.searchParams.set('preset', preset);
      for (const mode of ['cold', 'warm']) {
        const id = `${String(round).padStart(2, '0')}-${preset}-${surface}-${mode}`;
        console.log(`[C22] capture ${id}`);
        const raw = await capture(page, cdp, url.href, join(out, id), mode);
        pair.push({ id, preset, surface, mode, round, browserPid, profileToken: profile.split('/').at(-1), raw });
      }
      await cdp.detach();
    } finally {
      await context?.close();
      await rm(profile, { recursive: true, force: true });
    }
    // A competitor that appeared during the pair discards it before it is reported.
    await checkCompetitors('pendant la paire');
    for (const { raw, ...run } of pair) {
      run.analysis = await analyze(join(out, run.id), raw);
      report.runs.push(run);
      console.log(`[C22] ${run.id} ${run.analysis.valid ? 'valide' : run.analysis.reasons.join('; ')} nav=${run.analysis.navigationMs?.toFixed(1)} rAF=${run.analysis.fromFirstRafMs?.toFixed(1)} masque=${run.analysis.maskPixels}`);
    }
    await save();
  }
  report.endedAt = new Date().toISOString(); report.conditionsAfter = conditions();
  report.sourceAfter = await hashes(join(ROOT, 'src/core'));
  report.buildAfter = await hashes(join(ROOT, 'dist'));
  if (JSON.stringify(report.sourceAfter) !== JSON.stringify(report.source)) await invalidate('src/core modifié pendant la campagne');
  if (JSON.stringify(report.buildAfter) !== JSON.stringify(report.build)) await invalidate('dist/ servi modifié pendant la campagne');
  if (competitors(report.conditionsAfter).length) await invalidate('serveur Flame concurrent en fin de campagne');
  // Every required measurement must qualify: one invalid capture fails the whole campaign (runs stay recorded).
  const invalidRuns = invalidRunsReason(report);
  if (invalidRuns) await invalidate(invalidRuns, 'runs');
  await save();
  console.log(`[C22] ${report.runs.length} mesures : ${relative(ROOT, out)}`);
}
if (direct && values.help) console.log('C44 : --engine paired|tsl|wasm (4 paires froid/chaud ; --port 5346).\n' + 'node scripts/refonte/first-pixel-campaign.mjs [--base-url http://localhost:5222] [--out artifacts/refonte/C22/name] [--presets bois] [--surfaces studio,bench] [--rounds 3] [--analyze-only]');
else if (direct && values.engine) {
  const { runEngineCampaign } = await import('./engine-campaign.mjs');
  await runEngineCampaign('startup', { ...values, rounds: process.argv.includes('--rounds') ? values.rounds : '4' });
}
else if (direct) await main();
