/** C57: (A) field and occupancy of each engine at equal simulated times; (B) full frames on a restored,
 * held field, engine × field source, anchored by live C56 arms. C17/C44 trace protocol (production build,
 * core.html?trace=1, C37 clock, M, 96 steps, scale 0.5), visible Chrome, 47391 for the whole campaign,
 * Portly only. The C44 gate tooling is not modified. */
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
import { RENDER_METRICS, median, pageRenderTimeline, pageTimeline } from './frame-timeline.mjs';

const ROOT = resolve(import.meta.dirname, '../..'), PROJECT = `Flame ${basename(ROOT)}`, PORT = Number(process.env.C57_PORT ?? 5368);
const OUT = resolve(process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'artifacts/refonte/C57/field');
// Smoke runs may shrink the campaign; the defaults are the brief's protocol.
const RECIPES = (process.env.C57_RECIPES ?? 'bois,brasier').split(','), ROUNDS = Number(process.env.C57_ROUNDS ?? 5);
const INSTANTS = [8, 10, 12, 14, 16, 18], HELD = (process.env.C57_HELD ?? '12,16').split(',').map(Number), HOLD = 60, WINDOW = 600;
const ENGINES = ['tsl', 'wasm'], CELLS = ['tsl@tsl', 'wasm@tsl', 'tsl@wasm', 'wasm@wasm'], CHANNELS = ['fuel', 'heat', 'soot', 'reaction'];
const ARMS = ['tsl-live', 'wasm-live', ...HELD.flatMap(t => CELLS.map(c => `${c}-${t}`))];
const SERVER_CMD = 'node scripts/refonte/serve-engines.mjs';
const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024 }).trim();
const status = () => JSON.parse(command('portly', ['status', '--json']));
const servers = s => [...s.projects.flatMap(p => p.servers), ...(s.temporaryServers ?? [])];
const save = (path, data) => writeFile(path, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const conditions = () => ({ at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
  servers: servers(status()).filter(s => s.state === 'running').map(({ projectName, name, port, directory }) => ({ projectName, name, port, directory })) });
async function startServer() {
  const initial = status(), project = initial.projects.find(p => p.name === PROJECT);
  if (project) assert.equal(project.root, ROOT); else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
  const existing = project?.servers.find(s => s.name === 'field');
  if (existing) { assert.equal(existing.port, PORT); assert.equal(existing.command, SERVER_CMD); }
  else { command('portly', ['port', String(PORT), '--json']); command('portly', ['add-server', '--project', PROJECT, '--name', 'field', '--port', String(PORT), '--command', SERVER_CMD, '--json']); }
  if (existing?.state !== 'running') command('portly', ['start', `${PROJECT}/field`, '--json']);
  for (let i = 0; i < 60; i++) { const s = servers(status()).find(s => s.projectName === PROJECT && s.name === 'field'); if (s?.state === 'running' && s.healthy) return; await delay(500); }
  throw Error('Serveur field non sain.');
}

// RGBA16F little-endian → per-channel sums, non-zero voxels (|v| > 1e-4) and maxima.
const HALF = (() => { const t = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1;
  t[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); } return t; })();
function fieldStats(bytes) {
  const u16 = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), out = CHANNELS.map(() => ({ sum: 0, nonZero: 0, max: -Infinity }));
  for (let i = 0; i < u16.length; i++) { const v = HALF[u16[i]], c = out[i & 3]; if (!Number.isFinite(v)) throw Error('Valeur non finie dans le champ.'); c.sum += v; if (Math.abs(v) > 1e-4) c.nonZero++; if (v > c.max) c.max = v; }
  return Object.fromEntries(CHANNELS.map((n, i) => [n, out[i]]));
}
const occupied = bytes => { const f = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4); let n = 0; for (const v of f) if (v > 0.5) n++; return { occupied: n, cells: f.length }; };

