#!/usr/bin/env node
/** C28. Sequential headed browsers; CPU observations and compositor captures only. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { withCampaignScope, campaignLaunchOptions, withScreencast, createCaptureWrites } from './campaign-scope.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';
import { PRESETS, VIEWPORT, CAPTURE_CSS, analyzeImages, json, verdict } from './browser-qualification-analysis.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://localhost:5228' }, out: { type: 'string' },
  browsers: { type: 'string', default: 'edge,firefox,firefox-installed,webkit' },
  'no-webgpu': { type: 'boolean', default: true },
  'launch-timeout': { type: 'string', default: '60000' },
  'pixel-only': { type: 'boolean', default: false },
  'negative-only': { type: 'boolean', default: false },
} });
const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 20000, maxBuffer: 8 * 1024 * 1024 }).trim();
const optional = (file, args) => { try { return command(file, args); } catch (e) { return { error: e.message }; } };
const servers = (s) => [...s.projects.flatMap((p) => p.servers), ...(s.temporaryServers ?? [])];
function conditions(port) {
  const portly = JSON.parse(command('portly', ['status', '--json']));
  const active = servers(portly).filter((s) => s.state === 'running');
  assert.deepEqual(competingFlameServers(active, { root: ROOT, allowedPorts: [port, 5199] }), [], 'Autre lot Flame actif.');
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemoryBytes: os.freemem(),
    servers: active.map(({ projectName, directory, command, pid, port, healthy }) => ({ projectName, directory, command, pid, port, healthy })),
    processes: optional('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: optional('pmset', ['-g', 'therm']) };
}
async function hashes(path) {
  const out = {};
  async function visit(dir) {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = join(dir, e.name);
      if (e.isDirectory()) await visit(f);
      else out[relative(ROOT, f)] = createHash('sha256').update(await readFile(f)).digest('hex');
    }
  }
  await visit(path); return out;
}
function initObserver() {
  window.__C28__ = { timeOrigin: performance.timeOrigin, firstRafMs: null,
    visibility: [{ atMs: performance.now(), state: document.visibilityState }], phases: [] };
  requestAnimationFrame((t) => { window.__C28__.firstRafMs = t; });
  document.addEventListener('visibilitychange', () => window.__C28__.visibility.push({ atMs: performance.now(), state: document.visibilityState }));
  let last;
  new MutationObserver(() => {
    const phase = document.querySelector('.studio')?.dataset.phase;
    if (phase && phase !== last) { window.__C28__.phases.push({ phase, atMs: performance.now() }); last = phase; }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-phase'] });
}
function snapshot() {
  const c = window.__FLAME_CORE__, canvas = document.querySelector('#flame-viewport');
  return { atMs: performance.now(), phase: document.querySelector('.studio')?.dataset.phase,
    message: document.querySelector('.scene-status')?.innerText, body: document.body.innerText,
    observer: window.__C28__, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    visibility: document.visibilityState, focused: document.hasFocus(), userAgent: navigator.userAgent, secureContext: isSecureContext,
    canvas: canvas && { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
    core: c && { preset: c.presetId, tier: c.gridTier, running: c.isRunning, paused: c.isPaused,
      quality: structuredClone(c.quality), renderParams: structuredClone(c.renderParams),
      startupTimings: c.startupTimings, startupPreparationMs: c.startupPreparationMs },
    previews: [...document.querySelectorAll('[data-flame-preview]')].map((p) => getComputedStyle(p).visibility),
    entries: performance.getEntries().filter((e) => ['mark', 'measure', 'navigation', 'paint'].includes(e.entryType)).map((e) => e.toJSON()) };
}
async function probe(page) {
  return page.evaluate(async () => {
    const present = 'gpu' in navigator;
    if (!present) return { present, adapter: false };
    try {
      const adapter = await Promise.race([navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('requestAdapter timeout (5 s)')), 5000))]);
      const info = adapter?.info;
      return { present, adapter: Boolean(adapter), info: info && Object.fromEntries(['vendor', 'architecture', 'device', 'description', 'isFallbackAdapter'].map((k) => [k, info[k]])),
        features: adapter && [...adapter.features], limits: adapter && { maxStorageTexturesPerShaderStage: adapter.limits.maxStorageTexturesPerShaderStage, maxTextureDimension3D: adapter.limits.maxTextureDimension3D } };
    } catch (e) { return { present, adapter: false, error: String(e) }; }
  });
}
function logPage(page) {
  const errors = [], console = [];
  page.on('pageerror', (e) => errors.push({ message: e.message, stack: e.stack }));
  page.on('console', (e) => { if (['error', 'warning'].includes(e.type())) console.push({ type: e.type(), text: e.text(), location: e.location() }); });
  page.on('crash', () => errors.push({ message: 'Page crashed' }));
  return { errors, console };
}
async function atTime(page, target) {
  const now = await page.evaluate(() => performance.now());
  await page.waitForTimeout(Math.max(0, target - now));
}
async function screenshot(page, path) {
  const beforeMs = await page.evaluate(() => performance.now());
  await page.screenshot({ path, timeout: 15000 });
  return { beforeMs, afterMs: await page.evaluate(() => performance.now()) };
}
async function capturePixel(context, preset, directory, cdpAvailable) {
  return withCampaignScope(async (resources) => {
    await mkdir(join(directory, 'frames'), { recursive: true });
    const page = await resources.acquire('capture page', () => context.newPage(), (page) => page.close()), logs = logPage(page), frames = [], writes = createCaptureWrites();
    // Some WebKit navigations show the preview before addStyleTag's round-trip.
    // Install the same CSS as soon as <head> exists, before app scripts can paint.
    await page.addInitScript((css) => {
      const inject = () => {
        if (!document.head) return false;
        const style = document.createElement('style'); style.textContent = css;
        document.head.append(style); window.__C28_STYLE_MS__ = performance.now(); return true;
      };
      if (!inject()) {
        const observer = new MutationObserver(() => { if (inject()) observer.disconnect(); });
        observer.observe(document, { childList: true, subtree: true });
      }
    }, CAPTURE_CSS);
    await page.bringToFront();
    let cdp, captureError;
    if (cdpAvailable) {
      cdp = await resources.acquire('page CDP', () => context.newCDPSession(page), (session) => session.detach());
    }
    const onFrame = ({ data, metadata, sessionId }) => {
      writes.add(cdp.send('Page.screencastFrameAck', { sessionId }).catch((e) => { captureError = e.message; }));
      const file = `frames/${String(frames.length).padStart(5, '0')}.png`;
      frames.push({ file, metadata }); writes.add(writeFile(join(directory, file), Buffer.from(data, 'base64')));
    };
    const collect = async () => {
      const url = new URL(`/?preset=${preset}&tier=M&measure=1`, values['base-url']);
      await page.goto(url.href, { waitUntil: 'commit', timeout: 30000 });
      await page.waitForFunction(() => document.head, null, { polling: 1 });
      await page.addStyleTag({ content: CAPTURE_CSS });
      const styleInjectedMs = await page.evaluate(() => window.__C28_STYLE_MS__ ?? performance.now());
      if (cdp) await atTime(page, 11000);
      else {
        // No screencast protocol in Playwright Firefox/WebKit. Sequential PNGs,
        // nominal 100 ms spacing; retain actual before/after bounds of each call.
        let target = styleInjectedMs;
        while (target < 11000) {
          await atTime(page, target);
          const file = `frames/${String(frames.length).padStart(5, '0')}.png`;
          const times = await screenshot(page, join(directory, file));
          frames.push({ file, ...times, navigationMs: (times.beforeMs + times.afterMs) / 2 });
          target = Math.max(target + 100, times.afterMs);
        }
      }
      return styleInjectedMs;
    };
    const method = cdp ? 'C22-CDP-screencast' : 'C22-mask-spaced-screenshots-100ms';
    const styleInjectedMs = cdp ? await withScreencast(cdp, onFrame, () => writes.flush(), collect) : await collect();
    if (cdp) await resources.release(cdp);
    const raw = { ...await page.evaluate(snapshot), ...logs, url: page.url(), preset, styleInjectedMs, captureError, method, frames };
    if (cdpAvailable) for (const frame of frames) frame.navigationMs = frame.metadata.timestamp * 1000 - raw.observer.timeOrigin;
    await writeFile(join(directory, 'raw.json'), json(raw));
    const analysis = await analyzeImages(directory, raw);
    await writeFile(join(directory, 'analysis.json'), json(analysis));
    return analysis;
  });
}
const OPTIONS = { headless: false, timeout: Number(values['launch-timeout']) };
assert.ok(Number.isFinite(OPTIONS.timeout) && OPTIONS.timeout >= 15000 && OPTIONS.timeout <= 120000);
const CONFIGS = {
  edge: { type: chromium, launch: { ...OPTIONS, channel: 'msedge', args: ['--window-position=0,0'],
    ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] } },
  firefox: { type: firefox, launch: OPTIONS },
  'firefox-installed': { type: firefox, launch: { ...OPTIONS, executablePath: '/Applications/Firefox.app/Contents/MacOS/firefox' } },
  webkit: { type: webkit, launch: OPTIONS },
};
async function runBrowser(id, out) {
  return withCampaignScope(async (resources) => {
    const config = CONFIGS[id], result = { id, launchOptions: config.launch, runs: [] };
    if (id === 'firefox-installed') result.installedVersion = optional('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', '/Applications/Firefox.app/Contents/Info.plist']);
    let browser;
    try { browser = await resources.acquire('browser', () => config.type.launch(campaignLaunchOptions(config.launch)), (browser) => browser.close()); }
    catch (e) { result.launchError = e.message; result.verdict = verdict(result); return result; }
    result.version = browser.version();
    if (id === 'edge') {
      const cdp = await resources.acquire('browser CDP', () => browser.newBrowserCDPSession(), (session) => session.detach());
      result.gpuSystem = (await cdp.send('SystemInfo.getInfo')).gpu;
      await resources.release(cdp);
    }
    for (const preset of PRESETS) {
      resources.check();
      await withCampaignScope(async (resources) => {
        const dir = join(out, id, preset); await mkdir(dir, { recursive: true });
        const context = await resources.acquire('browser context', () => browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' }), (context) => context.close());
        await context.addInitScript(initObserver);
        try {
          const page = await resources.acquire('page', () => context.newPage(), (page) => page.close()), logs = logPage(page);
          await page.bringToFront();
          await page.goto(new URL(`/?preset=${preset}&tier=M&measure=1`, values['base-url']).href, { waitUntil: 'commit' });
          const shot = await (async () => { await atTime(page, 8000); return screenshot(page, join(dir, 'studio-8s.png')); })();
          const run = { preset, screenshot8s: shot, studioAt8s: await page.evaluate(snapshot), ...logs };
          // Failure is a browser result, not a timeout falsely reported as FPS.
          try { await page.waitForFunction(() => ['ready', 'error'].includes(document.querySelector('.studio')?.dataset.phase), null, { timeout: 45000 }); }
          catch (e) { run.readyTimeout = e.message; }
          run.studio = await page.evaluate(snapshot); run.gpu = await probe(page);
          if (run.studio.phase === 'ready' && run.studio.core?.running) {
            assert.equal(run.studio.core.preset, preset); assert.equal(run.studio.core.tier, 'M');
            assert.deepEqual(run.studio.viewport, { ...VIEWPORT, dpr: 1 });
            assert.equal(await page.evaluate(installStudioSampler), true);
            await page.evaluate(() => window.__C21_MEASURE__.begin({ warmupMs: 5000, measureMs: 15000 }));
            const raw = await page.evaluate(() => window.__C21_MEASURE__.result());
            await writeFile(join(dir, 'performance-raw.json'), json(raw));
            run.performance = summarizeStudio(raw);
            await page.evaluate(() => window.__C21_MEASURE__.dispose());
            await resources.release(page);
            run.firstPixel = await capturePixel(context, preset, join(dir, 'first-pixel'), id === 'edge');
          }
          await writeFile(join(dir, 'result.json'), json(run)); result.runs.push(run);
          console.log(`[C28] ${id}/${preset} phase=${run.studio.phase} gpu=${run.gpu.present}/${run.gpu.adapter} fps=${run.performance?.statistics.medianFps?.toFixed(2)} p95=${run.performance?.statistics.p95IntervalMs?.toFixed(2)} pixel=${run.firstPixel?.fromFirstRafMs?.toFixed(1)}`);
        } catch (e) {
          const failure = { preset, harnessError: e.stack ?? e.message };
          await writeFile(join(dir, 'result.json'), json(failure)); result.runs.push(failure);
          console.error(`[C28] ${id}/${preset} : ${e.message}`);
        }
      });
    }
    result.verdict = verdict(result); return result;
  });
}
async function withoutGpu(out) {
  return withCampaignScope(async (resources) => {
    // 0.0.0.0 reaches this same local preview on this Mac, but is not a trusted
    // localhost origin. The browser really omits WebGPU; no JS API mocking.
    const url = new URL('/?preset=bois&tier=M', values['base-url']); url.hostname = '0.0.0.0';
    const browser = await resources.acquire('browser', () => chromium.launch(campaignLaunchOptions(CONFIGS.edge.launch)), (browser) => browser.close());
    const context = await resources.acquire('browser context', () => browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 }), (context) => context.close());
    await context.addInitScript(initObserver);
    const page = await resources.acquire('page', () => context.newPage(), (page) => page.close()), logs = logPage(page); await page.bringToFront();
    await page.goto(url.href);
    await atTime(page, 8000);
    const times = await screenshot(page, join(out, 'without-webgpu.png'));
    const raw = { version: browser.version(), condition: 'untrusted-local-HTTP-origin', url: url.href, flag: null,
      ...logs, ...await page.evaluate(snapshot), gpu: await probe(page), screenshot: times };
    raw.pass = !raw.gpu.present && raw.phase === 'error' && /WebGPU indisponible/.test(raw.message) && !raw.errors.length;
    await writeFile(join(out, 'without-webgpu.json'), json(raw));
    assert.ok(raw.pass, 'Le contrôle sans WebGPU doit réellement retirer l’API et afficher une erreur claire sans exception.');
    return raw;
  });
}
async function coldPixels(id, out) {
  const result = { id, mode: 'first-pixel-only-fresh-process-and-profile-per-preset', launchOptions: CONFIGS[id].launch, runs: [] };
  for (const preset of PRESETS) {
    let browser;
    try {
      await withCampaignScope(async (resources) => {
        browser = await resources.acquire('browser', () => CONFIGS[id].type.launch(campaignLaunchOptions(CONFIGS[id].launch)), (browser) => browser.close());
        result.version = browser.version();
        const context = await resources.acquire('browser context', () => browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' }), (context) => context.close());
        await context.addInitScript(initObserver);
        const firstPixel = await capturePixel(context, preset, join(out, id, preset, 'first-pixel'), id === 'edge');
        result.runs.push({ preset, firstPixel });
        console.log(`[C28] cold ${id}/${preset} valid=${firstPixel.valid} pixel=${firstPixel.fromFirstRafMs?.toFixed(1)}`);
      });
    } catch (e) {
      if (!browser) result.launchError = e.message;
      else result.failure = e.message;
      break;
    }
  }
  return result;
}
async function main(resources) {
  const base = new URL(values['base-url']), port = Number(base.port);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && port >= 5200);
  const selected = values.browsers.split(','); assert.ok(selected.every((id) => CONFIGS[id]));
  const release = await resources.acquire('GPU campaign lock', () => acquireCampaignLock('qualification macOS multi-navigateurs (C28)'), (release) => release());
  try {
    const before = conditions(port);
    const own = before.servers.find((s) => s.port === port);
    assert.ok(own?.healthy && own.directory === ROOT && own.command === 'node scripts/refonte/serve-browsers.mjs', 'Preview Portly C28 sain requis.');
    const out = resolve(ROOT, values.out ?? `artifacts/refonte/C28/campaign-${Date.now()}`);
    await mkdir(resolve(out, '..'), { recursive: true });
    await mkdir(out, { recursive: false });
    const report = { method: 'C28-macos-multibrowser-v1', startedAt: new Date().toISOString(), baseUrl: base.href,
      commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']),
      source: await hashes(join(ROOT, 'src/core')), build: await hashes(join(ROOT, 'dist')),
      machine: { cpu: os.cpus()[0].model, cpus: os.cpus().length, totalMemory: os.totalmem(), os: os.version(), arch: os.arch(),
        version: optional('sw_vers', []), power: optional('pmset', ['-g', 'batt']) }, viewport: VIEWPORT, dpr: 1,
      conditionsBefore: before, browsers: [] };
    const save = () => writeFile(join(out, 'campaign.json'), json(report)); await save();
    for (const id of values['negative-only'] ? [] : selected) {
      conditions(port); console.log(`[C28] ${id}`);
      report.browsers.push(await (values['pixel-only'] ? coldPixels(id, out) : runBrowser(id, out))); await save();
    }
    if (values['no-webgpu'] && !values['pixel-only']) { report.withoutGpu = await withoutGpu(out); await save(); }
    report.sourceAfter = await hashes(join(ROOT, 'src/core')); report.buildAfter = await hashes(join(ROOT, 'dist'));
    assert.deepEqual(report.sourceAfter, report.source, 'Cœur modifié pendant la campagne.');
    assert.deepEqual(report.buildAfter, report.build, 'Build modifié pendant la campagne.');
    report.conditionsAfter = conditions(port); report.endedAt = new Date().toISOString(); await save();
    console.log(`[C28] ${out}`);
  } finally { await resources.release(release); }
}
await withCampaignScope(main);
