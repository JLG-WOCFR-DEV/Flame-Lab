/** C130/C131 — three arms of Bois M on one Mac, one protocol.
 *  native : GPUI shell + frozen flame-core (crates/flame-shell-gpui), sibling CAMetalLayer;
 *  wasm   : core.html?engine=wasm (same Rust core, WebGPU in Chrome);
 *  tsl    : core.html?engine=tsl with the TSL-only additions neutralized (see C131.md).
 * Sessions alternate arm order per round, each one under the GPU campaign lock 47391:
 * warm-up, 60 s cadence window on the production path, then a separate 600-frame GPU trace.
 * Browser: headless Chrome only. Native: launched without activation, never key window.
 * Usage: node scripts/refonte/c131-campaign.mjs [--rounds=3] [--arms=native,wasm,tsl] [--out=dir]
 *        [--seconds=60] [--warmup=10] [--visual] */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import os from 'node:os';
import { basename, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { summarize } from './trace-analysis.mjs';

const ROOT = resolve(import.meta.dirname, '../..'), PROJECT = `Flame ${basename(ROOT)}`;
const arg = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const PORT = Number(process.env.C131_PORT ?? 5531);
const OUT = resolve(arg('out', `artifacts/refonte/C131/campaign-${new Date().toISOString().replace(/[:.]/g, '-')}`));
const ROUNDS = Number(arg('rounds', 3)), SECONDS = Number(arg('seconds', 60)), WARMUP = Number(arg('warmup', 10));
const ARMS = arg('arms', 'native,wasm,tsl').split(',');
const TRACE_FRAMES = 600, RAY_STEPS = Number(arg('ray-steps', 96)), RENDER_SCALE = Number(arg('render-scale', 0.5));
const BIN = resolve(ROOT, process.env.C131_BIN ?? 'target/flame/shell-gpui/release/flame-shell-gpui');
const SERVER_CMD = 'node scripts/refonte/c131-serve.mjs';
// Native window: bottom-right corner of the 2560×1440 main display, floating level, never key.
const NATIVE_ENV = { C131_WINDOW_ORIGIN: process.env.C131_WINDOW_ORIGIN ?? '1272,500', ...(process.env.C131_NO_FLOAT ? {} : { C131_FLOAT: '1' }) };

const command = (file, args, timeout = 30000) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024 }).trim();
const status = () => JSON.parse(command('portly', ['status', '--json']));
const servers = s => [...s.projects.flatMap(p => p.servers), ...(s.temporaryServers ?? [])];
const save = (path, data) => writeFile(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
/** Nearest-rank percentiles, median averaging the two central values (the native bench's convention). */
export function stats(values) {
  const v = values.filter(Number.isFinite).toSorted((a, b) => a - b), n = v.length;
  if (!n) return { samples: 0 };
  const rank = p => v[Math.min(n, Math.max(1, Math.ceil(n * p))) - 1];
  return { samples: n, median: n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2, p95: rank(0.95), p99: rank(0.99),
    min: v[0], max: v[n - 1], mean: v.reduce((s, x) => s + x, 0) / n };
}
const cputime = t => { // [[dd-]hh:]mm:ss.cc
  const [d, rest] = t.includes('-') ? t.split('-') : ['0', t];
  return rest.split(':').map(Number).reduce((s, x) => s * 60 + x, 0) * 1000 + Number(d) * 86400000;
};
/** CPU (ms) and RSS (bytes) of a process tree, from one `ps` call. */
function tree(root) {
  const rows = command('ps', ['-A', '-o', 'pid=,ppid=,rss=,time=']).split('\n').map(l => l.trim().split(/\s+/))
    .map(([pid, ppid, rss, time]) => ({ pid: +pid, ppid: +ppid, rss: +rss * 1024, cpu: cputime(time) }));
  const ids = new Set([root]);
  for (let grew = true; grew;) { grew = false; for (const r of rows) if (!ids.has(r.pid) && ids.has(r.ppid)) { ids.add(r.pid); grew = true; } }
  const mine = rows.filter(r => ids.has(r.pid));
  return { processes: mine.length, rssBytes: mine.reduce((s, r) => s + r.rss, 0), cpuMs: mine.reduce((s, r) => s + r.cpu, 0) };
}
const conditions = () => ({ at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
  compilers: (() => { try { return command('pgrep', ['-l', '-x', 'rustc']).split('\n').length; } catch { return 0; } })(),
  frontmost: (() => { try { return command('sh', ['-c', 'lsappinfo info -only name `lsappinfo front`']); } catch (e) { return String(e.message); } })() });
/** Session lock and display sleep: a locked session occludes the native window (GPUI then stops drawing). */
const SCREEN_SWIFT = `import CoreGraphics
if let d = CGSessionCopyCurrentDictionary() as? [String: Any] { print("locked=\\(d["CGSSessionScreenIsLocked"] ?? 0)") }
print("displayAsleep=\\(CGDisplayIsAsleep(CGMainDisplayID()))")`;
async function screenLocked() {
  const file = join(OUT, 'screen-check.swift');
  await writeFile(file, SCREEN_SWIFT);
  try { return command('swift', [file], 60000).replace('\n', ' '); } catch (e) { return 'unknown: ' + e.message.split('\n')[0]; }
}

async function startServer() {
  const initial = status(), project = initial.projects.find(p => p.name === PROJECT);
  if (project) assert.equal(project.root, ROOT); else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
  const existing = (project?.servers ?? []).find(s => s.name === 'c131');
  if (existing) { assert.equal(existing.port, PORT); assert.equal(existing.command, SERVER_CMD); }
  else { command('portly', ['port', String(PORT), '--json']); command('portly', ['add-server', '--project', PROJECT, '--name', 'c131', '--port', String(PORT), '--command', SERVER_CMD, '--json']); }
  if (existing?.state !== 'running') command('portly', ['start', `${PROJECT}/c131`, '--json']);
  for (let i = 0; i < 120; i++) { const s = servers(status()).find(s => s.projectName === PROJECT && s.name === 'c131'); if (s?.state === 'running' && s.healthy) return; await delay(500); }
  throw Error('Serveur c131 non sain.');
}

async function nativeSession(file) {
  const launch = Date.now(), before = conditions();
  const child = spawn(BIN, [], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...NATIVE_ENV,
    C131_REPORT: file, C131_LAUNCH_EPOCH_MS: String(launch), C131_WARMUP: String(WARMUP), C131_SECONDS: String(SECONDS),
    C131_TRACE_FRAMES: String(TRACE_FRAMES), FLAME_GPU_LOCK_HELD: '1' } });
  let log = '';
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const rss = [], frontmost = [];
  const sampler = setInterval(() => { try { rss.push(tree(child.pid).rssBytes); } catch { /* exited */ } }, 1000);
  const fronts = setInterval(() => frontmost.push(conditions().frontmost.split('\n')[0]), 10000);
  const limit = (WARMUP + SECONDS) * 1000 + 90000;
  const exit = await new Promise(res => {
    const timer = setTimeout(() => { child.kill('SIGTERM'); res({ code: null, signal: 'timeout' }); }, limit);
    child.on('exit', (code, signal) => { clearTimeout(timer); res({ code, signal }); });
  });
  clearInterval(sampler); clearInterval(fronts);
  const report = exit.code === 0 ? JSON.parse(await readFile(file, 'utf8')) : null;
  const result = { arm: 'native', exit, before, after: conditions(), log: log.slice(-4000), rssSampledMaxBytes: Math.max(0, ...rss), frontmostSamples: frontmost,
    binaryBytes: (await stat(BIN)).size, report };
  await save(file.replace(/\.json$/, '.session.json'), result);
  return result;
}