function installCounters() {
  const counts = window.__C44_GPU__ = { devices: 0, maps: 0 };
  const request = GPUAdapter.prototype.requestDevice, map = GPUBuffer.prototype.mapAsync;
  GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); counts.devices++; return device; };
  GPUBuffer.prototype.mapAsync = function (...args) { counts.maps++; return map.apply(this, args); };
}
const identity = () => { const c = window.__FLAME_CORE__; return { engine: c?.engineId, preset: c?.presetId, tier: c?.gridTier, visible: !document.hidden, devices: window.__C44_GPU__?.devices, maps: window.__C44_GPU__?.maps }; };
// Page side: field exchange through base64, and a fixed number of paused frames at the native rAF pace.
async function readField() {
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384)); return btoa(s); };
  const { scalars, occupancy } = await window.__FLAME_TRACE__.readField();
  return { scalars: b64(scalars), occupancy: b64(occupancy), simulationTime: window.__FLAME_CORE__.simulationTime ?? null };
}
function restoreField({ scalars, simulationTime }) {
  const bytes = Uint8Array.from(atob(scalars), c => c.charCodeAt(0));
  window.__FLAME_TRACE__.restoreField(bytes, simulationTime);
}
function pausedFrames(count) {
  return new Promise((resolve, reject) => {
    const core = window.__FLAME_CORE__, frames = [];
    const timer = setTimeout(() => { off(); core.stop(); reject(new Error('Images tenues incomplètes.')); }, 120000);
    const off = core.onMetrics(m => {
      if (document.hidden) { clearTimeout(timer); off(); core.stop(); reject(new Error('Onglet masqué pendant les images tenues.')); return; }
      frames.push([m.substeps, m.simulationTime]);
      if (frames.length === count) { clearTimeout(timer); off(); core.stop(); resolve(frames); }
    });
    core.start();
  });
}

let report;
async function withPage({ engine, recipe, paused }, body) {
  const url = new URL('/core.html', `http://127.0.0.1:${PORT}`);
  for (const [k, v] of Object.entries({ engine, preset: recipe, tier: 'M', trace: 1, traceFreeze: 1, traceGpu: 1, traceRaySteps: 96, traceRenderScale: 0.5,
    traceMaxSubsteps: 1, traceDpr: 1, traceWidth: 1280, traceHeight: 900, ...(paused ? { tracePause: 1 } : {}) })) url.searchParams.set(k, String(v));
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
    const result = await body(page, url.href);
    assert.deepEqual(errors, []);
    return result;
  } finally { await context.close(); await rm(profile, { recursive: true, force: true }); }
}
// Up to three attempts for the transient guards already seen under load or Mac use (C50, C56);
// every failed attempt is recorded; anything else stops the campaign.
async function retry(label, run) {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); } catch (error) {
      if (attempt >= 3 || !/Horloge non déterministe|Onglet masqué|Images tenues incomplètes/.test(String(error))) throw error;
      report.retries.push({ label, attempt, error: String(error.message ?? error).split('\n')[0], at: new Date().toISOString(), load: os.loadavg() });
      console.log(`[C57] nouvelle tentative ${label} : ${String(error.message).split('\n')[0]}`);
    }
  }
}

// Phase A: one page per engine and pass; read at each instant with the clock stopped, outside any window.
async function fieldsPass(engine, recipe, pass) {
  return withPage({ engine, recipe, paused: false }, async page => {
    const rows = [];
    for (const t of INSTANTS) {
      const end = await page.evaluate(s => window.__RECIPES__.advance(s), t);
      assert.ok(Math.abs(end.simulationTime - t) < 1e-7 && end.visible, `Horloge : ${JSON.stringify(end)}`);
      const read = await page.evaluate(readField), scalars = Buffer.from(read.scalars, 'base64'), occupancy = Buffer.from(read.occupancy, 'base64');
      const row = { t, steps: end.steps, scalars: hash(scalars), bytes: scalars.length, occupancyHash: hash(occupancy), ...occupied(occupancy), stats: fieldStats(scalars) };
      if (pass === 1 && HELD.includes(t)) await save(join(OUT, 'fields', `${recipe}-${engine}-${t}.rgba16`), scalars);
      rows.push(row);
      console.log(`[C57] A ${recipe} ${engine} p${pass} ${t} s occupation ${row.occupied}/${row.cells} ${row.scalars.slice(0, 12)}`);
    }
    return rows;
  });
}

