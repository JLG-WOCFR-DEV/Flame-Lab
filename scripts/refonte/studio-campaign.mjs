#!/usr/bin/env node
/** C21: studio adaptive matrix, Chrome visible, no core/product mutation. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { summarize as summarizeTrace } from './trace-analysis.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const PRESETS = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'];
const VIEWPORT = { width: 1280, height: 900 };
const PROJECT = 'Flame Core C21', SERVER = `${PROJECT}/production`;
const PRODUCTION_COMMAND = 'node scripts/refonte/serve-studio.mjs';
const ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'];
const { values } = parseArgs({ options: {
  engine: { type: 'string' }, 'dev-port': { type: 'string' },
  port: { type: 'string', default: '5241' }, 'dev-url': { type: 'string', default: 'http://localhost:5199' },
  presets: { type: 'string', default: PRESETS.join(',') }, rounds: { type: 'string', default: '2' },
  environments: { type: 'string', default: 'build,dev' }, out: { type: 'string' },
  'skip-interaction': { type: 'boolean' }, 'skip-traces': { type: 'boolean' }, help: { type: 'boolean' },
} });
const json = (v) => JSON.stringify(v, (_k, n) => typeof n === 'number' && !Number.isFinite(n) ? String(n) : n, 2) + '\n';
const hash = (v) => createHash('sha256').update(v).digest('hex');
function command(file, args, cwd = ROOT) {
  return execFileSync(file, args, { cwd, encoding: 'utf8', timeout: 20000, maxBuffer: 8 * 1024 * 1024 }).trim();
}
function optional(file, args) { try { return command(file, args); } catch (error) { return { error: error.message }; } }
function portlyStatus() { return JSON.parse(command('portly', ['status', '--json'])); }
function servers(status) { return [...status.projects.flatMap((p) => p.servers), ...(status.temporaryServers ?? [])]; }
function assertNoOtherLot(status) {
  // Only this campaign's production server and the dev control server are expected.
  const other = competingFlameServers(servers(status), { root: ROOT,
    allowedPorts: [Number(values.port), Number(new URL(values['dev-url']).port)] });
  assert.equal(other.length, 0, `Autre lot Flame actif : ${other.map((s) => s.projectName).join(', ')}`);
}
function conditions() {
  const status = portlyStatus(); assertNoOtherLot(status);
  const keys = ['projectName', 'name', 'id', 'directory', 'state', 'healthy', 'pid', 'port', 'startedAt'];
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemoryBytes: os.freemem(),
    activeServers: servers(status).filter((s) => s.state === 'running').map((s) => Object.fromEntries(keys.map((k) => [k, s[k]]))),
    // Executable names, not full command lines (which may contain credentials).
    cpuProcesses: optional('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: optional('pmset', ['-g', 'therm']) };
}
async function source(cwd = ROOT) {
  // All of src/ and public/: the studio imports shared modules outside src/core and src/app (blackbody, audio…).
  const files = command('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'public',
    'scripts/refonte', 'index.html', 'core.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'package-lock.json'], cwd).split('\n').filter(Boolean);
  const hashes = {};
  for (const file of files) hashes[file] = hash(await readFile(join(cwd, file)));
  return { root: cwd, commit: command('git', ['rev-parse', 'HEAD'], cwd), status: command('git', ['status', '--short'], cwd), hashes };
}
async function treeHashes(path, prefix = '') {
  const result = {};
  for (const e of await readdir(path, { withFileTypes: true })) {
    const name = join(prefix, e.name), absolute = join(path, e.name);
    if (e.isDirectory()) Object.assign(result, await treeHashes(absolute, name));
    else if (e.isFile()) result[name] = hash(await readFile(absolute));
  }
  return result;
}
const select = (v, allowed) => {
  const entries = v.split(',');
  assert.ok(entries.length && entries.every((e) => allowed.includes(e)) && new Set(entries).size === entries.length);
  return entries;
};
/** Starts the production server if needed; `onStarted` fires only when this call started it. */
async function startProduction(port, out, onStarted) {
  const status = portlyStatus(); assertNoOtherLot(status);
  const existing = status.projects.find((p) => p.name === PROJECT);
  if (existing) assert.equal(existing.root, ROOT, 'Projet Portly rattaché à un autre worktree.');
  else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
  const registered = existing?.servers.find((s) => s.name === 'production');
  assert.ok(!registered || registered.port === port, 'Port déjà configuré différemment.');
  // Passes are labelled "build" with dist/ hashes: a reused server must be this campaign's dist/ preview.
  assert.ok(!registered || registered.command?.trim() === PRODUCTION_COMMAND,
    `Serveur ${SERVER} enregistré avec une autre commande (${registered?.command}) : attendu ${PRODUCTION_COMMAND}.`);
  if (!registered || registered.state !== 'running') {
    const occupied = command('portly', ['port', String(port), '--json']);
    await writeFile(join(out, 'port-before.json'), occupied + '\n');
    // Portly itself refuses to start on a conflicting listener.
    if (!registered) command('portly', ['add-server', '--project', PROJECT, '--name', 'production', '--command',
      PRODUCTION_COMMAND, '--port', String(port), '--json']);
    command('portly', ['start', SERVER, '--json']);
    onStarted();
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    const s = servers(portlyStatus()).find((s) => s.projectName === PROJECT && s.name === 'production');
    if (s?.state === 'running' && s.healthy) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Serveur production Portly non sain.');
}
async function ready(page, preset, studio = true) {
  await page.waitForFunction((studio) => window.__FLAME_CORE__?.isRunning
    && (!studio || document.querySelector('.studio')?.dataset.phase === 'ready'), studio, { timeout: 120000 });
  const metadata = await page.evaluate(() => {
    const c = window.__FLAME_CORE__, canvas = c.renderer.domElement;
    return { preset: c.presetId, tier: c.gridTier, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      outer: { width: outerWidth, height: outerHeight }, canvas: { width: canvas.width, height: canvas.height },
      dims: [...c.solverForTools.grid.dims], quality: structuredClone(c.quality), renderParams: structuredClone(c.renderParams),
      camera: c.getCameraPose(), reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      userAgent: navigator.userAgent, trace: Boolean(window.__FLAME_TRACE__) };
  });
  assert.equal(metadata.preset, preset); assert.equal(metadata.tier, 'M');
  assert.deepEqual(metadata.viewport, { ...VIEWPORT, dpr: 1 }); assert.deepEqual(metadata.canvas, VIEWPORT);
  assert.equal(metadata.reducedMotion, false);
  if (studio) assert.equal(metadata.trace, false);
  return metadata;
}
async function observe(page, duration = 15000, warmupMs = 5000) {
  assert.ok(await page.evaluate(installStudioSampler));
  await page.evaluate((options) => window.__C21_MEASURE__.begin(options), { warmupMs, measureMs: duration });
}
async function result(page) {
  const raw = await page.evaluate(() => window.__C21_MEASURE__.result());
  await page.evaluate(() => window.__C21_MEASURE__.dispose());
  return { ...summarizeStudio(raw), raw };
}
async function systemSamplesDuring(target, action) {
  const sample = () => ({ at: new Date().toISOString(), load: os.loadavg(), freeMemoryBytes: os.freemem(),
    cpuTimes: os.cpus().map((cpu) => ({ ...cpu.times })) });
  target.systemSamples = [sample()];
  const timer = setInterval(() => target.systemSamples.push(sample()), 5000);
  try { return await action(); }
  finally { clearInterval(timer); target.systemSamples.push(sample()); }
}
async function interaction(page) {
  await page.keyboard.press('2');
  await page.waitForFunction(() => document.querySelector('#flame-viewport')?.getAttribute('aria-label')?.includes('Outil Lance-flammes'));
  await observe(page, 30000);
  await page.waitForFunction(() => window.__C21_MEASURE__.measuring);
  await page.mouse.move(640, 450);
  await page.mouse.down();
  await page.waitForTimeout(5000);
  await page.mouse.up();
  await page.keyboard.press('6');
  await page.waitForFunction(() => document.querySelector('#flame-viewport')?.getAttribute('aria-label')?.includes('Outil Explosion'));
  // Hold one press until a simulated step observes it; no repeat on hold.
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  const pass = await result(page);
  const presses = pass.raw.events.filter((e) => e.type === 'pointerdown' && e.target === 'flame-viewport');
  const releases = pass.raw.events.filter((e) => e.type === 'pointerup' && e.target === 'flame-viewport');
  assert.equal(presses.length, 2); assert.equal(releases.length, 2);
  const [lance, explosion] = presses, [release] = releases;
  pass.gesture = { heldMs: release.atMs - lance.atMs, lance, release, explosion };
  pass.phases = {
    held: summarizeStudio(pass.raw, lance.atMs, release.atMs),
    explosion: summarizeStudio(pass.raw, explosion.atMs, explosion.atMs + 1000),
    after: summarizeStudio(pass.raw, explosion.atMs + 1000, explosion.atMs + 16000),
  };
  const heldFrames = pass.raw.coreFrames.filter((f) => f.atMs >= lance.atMs + 100 && f.atMs <= release.atMs);
  if (pass.gesture.heldMs < 4900 || !heldFrames.length || heldFrames.some((f) => f.activity.jet !== 1)
    || pass.raw.events.some((e) => e.type === 'blur' && e.target === undefined)) {
    pass.valid = false; pass.invalidReasons.push('Geste interrompu ou durée non conforme.');
  }
  return pass;
}
function table(report) {
  const f = (n) => n?.toFixed(2) ?? '—';
  const rows = ['| Recette | Serveur | Rép. | Cache | fps méd. | p95 ms | p99 ms | Fin : sous-pas/budget/cycles/échelle/rayons | Critère |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |'];
  for (const p of report.passes) {
    const s = p.statistics, q = p.finalSettings;
    rows.push(`| ${p.preset} | ${p.environment} | ${p.round} | ${p.cache} | ${f(s?.medianFps)} | ${f(s?.p95IntervalMs)} | ${f(s?.p99IntervalMs)} | ${q ? `${q.substeps}/${q.maxSubsteps}/${q.pressureCycles}/${q.renderScale}/${q.raySteps}` : '—'} | ${p.valid ? p.meetsCriterion ? 'atteint' : 'échec' : 'INVALIDE'} |`);
  }
  return rows.join('\n') + '\n';
}
async function main() {
  const presets = select(values.presets, PRESETS), environments = select(values.environments, ['build', 'dev']);
  const rounds = Number(values.rounds), port = Number(values.port);
  assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 4);
  assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535);
  assert.equal(new URL(values['dev-url']).port, '5199');
  // The control is verified against the local Portly inventory: only a loopback origin can be that server.
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(values['dev-url']).hostname), 'Le contrôle --dev-url doit être local (localhost, 127.0.0.1 ou [::1]).');
  await acquireCampaignLock('perf:studio (C21)'); // Released at process exit.
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C21/${new Date().toISOString().replaceAll(':', '-')}`);
  await mkdir(resolve(out, '..'), { recursive: true }); await mkdir(out);
  const initialStatus = portlyStatus(); assertNoOtherLot(initialStatus);
  await writeFile(join(out, 'portly-before.json'), json(initialStatus));
  const devServer = servers(initialStatus).find((s) => s.port === 5199 && s.state === 'running' && s.healthy);
  if (environments.includes('dev')) {
    assert.ok(devServer, 'Contrôle 5199 absent : ne pas modifier son serveur.');
    // Passes are labelled "dev": the control must be the documented Vite development server, not a preview.
    assert.ok(devServer.projectName === 'Flame Lab Volume' && devServer.name === 'dev'
      && /node_modules\/vite\/bin\/vite\.js\b/.test(devServer.command ?? '') && !/\bpreview\b/.test(devServer.command ?? ''),
    `Le contrôle 5199 doit être « Flame Lab Volume/dev » (vite de développement), pas ${devServer.projectName}/${devServer.name} : ${devServer.command}`);
  }
  const report = { method: 'flame-studio-adaptive-c21-v1', startedAt: new Date().toISOString(), sourceBefore: await source(),
    devSourceBefore: devServer ? await source(devServer.directory) : null,
    conditions: { viewport: VIEWPORT, dpr: 1, channel: 'chrome', headed: true, args: ARGS, warmupMs: 5000, measureMs: 15000,
      rounds, presets, environments, order: 'round, preset, environment; cold then warm; sequential; environment order reversed in round 2',
      cache: 'New Chrome process and profile per recipe/environment/repetition; warm = reload in same process/profile. OS/driver/server caches not purged.',
      statistics: 'All rAF intervals retained; median of instantaneous 1000/dt; p95/p99 nearest rank. Pass requires every valid window >=55 fps and p95 <=20 ms.',
      observer: 'Injected only on measure=1; FlameCore public getters/onMetrics; no app changes, fields, fences, trace, or screenshot in studio windows.',
      machine: { cpu: os.cpus()[0].model, logicalCpus: os.cpus().length, ram: os.totalmem(), os: os.version(), release: os.release(),
        macOS: optional('sw_vers', []), node: process.version, dependencies: JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')).devDependencies } },
    passes: [], interactions: [], traces: [], errors: [] };
  if (environments.includes('dev')) {
    // Build and dev windows are aggregated per recipe: the control must serve the same product sources.
    const product = (snapshot) => Object.fromEntries(Object.entries(snapshot.hashes).filter(([file]) => !file.startsWith('scripts/')));
    const differing = [...new Set([...Object.keys(product(report.sourceBefore)), ...Object.keys(product(report.devSourceBefore))])]
      .filter((file) => report.sourceBefore.hashes[file] !== report.devSourceBefore.hashes[file]);
    assert.deepEqual(differing, [], `Le contrôle 5199 (${devServer.directory}) sert d’autres sources produit : ${differing.slice(0, 5).join(', ')}`);
  }
  let context, productionOwned = false;
  const save = async () => { await writeFile(join(out, 'campaign.json'), json(report)); await writeFile(join(out, 'summary.md'), table(report)); };
  const aborted = () => { void context?.close(); };
  process.once('SIGINT', aborted); process.once('SIGTERM', aborted);
  async function withChrome(label, action) {
    const profile = await mkdtemp(join(out, '.profile-'));
    try {
      context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: false, viewport: VIEWPORT,
        deviceScaleFactor: 1, reducedMotion: 'no-preference', args: ARGS,
        ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
      const cdp = await context.browser().newBrowserCDPSession();
      report.browser ??= { version: context.browser().version(), gpu: (await cdp.send('SystemInfo.getInfo')).gpu,
        arguments: await cdp.send('Browser.getBrowserCommandLine').catch((e) => ({ unavailable: e.message, explicit: ARGS })) };
      await cdp.detach();
      const page = context.pages()[0]; page.setDefaultTimeout(120000);
      let errors = [];
      const incidental = (url) => url?.includes('/favicon.ico');
      page.on('pageerror', (e) => errors.push({ type: 'pageerror', message: e.message }));
      page.on('console', (e) => { if (e.type() === 'error' && !incidental(e.location().url)) errors.push({ type: 'console', message: e.text() }); });
      page.on('response', (r) => { if (r.status() >= 400 && !incidental(r.url())) errors.push({ type: 'http', status: r.status(), url: r.url() }); });
      await action(page, () => { errors = []; }, () => [...errors]);
    } finally { await context?.close(); context = undefined; await rm(profile, { recursive: true, force: true }); }
    console.log(`[C21] ${label} terminé`);
  }
  const base = (environment) => environment === 'build' ? `http://localhost:${port}` : values['dev-url'];
  try {
    await save();
    if (environments.includes('build') || !values['skip-traces']) {
      console.log('[C21] build de production');
      const buildLog = execFileSync(process.execPath, ['scripts/refonte/serve-studio.mjs', 'build'], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
      await writeFile(join(out, 'build.log'), buildLog);
      report.buildHashes = await treeHashes(join(ROOT, 'dist'));
      // A healthy server already running belongs to someone else: reuse it, never stop it.
      await startProduction(port, out, () => { productionOwned = true; });
    }
    // Verify the observer is inert without opt-in, outside retained measurements.
    await withChrome('garde sans measure', async (page) => {
      await page.goto(new URL('/?preset=bois&tier=M', base(environments[0])).href);
      await ready(page, 'bois');
      report.normalPath = await page.evaluate(installStudioSampler);
      assert.equal(report.normalPath, false);
      assert.equal(await page.evaluate(() => Boolean(window.__C21_MEASURE__)), false);
    });
    for (let round = 1; round <= rounds; round++) for (const preset of presets) {
      for (const environment of round % 2 ? environments : [...environments].reverse()) {
        await withChrome(`${preset}/${environment}/${round}`, async (page, resetErrors, getErrors) => {
          for (const cache of ['cold', 'warm']) {
            const url = new URL(`/?preset=${preset}&tier=M&measure=1`, base(environment));
            const pass = { preset, environment, round, cache, url: url.href, before: conditions() };
            console.log(`[C21] ${preset}/${environment}/${round}/${cache}: 5 s + 15 s`);
            resetErrors();
            try {
              await page.bringToFront();
              if (cache === 'cold') await page.goto(url.href, { waitUntil: 'domcontentloaded' });
              else await page.reload({ waitUntil: 'domcontentloaded' });
              pass.metadata = await ready(page, preset);
              Object.assign(pass, await systemSamplesDuring(pass, async () => { await observe(page); return result(page); }));
              assert.ok(pass.statistics.elapsedMs >= 15000);
              pass.browserErrors = getErrors();
              if (pass.browserErrors.length) { pass.valid = false; pass.meetsCriterion = false; pass.invalidReasons.push('Erreurs navigateur.'); }
              pass.after = conditions();
              console.log(`[C21] ${pass.valid ? 'valide' : 'INVALIDE'} ${pass.statistics.medianFps.toFixed(2)} fps p95=${pass.statistics.p95IntervalMs.toFixed(2)} p99=${pass.statistics.p99IntervalMs.toFixed(2)}`);
            } catch (e) { pass.valid = false; pass.error = e.stack; throw e; }
            finally { report.passes.push(pass); await writeFile(join(out, `${preset}-${environment}-${round}-${cache}.json`), json(pass)); await save(); }
          }
        });
      }
    }
    if (!values['skip-interaction']) for (let round = 1; round <= rounds; round++) for (const environment of environments) {
      await withChrome(`interaction/${environment}/${round}`, async (page, resetErrors, getErrors) => {
        const p = { preset: 'bois', environment, round, before: conditions() }; resetErrors();
        await page.bringToFront(); await page.goto(new URL('/?preset=bois&tier=M&measure=1', base(environment)).href);
        p.metadata = await ready(page, 'bois'); Object.assign(p, await systemSamplesDuring(p, () => interaction(page)));
        p.browserErrors = getErrors(); p.after = conditions();
        if (p.browserErrors.length) { p.valid = false; p.invalidReasons.push('Erreurs navigateur.'); }
        report.interactions.push(p); await writeFile(join(out, `interaction-${environment}-${round}.json`), json(p)); await save();
      });
    }
    const failures = presets.filter((id) => report.passes.some((p) => p.preset === id && p.valid && !p.meetsCriterion));
    if (!values['skip-traces']) for (const preset of failures) for (let round = 1; round <= rounds; round++) {
      await withChrome(`trace/${preset}/${round}`, async (page, resetErrors, getErrors) => {
        const p = { preset, round, before: conditions() }; resetErrors();
        const url = new URL(`/core.html?preset=${preset}&tier=M&trace=1&traceFreeze=0`, base('build'));
        p.url = url.href;
        await page.bringToFront(); await page.goto(url.href); p.metadata = await ready(page, preset, false);
        await page.waitForFunction(() => window.__FLAME_TRACE__);
        p.data = await page.evaluate(async () => {
          const trace = window.__FLAME_TRACE__, core = window.__FLAME_CORE__;
          const wait = (ms, timestamps = []) => new Promise((done) => {
            const start = performance.now(); const tick = (t) => { timestamps.push(t); if (t - start >= ms) done(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick);
          });
          const visibility = [{ atMs: performance.now(), state: document.visibilityState }];
          const record = () => visibility.push({ atMs: performance.now(), state: document.visibilityState });
          document.addEventListener('visibilitychange', record);
          try {
            await wait(5000); await trace.reset(); const startQuality = structuredClone(core.quality);
            await new Promise(done=>{let count=0;const off=core.onMetrics(()=>{if(++count===600){core.stop();off();done();}});});
            const raw=await trace.snapshot();
            if(raw.engine!=='tsl'||raw.readbacks.outsideSnapshot!==0)throw Error('Moteur/lecture GPU incorrect.');
            return { conditions: trace.conditions, startQuality, endQuality: structuredClone(core.quality),
              renderParams: structuredClone(core.renderParams), visibility, raw: { ...raw, rafTimestampsMs:raw.frames.map(f=>f.rafMs) } };
          } finally { document.removeEventListener('visibilitychange', record); }
        });
        p.summary = summarizeTrace(p.data.raw); p.browserErrors = getErrors(); p.after = conditions();
        p.valid = p.data.conditions.gpuSupported && p.summary.gpu?.total.count >= 20 && !p.data.raw.errors.length
          && !p.data.raw.droppedRecords && !p.browserErrors.length && p.data.visibility.every((e) => e.state === 'visible');
        report.traces.push(p); await writeFile(join(out, `trace-${preset}-${round}.json`), json(p)); await save();
      });
    }
  } catch (e) { report.errors.push(e.stack); process.exitCode = 1; }
  finally {
    await context?.close();
    if (productionOwned) report.stop = JSON.parse(command('portly', ['stop', SERVER, '--json']));
    report.sourceAfter = await source(); report.sourceUnchanged = JSON.stringify(report.sourceBefore.hashes) === JSON.stringify(report.sourceAfter.hashes);
    report.devSourceAfter = devServer ? await source(devServer.directory) : null;
    report.devSourceUnchanged = JSON.stringify(report.devSourceBefore?.hashes) === JSON.stringify(report.devSourceAfter?.hashes);
    if (report.buildHashes) report.buildUnchanged = JSON.stringify(report.buildHashes) === JSON.stringify(await treeHashes(join(ROOT, 'dist')));
    report.finishedAt = new Date().toISOString();
    report.verdicts = Object.fromEntries(presets.map((preset) => {
      const passes = report.passes.filter((p) => p.preset === preset);
      return [preset, passes.length === environments.length * rounds * 2 && passes.every((p) => p.valid)
        ? passes.every((p) => p.meetsCriterion) ? 'atteint' : 'non atteint' : 'non qualifié'];
    }));
    report.complete = !report.errors.length && report.sourceUnchanged && report.devSourceUnchanged
      && report.passes.length === presets.length * environments.length * rounds * 2 && report.passes.every((p) => p.valid)
      && (values['skip-interaction'] || report.interactions.length === rounds * environments.length && report.interactions.every((p) => p.valid))
      && (values['skip-traces'] || report.traces.every((p) => p.valid)) && report.buildUnchanged !== false;
    report.fullProtocol = presets.length === 6 && environments.length === 2 && rounds === 2 && !values['skip-interaction'] && !values['skip-traces'];
    if (!report.complete) process.exitCode = 1;
    await writeFile(join(out, 'portly-after.json'), json(portlyStatus())); await save();
    process.removeListener('SIGINT', aborted); process.removeListener('SIGTERM', aborted);
    console.log(`[C21] ${report.complete ? 'TERMINÉ' : 'INCOMPLET'} ${out}`);
  }
}
if (values.help) console.log('C44 : --engine paired|tsl|wasm (10 paires, six recettes ; --port 5346 --dev-port 5344).\n' + 'npm run perf:studio -- [--port 5241] [--out nouveau-dossier] [--presets bois] [--rounds 1] [--environments build,dev] [--skip-interaction] [--skip-traces]\nPar défaut : build Vite puis Portly dédié (arrêt en finally), 48 fenêtres studio de 5+15 s, 4 interactions, traces C17 pour les recettes en échec. Chrome installé requis. Ne jamais lancer avec un autre lot Flame actif.');
else if (values.engine) {
  const { runEngineCampaign } = await import('./engine-campaign.mjs');
  await runEngineCampaign('studio', { ...values, rounds: process.argv.includes('--rounds') ? values.rounds : '10', port: process.argv.includes('--port') ? values.port : '5346', });
}
else await main();