/** Offscreen landmark (no window, no presentation): the C41/C43 bench on the same core,
 * one image in flight, a step per image; per-frame union of its 19 volume sections (scene pass not timed). */
async function offscreenSession(file) {
  const before = conditions(), dir = file.replace(/\.json$/, '');
  const exe = resolve(ROOT, 'target/flame/native/release/flame-bench');
  const out = execFileSync(exe, ['--recipe', 'bois', '--tier', 'M', '--single-in-flight', '--no-image', '--warmup', '600', '--frames', '600', '--out', dir],
    { cwd: ROOT, encoding: 'utf8', timeout: 300000, env: { ...process.env, FLAME_GPU_LOCK_HELD: '1' } });
  const data = JSON.parse(await readFile(join(dir, 'measurements.json'), 'utf8'));
  const union = ranges => { let end = 0n, total = 0n; for (const [a, b] of ranges.toSorted((x, y) => x[0] < y[0] ? -1 : 1)) {
    if (a === 0n || b < a) throw Error('Timestamp invalide'); if (b > end) { total += b - (a > end ? a : end); end = b; } } return Number(total) * data.timestampPeriodNs / 1e6; };
  const totals = Array.from({ length: data.frames }, (_, f) => union(data.sections.map((_, s) =>
    data.ticks.slice(f * data.timestampStride + s * 2, f * data.timestampStride + s * 2 + 2).map(BigInt))));
  const result = { arm: 'offscreen', before, after: conditions(), log: out.trim(), gpuUnionMs: stats(totals), wallMs: data.wallMs, frames: data.frames,
    method: 'flame-bench --single-in-flight: 600 warm-up + 600 frames, one step per frame, wait after each; union of 19 volume sections, scene pass not timed' };
  await save(file, result);
  return result;
}