async function livePass(engine, recipe, rawPath) {
  return withPage({ engine, recipe, paused: false }, async (page, url) => {
    await page.evaluate(() => window.__RECIPES__.advance(8));
    await page.evaluate(() => window.__FLAME_TRACE__.reset());
    const end = await page.evaluate(() => window.__RECIPES__.advance(18));
    assert.equal(end.steps, 1080); assert.equal(end.visible, true);
    assert.equal((await page.evaluate(identity)).maps, 0);
    const { raw, conditions: traced } = await page.evaluate(async () => ({ raw: await window.__FLAME_TRACE__.snapshot(), conditions: window.__FLAME_TRACE__.conditions }));
    await save(rawPath, { raw, conditions: traced, url });
    admitTrace(raw, traced, engine, WINDOW);
    assert.ok(Math.abs(raw.frames[0].simulationTime - (8 + 1 / 60)) < 1e-7 && Math.abs(raw.frames.at(-1).simulationTime - 18) < 1e-7);
    raw.rafTimestampsMs = raw.frames.map(f => f.rafMs);
    const timeline = pageTimeline(raw.gpu);
    return { totalMs: summarize(raw).gpu.total.median, timeline, raymarchEnd: timeline.raymarchEnd, compositionEnd: timeline.compositionEnd };
  });
}
function admitHeld(raw, traced, engine, t) {
  assert.equal(traced.method, 'flame-core-window-gpu-trace-v2'); assert.equal(traced.engine, engine); assert.equal(raw.engine, engine);
  assert.equal(traced.gpuSupported, true); assert.equal(traced.bloomPasses, 'complete'); assert.equal(traced.paused, true);
  assert.equal(traced.restoredField?.simulationTime, t);
  assert.equal(raw.frames.length, WINDOW); assert.equal(raw.gpu.length, WINDOW); assert.equal(raw.droppedRecords, 0); assert.deepEqual(raw.errors, []);
  assert.equal(raw.readbacks.outsideSnapshot, 0); assert.ok(raw.readbacks.snapshot > 0);
  assert.ok(raw.frames.every(f => f.substeps === 0 && Math.abs(f.simulationTime - t) < 1e-7), 'Image tenue avec pas de simulation.');
  for (const sample of raw.gpu) {
    assert.ok(Number.isFinite(sample.totalMs) && sample.totalMs > 0);
    for (const [section, value] of Object.entries(sample.sections)) assert.equal(value.status, section === 'simulation' ? 'absent' : 'present', section);
  }
}
async function heldPass(engine, recipe, source, t, rawPath) {
  const file = join(OUT, 'fields', `${recipe}-${source}-${t}.rgba16`), bytes = await readFile(file), sha = hash(bytes);
  return withPage({ engine, recipe, paused: true }, async (page, url) => {
    await page.evaluate(() => window.__RECIPES__.advance(8));
    await page.evaluate(restoreField, { scalars: bytes.toString('base64'), simulationTime: t });
    const hold = await page.evaluate(pausedFrames, HOLD);
    assert.ok(hold.every(([s, time]) => s === 0 && Math.abs(time - t) < 1e-7), 'Maintien avec pas de simulation.');
    await page.evaluate(() => window.__FLAME_TRACE__.reset());
    await page.evaluate(pausedFrames, WINDOW);
    assert.equal((await page.evaluate(identity)).maps, 0);
    const { raw, conditions: traced } = await page.evaluate(async () => ({ raw: await window.__FLAME_TRACE__.snapshot(), conditions: window.__FLAME_TRACE__.conditions }));
    const control = await page.evaluate(readField), held = Buffer.from(control.scalars, 'base64'), occupancy = Buffer.from(control.occupancy, 'base64');
    await save(rawPath, { raw, conditions: traced, url, field: { file, sha256: sha }, control: { scalars: hash(held), occupancyHash: hash(occupancy), ...occupied(occupancy) } });
    admitHeld(raw, traced, engine, t);
    assert.equal(hash(held), sha, `Champ tenu modifié : ${engine}@${source} ${t} s`);
    const timeline = pageRenderTimeline(raw.gpu);
    return { totalMs: median(raw.gpu.map(g => g.totalMs)), timeline, raymarchEnd: timeline.raymarchEnd, compositionEnd: timeline.compositionEnd,
      field: sha, occupancy: { hash: hash(occupancy), ...occupied(occupancy) } };
  });
}

