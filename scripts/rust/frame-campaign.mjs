/** C56: full-frame GPU traces, TSL against three wasm submission modes, on the C17/C44 trace protocol
 * (production build, core.html?trace=1, C37 clock, 600 frames from 8 to 18 s). Visible Chrome,
 * 47391 for the whole campaign, Portly only. The C44 gate tooling is not modified. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { basename, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock, competingFlameServers } from '../refonte/flame-server-guard.mjs';
import { admitTrace } from '../refonte/engine-protocol.mjs';
import { summarize } from '../refonte/trace-analysis.mjs';
import { installClock } from '../recipes/capture.mjs';
import { METRICS, median, pageTimeline } from './frame-timeline.mjs';

const ROOT = resolve(import.meta.dirname, '../..'), PROJECT = `Flame ${basename(ROOT)}`, PORT = Number(process.env.C56_PORT ?? 5367);
const OUT = resolve(process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'artifacts/refonte/C56/frame');
// Smoke runs may shrink the campaign; the defaults are the brief's protocol.
const RECIPES = (process.env.C56_RECIPES ?? 'bois,brasier').split(','), ROUNDS = Number(process.env.C56_ROUNDS ?? 10);
const ARMS = ['tsl', 'wasm-base', 'wasm-uniform', 'wasm-split'];
const SERVER_CMD = 'node scripts/refonte/serve-engines.mjs';
const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024 }).trim();
const status = () => JSON.parse(command('portly', ['status', '--json']));
const servers = s => [...s.projects.flatMap(p => p.servers), ...(s.temporaryServers ?? [])];
const save = (path, data) => writeFile(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const conditions = () => ({ at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
  servers: servers(status()).filter(s => s.state === 'running').map(({ projectName, name, port, directory }) => ({ projectName, name, port, directory })) });
async function startServer() {
  const initial = status(), project = initial.projects.find(p => p.name === PROJECT);
  if (project) assert.equal(project.root, ROOT); else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
  const existing = project?.servers.find(s => s.name === 'frame');
  if (existing) { assert.equal(existing.port, PORT); assert.equal(existing.command, SERVER_CMD); }
  else { command('portly', ['port', String(PORT), '--json']); command('portly', ['add-server', '--project', PROJECT, '--name', 'frame', '--port', String(PORT), '--command', SERVER_CMD, '--json']); }
  if (existing?.state !== 'running') command('portly', ['start', `${PROJECT}/frame`, '--json']);
  for (let i = 0; i < 60; i++) { const s = servers(status()).find(s => s.projectName === PROJECT && s.name === 'frame'); if (s?.state === 'running' && s.healthy) return; await delay(500); }
  throw Error('Serveur frame non sain.');
}
function installCounters() {
  const counts = window.__C44_GPU__ = { devices: 0, maps: 0 };
  const request = GPUAdapter.prototype.requestDevice, map = GPUBuffer.prototype.mapAsync;
  GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); counts.devices++; return device; };
  GPUBuffer.prototype.mapAsync = function (...args) { counts.maps++; return map.apply(this, args); };
}
const identity = () => { const c = window.__FLAME_CORE__; return { engine: c?.engineId, preset: c?.presetId, tier: c?.gridTier, visible: !document.hidden, devices: window.__C44_GPU__?.devices, maps: window.__C44_GPU__?.maps }; };
async function tracePass(arm, recipe, rawPath) {
  const [engine, mode] = arm.split('-');
  const url = new URL('/core.html', `http://127.0.0.1:${PORT}`);
  for (const [k, v] of Object.entries({ engine, preset: recipe, tier: 'M', trace: 1, traceFreeze: 1, traceGpu: 1, traceRaySteps: 96, traceRenderScale: 0.5,
    traceMaxSubsteps: 1, traceDpr: 1, traceWidth: 1280, traceHeight: 900, ...(mode ? { traceSubmit: mode } : {}) })) url.searchParams.set(k, String(v));
  const profile = await mkdtemp(join(OUT, '.profile-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: false, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'],
    ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
  try {
    report.browser ??= context.browser()?.version();
    await context.addInitScript(installCounters);
    const page = context.pages()[0], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico')) errors.push(m.text()); });
    await page.bringToFront();
    await page.goto(url.href);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning || /Impossible|GPU perdu/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 120000 });
    await page.waitForFunction(() => window.__FLAME_TRACE__, null, { timeout: 60000 });
    const before = await page.evaluate(identity);
    assert.deepEqual([before.engine, before.preset, before.tier, before.visible, before.devices, before.maps], [engine, recipe, 'M', true, 1, 0], JSON.stringify(before));
    const camera = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
    await page.evaluate(installClock, { camera });
    await page.evaluate(() => window.__RECIPES__.advance(8));
    await page.evaluate(() => window.__FLAME_TRACE__.reset());
    const end = await page.evaluate(() => window.__RECIPES__.advance(18));
    assert.equal(end.steps, 1080); assert.equal(end.visible, true);
    assert.equal((await page.evaluate(identity)).maps, 0);
    const { raw, conditions: traced } = await page.evaluate(async () => ({ raw: await window.__FLAME_TRACE__.snapshot(), conditions: window.__FLAME_TRACE__.conditions }));
    await save(rawPath, { raw, conditions: traced, identity: before, url: url.href });
    admitTrace(raw, traced, engine, 600);
    assert.equal(traced.submitMode ?? null, mode ?? null, 'Mode de soumission non appliqué.');
    assert.ok(Math.abs(raw.frames[0].simulationTime - (8 + 1 / 60)) < 1e-7 && Math.abs(raw.frames.at(-1).simulationTime - 18) < 1e-7);
    assert.deepEqual(errors, []);
    raw.rafTimestampsMs = raw.frames.map(f => f.rafMs);
    return { arm, url: url.href, totalMs: summarize(raw).gpu.total.median, timeline: pageTimeline(raw.gpu) };
  } finally { await context.close(); await rm(profile, { recursive: true, force: true }); }
}

const report = { schema: 1, kind: 'C56-full-frame-submission', arms: ARMS, recipes: RECIPES, rounds: ROUNDS,
  method: 'C17/C44 trace protocol unchanged; one fresh visible Chrome profile per arm; arm order rotated each round; per page, median over 600 frames of the union of pass intervals and of the timeline metrics (origin: end of simulation); ratios per round, then median',
  commit: command('git', ['rev-parse', 'HEAD']), dirty: command('git', ['status', '--porcelain']), machine: { cpu: os.cpus()[0]?.model, release: os.release(), shared: true },
  startedAt: new Date().toISOString(), errors: [], rows: [] };
let release;
for (let i = 0; !release; i++) { try { release = await acquireCampaignLock('C56 full-frame submission'); } catch (error) { if (i >= 1800) throw error; if (i % 60 === 0) console.log(error.message); await delay(1000); } }
try {
  await mkdir(OUT, { recursive: true });
  const competing = competingFlameServers(servers(status()), { root: ROOT, allowedPorts: [PORT, 5199] });
  if (competing.length) throw Error('Autre lot Flame actif : ' + competing.map(s => `${s.projectName}:${s.port}`).join(', '));
  report.wasm = hash(await readFile(join(ROOT, 'dist/assets', command('ls', ['dist/assets']).split('\n').find(n => n.endsWith('.wasm')))));
  report.before = conditions();
  await startServer();
  for (const recipe of RECIPES) for (let round = 1; round <= ROUNDS; round++) {
    const shift = (round - 1) % ARMS.length, order = [...ARMS.slice(shift), ...ARMS.slice(0, shift)];
    const row = { recipe, round, order, at: new Date().toISOString(), load: os.loadavg(), arms: {} };
    for (const arm of order) {
      const id = `${String(round).padStart(2, '0')}-${recipe}-${arm}`;
      row.arms[arm] = await tracePass(arm, recipe, join(OUT, `${id}.json`));
      console.log(`[C56] ${id} union ${row.arms[arm].totalMs.toFixed(3)} ms, queue ${row.arms[arm].timeline.tail.toFixed(3)} ms`);
    }
    report.rows.push(row); await save(join(OUT, 'rows.json'), report.rows);
  }
  report.summary = RECIPES.map(recipe => {
    const rows = report.rows.filter(r => r.recipe === recipe), pick = (arm, k) => rows.map(r => k === 'totalMs' ? r.arms[arm].totalMs : r.arms[arm].timeline[k]);
    const ratio = (arm, ref) => { const q = rows.map(r => r.arms[arm].totalMs / r.arms[ref].totalMs); return { median: median(q), range: [Math.min(...q), Math.max(...q)] }; };
    return { recipe, rounds: rows.length,
      arms: Object.fromEntries(ARMS.map(arm => [arm, Object.fromEntries(['totalMs', ...METRICS].map(k => [k, median(pick(arm, k))]))])),
      vsTsl: Object.fromEntries(ARMS.slice(1).map(arm => [arm, ratio(arm, 'tsl')])),
      vsBase: Object.fromEntries(ARMS.slice(2).map(arm => [arm, ratio(arm, 'wasm-base')])) };
  });
  report.complete = true;
} catch (error) { report.errors.push(String(error.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (servers(status()).some(s => s.projectName === PROJECT && s.name === 'frame' && s.state === 'running')) command('portly', ['stop', `${PROJECT}/frame`, '--json']); } catch (error) { report.errors.push(String(error)); }
  report.after = (() => { try { return conditions(); } catch { return null; } })(); report.finishedAt = new Date().toISOString();
  await mkdir(OUT, { recursive: true }); await save(join(OUT, 'campaign.json'), report);
  if (report.summary) {
    const f = v => v == null ? '—' : v.toFixed(3), keys = ['totalMs', 'simulation', 'during', 'tail', 'sceneStart', 'raymarchEnd', 'compositionEnd'];
    await save(join(OUT, 'summary.md'), `# C56 — image complète, TSL contre trois modes de soumission wasm\n\n${report.startedAt} → ${report.finishedAt}. Commit ${report.commit}. Chrome ${report.browser}. wasm ${report.wasm.slice(0, 12)}.\n\n` +
      report.summary.map(s => `## ${s.recipe} (${s.rounds} tours)\n\nMédiane des médianes de page, ms ; origine des débuts et fins : fin de simulation.\n\n| Bras | ${keys.join(' | ')} |\n| --- |${keys.map(() => ' ---: |').join('')}\n` +
        ARMS.map(arm => `| ${arm} | ${keys.map(k => f(s.arms[arm][k])).join(' | ')} |`).join('\n') +
        `\n\n| Ratio apparié de l'union | médiane | étendue |\n| --- | ---: | --- |\n` +
        [...Object.entries(s.vsTsl).map(([a, v]) => [`${a} / tsl`, v]), ...Object.entries(s.vsBase).map(([a, v]) => [`${a} / wasm-base`, v])].map(([n, v]) => `| ${n} | ${f(v.median)} | ${v.range.map(f).join('–')} |`).join('\n')).join('\n\n') + '\n');
  }
  release?.();
  console.log(`[C56] complete=${report.complete === true} ${OUT}`);
}