/** Browser-side observer, serialized by Playwright: first frame carrying a step, then windows. */
function installObserver() {
  const o = window.__C131__ = { firstCoreMs: null, firstStepMs: null, frames: null };
  const attach = () => {
    const core = window.__FLAME_CORE__;
    if (!core?.onMetrics) return requestAnimationFrame(attach);
    o.firstCoreMs ??= performance.now();
    core.onMetrics(m => {
      if (o.firstStepMs === null && m.simulationTime > 0) o.firstStepMs = performance.now();
      o.frames?.push([Number(document.timeline.currentTime), m.simulationTime, m.substeps, m.droppedSeconds]);
    });
  };
  attach();
}

async function browserSession(arm, file, visual) {
  const before = conditions(), launch = Date.now();
  // Developer features: unquantized timestamps (as the C83 render budget).
  const server = await chromium.launchServer({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features'] });
  const browser = await chromium.connect(server.wsEndpoint());
  const pid = server.process().pid;
  const rss = [];
  const sampler = setInterval(() => { try { rss.push(tree(pid).rssBytes); } catch { /* closing */ } }, 1000);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript(installObserver);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico')) errors.push(m.text()); });
    const url = new URL('/core.html', `http://127.0.0.1:${PORT}`);
    for (const [k, v] of Object.entries({ engine: arm, preset: 'bois', tier: 'M', fireLight: 'point', trace: 1, traceFreeze: 1, traceGpu: 1,
      traceRaySteps: RAY_STEPS, traceRenderScale: RENDER_SCALE, traceMaxSubsteps: 2, traceDpr: 1, traceWidth: 1280, traceHeight: 900 })) url.searchParams.set(k, String(v));
    const navigation = Date.now();
    await page.goto(url.href);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__ && window.__C131__.firstStepMs !== null, null, { timeout: 120000 });
    const startup = await page.evaluate(() => ({ timeOrigin: performance.timeOrigin, firstCoreMs: window.__C131__.firstCoreMs, firstStepMs: window.__C131__.firstStepMs }));
    // Historical image: the TSL-only additions of C75–C125 are switched off (C131.md, protocol C130).
    const neutral = await page.evaluate(async ({ arm, raySteps, renderScale }) => {
      const core = window.__FLAME_CORE__;
      if (arm === 'tsl') {
        const { PRESETS } = await import('/src/core/presets.ts');
        const bois = PRESETS.find(p => p.id === 'bois');
        delete bois.embers; // C77: no switch exists; the recipe object is rebuilt without embers.
        core.setPreset('bois');
        if (core.fireLightModel !== 'point') core.setFireLightModel('point');
        core.setRenderParams({ fireGlow: 0, edgeFade: 0, sharpen: 0 });
      }
      core.setRenderParams({ raySteps, renderScale });
      core.resetSimulation();
      return { engine: core.engineId, preset: core.presetId, tier: core.gridTier, renderParams: structuredClone(core.renderParams),
        quality: structuredClone(core.quality), camera: core.getCameraPose(), embers: arm === 'tsl' ? Boolean(core.embers) : null,
        fireLightModel: core.fireLightModel ?? null, conditions: window.__FLAME_TRACE__.conditions };
    }, { arm, raySteps: RAY_STEPS, renderScale: RENDER_SCALE });
    await delay(WARMUP * 1000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    await page.evaluate(() => { window.__C131__.frames = []; });
    const m0 = await metric(), t0 = tree(pid), rss0 = rss.length;
    await delay(SECONDS * 1000);
    const frames = await page.evaluate(() => { const f = window.__C131__.frames; window.__C131__.frames = null; return f; });
    const m1 = await metric(), t1 = tree(pid), windowRss = rss.slice(rss0);
    // Separate GPU window: timestamps on every pass, read once by snapshot().
    await page.evaluate(() => window.__FLAME_TRACE__.reset());
    await delay(TRACE_FRAMES / 60 * 1000 + 2000);
    const raw = await page.evaluate(() => window.__FLAME_TRACE__.snapshot());
    raw.frames = raw.frames.slice(0, TRACE_FRAMES);
    raw.rafTimestampsMs = raw.frames.map(f => f.rafMs);
    raw.gpu = raw.gpu.filter(s => s.rafMs <= raw.rafTimestampsMs.at(-1));
    const trace = summarize(raw);
    const after = await page.evaluate(() => ({ renderParams: structuredClone(window.__FLAME_CORE__.renderParams), visible: !document.hidden }));
    if (visual) await page.screenshot({ path: file.replace(/\.json$/, '.png') });
    const intervals = frames.slice(1).map((f, i) => f[0] - frames[i][0]);
    const wall = (frames.at(-1)[0] - frames[0][0]) / 1000;
    const steps = Math.round((frames.at(-1)[1] - frames[0][1]) * 60);
    const cadenceFrames = intervals.length;
    const result = { arm, url: url.href, browser: browser.version(), before, after: conditions(), errors, neutral, afterParams: after,
      startup: { launchEpochMs: launch, navigationEpochMs: navigation, timeOriginEpochMs: startup.timeOrigin,
        launchToFirstStepMs: startup.timeOrigin + startup.firstStepMs - launch, navigationToFirstStepMs: startup.timeOrigin + startup.firstStepMs - navigation,
        timeOriginToFirstStepMs: startup.firstStepMs, timeOriginToCoreMs: startup.firstCoreMs },
      cadence: { wallSeconds: wall, frames: cadenceFrames, fps: cadenceFrames / wall, intervalMs: stats(intervals),
        framesOver33_3Ms: intervals.filter(v => v > 1000 / 30).length, framesOver25Ms: intervals.filter(v => v > 25).length, framesOver20Ms: intervals.filter(v => v > 20).length,
        simulation: { steps, expectedSteps: wall * 60, ratio: steps / (wall * 60), debtSeconds: wall - steps / 60,
          droppedSeconds: frames.at(-1)[3] - frames[0][3], framesBySteps: [0, 1, 2].map(n => frames.slice(1).filter(f => f[2] === n).length) },
        rendererTaskMsPerFrame: (m1.TaskDuration - m0.TaskDuration) * 1000 / cadenceFrames,
        rendererScriptMsPerFrame: (m1.ScriptDuration - m0.ScriptDuration) * 1000 / cadenceFrames,
        browserTreeCpuMsPerFrame: (t1.cpuMs - t0.cpuMs) / cadenceFrames, browserTreeCpuCores: (t1.cpuMs - t0.cpuMs) / 1000 / wall,
        browserProcesses: t1.processes, rssMaxBytes: Math.max(0, ...windowRss), rssEndBytes: t1.rssBytes },
      trace: { frames: raw.frames.length, gpuSamples: raw.gpu.length, errors: raw.errors, droppedRecords: raw.droppedRecords, readbacks: raw.readbacks,
        gpuUnionMs: trace.gpu?.total ?? null, sections: trace.gpu?.sections ?? null, callbackCpuMs: trace.cpu, rafMs: trace.raf, substeps: trace.substeps },
      rawIntervalMs: intervals };
    await save(file, result);
    return result;
  } finally { clearInterval(sampler); await browser.close().catch(() => {}); await server.close(); }
}

/** Visual landmark only, never compared in cadence: the Bois shipped today (studio defaults). */
async function studioReference(file) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })).newPage();
    await page.goto(`http://127.0.0.1:${PORT}/?preset=bois&tier=M`);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning, null, { timeout: 120000 });
    await delay(10000);
    const state = await page.evaluate(() => ({ renderParams: structuredClone(window.__FLAME_CORE__.renderParams), quality: structuredClone(window.__FLAME_CORE__.quality),
      fireLightModel: window.__FLAME_CORE__.fireLightModel, embers: Boolean(window.__FLAME_CORE__.embers), profile: window.__FLAME_CORE__.renderProfile }));
    await page.screenshot({ path: file.replace(/\.json$/, '.png') });
    await save(file, { kind: 'C131-studio-reference', url: page.url(), browser: browser.version(), state });
  } finally { await browser.close(); }
}