report = { schema: 1, kind: 'C57-field-occupancy-held-frames', recipes: RECIPES, rounds: ROUNDS, instants: INSTANTS, held: HELD, arms: ARMS,
  method: 'A: C37 clock, M, trace settings of C17; at each instant, clock stopped and no window open, explicit readback of RGBA16F scalars and dilated r32float occupancy; two passes per engine. B: same page, warm-up to 8 s, restored field and time, simulation paused (tracePause=1), 60 held frames then a 600-frame window at the native rAF pace; per page, median over frames of the union of pass intervals and of pass ends (origin: first pass start); live arms are the C56 protocol (wasm base). Arm order rotated each round; ratios per round, then median.',
  commit: command('git', ['rev-parse', 'HEAD']), dirty: command('git', ['status', '--porcelain']), machine: { cpu: os.cpus()[0]?.model, release: os.release(), shared: true },
  startedAt: new Date().toISOString(), errors: [], retries: [], fields: {}, rows: [] };
let release;
for (let i = 0; !release; i++) { try { release = await acquireCampaignLock('C57 field occupancy and held frames'); } catch (error) { if (i >= 1800) throw error; if (i % 60 === 0) console.log(error.message); await delay(1000); } }
try {
  await mkdir(join(OUT, 'fields'), { recursive: true });
  const competing = competingFlameServers(servers(status()), { root: ROOT, allowedPorts: [PORT, 5199] });
  if (competing.length) throw Error('Autre lot Flame actif : ' + competing.map(s => `${s.projectName}:${s.port}`).join(', '));
  report.wasm = hash(await readFile(join(ROOT, 'dist/assets', command('ls', ['dist/assets']).split('\n').find(n => n.endsWith('.wasm')))));
  report.before = conditions();
  await startServer();
  // Phase A.
  for (const recipe of RECIPES) {
    const passes = {};
    for (const pass of [1, 2]) for (const engine of pass === 1 ? ENGINES : [...ENGINES].reverse())
      (passes[engine] ??= {})[pass] = await retry(`A ${recipe} ${engine} ${pass}`, () => fieldsPass(engine, recipe, pass));
    report.fields[recipe] = { passes, deterministic: Object.fromEntries(ENGINES.map(e => [e, passes[e][1].every((r, i) => r.scalars === passes[e][2][i].scalars)])) };
    await save(join(OUT, 'fields.json'), report.fields);
  }
  // Phase B.
  for (const recipe of RECIPES) for (let round = 1; round <= ROUNDS; round++) {
    const shift = ((round - 1) * 3) % ARMS.length, order = [...ARMS.slice(shift), ...ARMS.slice(0, shift)];
    const row = { recipe, round, order, at: new Date().toISOString(), load: os.loadavg(), arms: {} };
    for (const arm of order) {
      const id = `${String(round).padStart(2, '0')}-${recipe}-${arm.replace('@', '-on-')}`, rawPath = join(OUT, `${id}.json`);
      if (arm.endsWith('-live')) row.arms[arm] = await retry(id, () => livePass(arm.split('-')[0], recipe, rawPath));
      else { const [cell, t] = arm.split('-'), [engine, source] = cell.split('@'); row.arms[arm] = await retry(id, () => heldPass(engine, recipe, source, Number(t), rawPath)); }
      console.log(`[C57] B ${id} union ${row.arms[arm].totalMs.toFixed(3)} ms, fin du raymarch ${row.arms[arm].raymarchEnd?.toFixed(3)} ms`);
    }
    report.rows.push(row); await save(join(OUT, 'rows.json'), report.rows);
  }
  const ratio = (rows, a, b) => { const q = rows.map(r => r.arms[a].totalMs / r.arms[b].totalMs); return { median: median(q), range: [Math.min(...q), Math.max(...q)] }; };
  report.summary = RECIPES.map(recipe => {
    const rows = report.rows.filter(r => r.recipe === recipe);
    const arms = Object.fromEntries(ARMS.map(arm => [arm, { totalMs: median(rows.map(r => r.arms[arm].totalMs)), raymarchEnd: median(rows.map(r => r.arms[arm].raymarchEnd)),
      compositionEnd: median(rows.map(r => r.arms[arm].compositionEnd)), ...(arm.endsWith('-live') ? { tail: median(rows.map(r => r.arms[arm].timeline.tail)) } : { occupancy: rows[0].arms[arm].occupancy }) }]));
    const ratios = { 'wasm-live / tsl-live': ratio(rows, 'wasm-live', 'tsl-live') };
    for (const t of HELD) Object.assign(ratios, {
      [`wasm@tsl / tsl@tsl (${t} s)`]: ratio(rows, `wasm@tsl-${t}`, `tsl@tsl-${t}`), [`wasm@wasm / tsl@wasm (${t} s)`]: ratio(rows, `wasm@wasm-${t}`, `tsl@wasm-${t}`),
      [`tsl@wasm / tsl@tsl (${t} s)`]: ratio(rows, `tsl@wasm-${t}`, `tsl@tsl-${t}`), [`wasm@wasm / wasm@tsl (${t} s)`]: ratio(rows, `wasm@wasm-${t}`, `wasm@tsl-${t}`) });
    return { recipe, rounds: rows.length, arms, ratios };
  });
  report.complete = true;
} catch (error) { report.errors.push(String(error.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (servers(status()).some(s => s.projectName === PROJECT && s.name === 'field' && s.state === 'running')) command('portly', ['stop', `${PROJECT}/field`, '--json']); } catch (error) { report.errors.push(String(error)); }
  report.after = (() => { try { return conditions(); } catch { return null; } })(); report.finishedAt = new Date().toISOString();
  await mkdir(OUT, { recursive: true }); await save(join(OUT, 'campaign.json'), report);
  const f = v => v == null ? '—' : v.toFixed(3);
  let md = `# C57 — occupation du champ et image complète sur champ restauré\n\n${report.startedAt} → ${report.finishedAt}. Commit ${report.commit}. Chrome ${report.browser}. wasm ${report.wasm?.slice(0, 12)}. Nouvelles tentatives : ${report.retries.length}.\n`;
  for (const [recipe, a] of Object.entries(report.fields)) {
    md += `\n## Phase A — ${recipe} (déterminisme : ${ENGINES.map(e => `${e} ${a.deterministic[e]}`).join(', ')})\n\n| t (s) | occupation TSL | occupation wasm | suie wasm/TSL | chaleur wasm/TSL | voxels suie TSL / wasm |\n| ---: | ---: | ---: | ---: | ---: | --- |\n`;
    md += INSTANTS.map((t, i) => { const T = a.passes.tsl[1][i], W = a.passes.wasm[1][i];
      return `| ${t} | ${T.occupied}/${T.cells} | ${W.occupied}/${W.cells} | ${f(W.stats.soot.sum / T.stats.soot.sum)} | ${f(W.stats.heat.sum / T.stats.heat.sum)} | ${T.stats.soot.nonZero} / ${W.stats.soot.nonZero} |`; }).join('\n') + '\n';
  }
  for (const s of report.summary ?? []) {
    md += `\n## Phase B — ${s.recipe} (${s.rounds} tours)\n\nMédiane des médianes de page, ms. Bras tenus : origine au premier début de passe ; bras vivants : fin de simulation.\n\n| Bras | union | fin du raymarch | fin de composition | occupation |\n| --- | ---: | ---: | ---: | ---: |\n`;
    md += ARMS.map(arm => { const v = s.arms[arm]; return `| ${arm} | ${f(v.totalMs)} | ${f(v.raymarchEnd)} | ${f(v.compositionEnd)} | ${v.occupancy ? `${v.occupancy.occupied}/${v.occupancy.cells}` : '—'} |`; }).join('\n');
    md += `\n\n| Ratio apparié de l'union | médiane | étendue |\n| --- | ---: | --- |\n` + Object.entries(s.ratios).map(([n, v]) => `| ${n} | ${f(v.median)} | ${v.range.map(f).join('–')} |`).join('\n') + '\n';
  }
  await save(join(OUT, 'summary.md'), md);
  release?.();
  console.log(`[C57] complete=${report.complete === true} ${OUT}`);
}