async function lock(label) {
  for (let i = 0; ; i++) {
    try { return await acquireCampaignLock(label); } catch (error) { if (i % 60 === 0) console.log(`[C131] ${error.message}`); if (i > 7200) throw error; await delay(1000); }
  }
}
const perturbed = r => {
  const reasons = [];
  for (const c of [r.before, r.after]) { if (c.load[0] > 8) reasons.push(`charge ${c.load[0].toFixed(2)}`); if (c.compilers) reasons.push(`${c.compilers} rustc actifs`); }
  if (r.arm === 'native') {
    if (!r.report) reasons.push(`sortie ${JSON.stringify(r.exit)}`);
    else if (r.report.blocked) reasons.push(`bloqué : ${r.report.blocked}`);
    else { const c = r.report.cadence; if (c.input_events) reasons.push('entrées pendant la fenêtre'); if (c.app_active_frames) reasons.push('application active');
      if (r.report.info.device_lost || r.report.info.uncaptured_errors) reasons.push('perte/erreur GPU');
      // A skipped acquisition shortens the next callback interval below the presented one: the p95 would lie.
      for (const [status, count] of Object.entries(r.report.info.surface_skip_status ?? {})) if (count > 0) reasons.push(`surface ${status} ×${count}`); }
  } else if (r.errors?.length) reasons.push('erreurs page');
  return reasons;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(OUT, { recursive: true });
  const summary = { schema: 1, kind: 'C131-three-arms', arms: ARMS, rounds: ROUNDS, warmupSeconds: WARMUP, cadenceSeconds: SECONDS, traceFrames: TRACE_FRAMES,
    raySteps: RAY_STEPS, renderScale: RENDER_SCALE, commit: command('git', ['rev-parse', 'HEAD']), dirty: command('git', ['status', '--porcelain']),
    machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, release: os.release(), totalMemory: os.totalmem(), shared: true },
    screen: await screenLocked(), nativeEnv: NATIVE_ENV, startedAt: new Date().toISOString(), sessions: [] };
  const BROWSER = ARMS.some(a => a === 'wasm' || a === 'tsl');
  if (BROWSER) {
    const competing = competingFlameServers(servers(status()), { root: ROOT, allowedPorts: [PORT, 5199] });
    if (competing.length) console.log('[C131] autres serveurs Flame actifs : ' + competing.map(s => `${s.projectName}:${s.port}`).join(', '));
    await startServer();
  }
  try {
    if (process.argv.includes('--reference')) {
      const release = await lock('C131 studio reference');
      try { await studioReference(join(OUT, 'studio-bois-reference.json')); } finally { release(); }
    }
    for (let round = 1; round <= ROUNDS; round++) {
      const order = round % 2 ? ARMS : ARMS.toReversed();
      for (const arm of order) {
        for (let attempt = 1; attempt <= 3; attempt++) {
          const release = await lock(`C131 ${arm} r${round}`);
          let result;
          try {
            const file = join(OUT, `${arm}-r${round}-a${attempt}.json`);
            result = arm === 'native' ? await nativeSession(file) : arm === 'offscreen' ? await offscreenSession(file)
              : await browserSession(arm, file, round === 1 && process.argv.includes('--visual'));
          } catch (error) { result = { arm, error: String(error.stack ?? error), before: conditions(), after: conditions() }; }
          finally { release(); }
          const reasons = result.error ? ['exception'] : perturbed(result);
          const row = { arm, round, attempt, perturbed: reasons, error: result.error ?? null,
            fps: result.cadence?.fps ?? result.report?.cadence?.fps, p95: result.cadence?.intervalMs?.p95 ?? result.report?.cadence?.interval_ms?.p95,
            gpu: result.trace?.gpuUnionMs?.median ?? result.report?.trace?.union_ms?.median ?? result.gpuUnionMs?.median, load: [result.before?.load?.[0], result.after?.load?.[0]] };
          summary.sessions.push(row);
          console.log(`[C131] ${JSON.stringify(row)}`);
          await save(join(OUT, 'summary.json'), summary);
          if (!reasons.length || result.report?.blocked) break; // a blocked window does not unblock by retrying
          await delay(20000);
        }
      }
    }
  } finally {
    summary.endedAt = new Date().toISOString();
    await save(join(OUT, 'summary.json'), summary);
    if (BROWSER && !process.env.C131_KEEP_SERVER) command('portly', ['stop', `${PROJECT}/c131`, '--json']);
  }
}
