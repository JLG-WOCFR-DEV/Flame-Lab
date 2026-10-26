#!/usr/bin/env node
// C31: real macOS bundle and LaunchServices. Never synthesize open-url events.
// Build first: CSC_IDENTITY_AUTO_DISCOVERY=false npm run desktop:package
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron, chromium } from 'playwright';
import { createSceneDocument } from '../src/core/persistence/sceneDocument.ts';
import { encodeSceneHash } from '../src/core/persistence/share.ts';
import { PNG, referenceMask } from './refonte/first-pixel-analysis.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'artifacts/refonte/C31');
const bundle = resolve(root, 'release-electron/mac-arm64/Flame Lab.app');
const executablePath = resolve(bundle, 'Contents/MacOS/Flame Lab');
const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const run = promisify(execFile);
const origin = 'flame-lab://app';
const report = { ok: false, startedAt: new Date().toISOString(), root, bundle, cases: [],
  consoleErrors: [], rendererErrors: [], failedRequests: [], badResponses: [], nativeFailures: [],
  limitations: ['Unsigned, unnotarized arm64 macOS bundle only; no auto-update or performance qualification',
    'Native menus exercised through real MenuItem callbacks, not system mouse/keyboard',
    'Cold means a new process and isolated profile, without purging OS/driver caches',
    'Cold LaunchServices console observation starts at CDP attachment; Chromium file logs are retained'] };
let phase = 'preflight';
let temporary;
let helper;
let original;
let registrationAttempted = false;
let electronApp;
let browser;
let page;
let nativeStderr = '';

// Only this helper touches LaunchServices. No sudo, database reset, security
// settings, or UI approval bypass. Both bundle identifier AND path are recorded.
const swift = `
import AppKit
import CoreServices
let args = CommandLine.arguments
let target = args[2]
if args[1] == "restore" {
  let status = LSSetDefaultHandlerForURLScheme("flame-lab" as CFString, args[3] as CFString)
  guard status == noErr else { fputs("LaunchServices restore failed: \\(status)\\n", stderr); exit(1) }
}
let running = NSWorkspace.shared.runningApplications.filter { $0.bundleURL?.path == target }
if args[1] == "terminate" {
  for app in running { guard app.terminate() else { exit(2) } }
}
let url = URL(string: "flame-lab://app/")!
let handler = LSCopyDefaultHandlerForURLScheme("flame-lab" as CFString)?.takeRetainedValue() as String?
let application = NSWorkspace.shared.urlForApplication(toOpen: url)?.path
let result: [String: Any] = ["handler": handler as Any? ?? NSNull(),
  "application": application as Any? ?? NSNull(),
  "applications": NSWorkspace.shared.urlsForApplications(toOpen: url).map { $0.path },
  "running": running.map { ["pid": Int($0.processIdentifier), "executable": $0.executableURL?.path ?? ""] }]
print(String(data: try! JSONSerialization.data(withJSONObject: result, options: [.sortedKeys]), encoding: .utf8)!)
`;

async function command(file, args) {
  const result = await run(file, args, { cwd: root, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
  return result.stdout.trim();
}
async function snapshot() { return JSON.parse(await command(helper, ['snapshot', bundle])); }
async function check(name, work) {
  phase = name;
  console.log(`[desktop:packaged] ${name}`);
  const item = { name, ok: false };
  report.cases.push(item);
  try { Object.assign(item, await work(), { ok: true }); }
  catch (error) { item.error = error.stack; throw error; }
}
async function until(work, message, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await work();
    if (value) return value;
    await delay(150);
  }
  throw new Error(message);
}
function watch(context) {
  const attach = (p) => {
    p.on('pageerror', (error) => report.rendererErrors.push({ phase, message: error.message }));
    p.on('console', (msg) => {
      if (msg.type() === 'error') report.consoleErrors.push({ phase, message: msg.text() });
    });
    p.on('crash', () => report.nativeFailures.push({ phase, type: 'page-crash' }));
  };
  context.pages().forEach(attach);
  context.on('page', attach);
  context.on('requestfailed', (req) => report.failedRequests.push({ phase, url: req.url(), error: req.failure() }));
  context.on('response', (res) => {
    if (res.status() >= 400) report.badResponses.push({ phase, url: res.url(), status: res.status() });
  });
  context.setDefaultTimeout(30_000);
}
async function ready(expected = `${origin}/index.html`, fixture) {
  await page.waitForURL(expected);
  await page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 90_000 });
  const state = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    window.__C31_document ??= `${Date.now()}-${Math.random()}`;
    return { url: location.href, preset: core?.presetId, tier: core?.gridTier,
      running: core?.isRunning, exposure: core?.renderParams.exposure, drag: core?.flow.drag,
      camera: core?.getCameraPose(), desktop: window.flameLabDesktop?.isElectron,
      marker: document.documentElement.dataset.flameLabDesktop, secure: isSecureContext,
      hidden: document.hidden,
      decorated: core?.scene.getObjectByName(`studio-scene/${new URL(location.href).searchParams.get('scene')}`) !== undefined };
  });
  assert.equal(state.running, true);
  assert.equal(state.desktop, true);
  assert.equal(state.marker, 'true');
  assert.equal(state.secure, true);
  assert.equal(state.hidden, false);
  if (fixture) {
    assert.equal(state.preset, fixture.document.preset);
    assert.equal(state.tier, fixture.document.tier);
    assert.equal(state.exposure, fixture.document.render.exposure);
    assert.equal(state.drag, fixture.document.flow.drag);
    for (const key of ['position', 'target']) {
      state.camera[key].forEach((value, i) => assert.ok(Math.abs(value - fixture.document.camera[key][i]) < 1e-6));
    }
    assert.equal(state.camera.fov, fixture.document.camera.fov);
    assert.equal(state.decorated, true);
  }
  return state;
}
function fixture(scene, preset, tier, exposure) {
  const document = createSceneDocument(preset, tier);
  document.render.exposure = exposure;
  document.flow.drag = 1.37;
  const hash = encodeSceneHash(document);
  return { document, hash,
    input: `${origin}/?tier=${tier}&preset=${preset}&scene=${scene}${hash}`,
    expected: `${origin}/index.html?scene=${scene}&preset=${preset}&tier=${tier}${hash}` };
}
const cold = fixture('piece', 'bois', 'S', 1.7);
const warm = fixture('bougie', 'bougie', 'M', 2.3);
const hashOnly = fixture('bougie', 'bougie', 'M', 3.1);
const invalid = [
  ['foreign-host', `${warm.input.replace('://app/', '://evil/')}`],
  ['unlisted-query', `${origin}/index.html?unknown=bois${warm.hash}`],
  ['path-traversal', `${origin}/sub/../index.html${warm.hash}`],
  ['encoded-traversal', `${origin}/%2e%2e/index.html${warm.hash}`],
  ['invalid-tier', `${origin}/index.html?tier=XXL${warm.hash}`],
  ['duplicate-query', `${origin}/index.html?tier=S&tier=M${warm.hash}`],
];
async function openLink(url, args = []) {
  // No -a/-b: the OS must choose the registered default application.
  const state = await snapshot();
  assert.equal(state.application, bundle, 'LaunchServices must resolve this exact test bundle');
  const parameters = [...args, url];
  report.openCommands ??= [];
  report.openCommands.push({ phase, executable: '/usr/bin/open', args: parameters });
  return command('/usr/bin/open', parameters);
}
async function freePort() {
  const server = createServer();
  await new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', yes); });
  const port = server.address().port;
  await new Promise((yes, no) => server.close((error) => error ? no(error) : yes()));
  return port;
}
async function coldOpen(url, name) {
  assert.deepEqual((await snapshot()).running, [], 'Cold delivery requires the app to be closed');
  const profile = resolve(temporary, name);
  const port = await freePort();
  // open passes debugging/profile flags in argv, and delivers the URL separately
  // as a real AppleEvent. CDP only observes the renderer; it does not deliver URLs.
  const args = [];
  const switches = [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--enable-logging=file', `--log-file=${resolve(output, `${name}-chromium.log`)}`];
  // --args must follow the URL, as documented by macOS open.
  const state = await snapshot();
  assert.equal(state.application, bundle);
  report.openCommands ??= [];
  report.openCommands.push({ phase, executable: '/usr/bin/open', args: [...args, url, '--args', ...switches] });
  await command('/usr/bin/open', [...args, url, '--args', ...switches]);
  await until(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) })).ok; }
    catch { return false; }
  }, 'LaunchServices did not expose the test CDP endpoint; inspect stderr/Gatekeeper without changing security settings');
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  watch(context);
  await context.addInitScript(() => { window.__C31_document = `${Date.now()}-${Math.random()}`; });
  page = await until(async () => context.pages()[0], 'No LaunchServices window');
  const running = (await snapshot()).running;
  assert.equal(running.length, 1);
  assert.equal(running[0].executable, executablePath);
  const cdp = await browser.newBrowserCDPSession();
  const processes = await cdp.send('SystemInfo.getProcessInfo');
  await cdp.detach();
  assert.equal(processes.processInfo.find((entry) => entry.type === 'browser')?.id, running[0].pid,
    'The CDP observer must be attached to the process LaunchServices actually opened');
  const argv = await command('/bin/ps', ['-p', String(running[0].pid), '-o', 'command=']);
  assert.ok(argv.includes(`--user-data-dir=${profile}`));
  assert.ok(!argv.includes(url), 'Cold link must arrive as an AppleEvent, not a startup argv fixture');
  return { running, argv, profile, port };
}
async function closeApp() {
  if (electronApp) {
    try { await electronApp.close(); }
    catch (error) { (report.closeRetries ??= []).push(error.message); }
    electronApp = undefined;
  }
  if (helper && (await snapshot()).running.length) {
    await command(helper, ['terminate', bundle]);
  }
  if (helper) await until(async () => !(await snapshot()).running.length, 'Test bundle did not terminate');
  if (browser) { await browser.close(); browser = undefined; }
  page = undefined;
}
async function menu(label) {
  return electronApp.evaluate(({ Menu, BrowserWindow }, label) => {
    const find = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) return item;
        const found = item.submenu && find(item.submenu);
        if (found) return found;
      }
    };
    const item = find(Menu.getApplicationMenu());
    if (!item?.enabled || typeof item.click !== 'function') throw new Error(`Menu unavailable: ${label}`);
    item.click(item, BrowserWindow.getAllWindows()[0], {});
  }, label);
}
async function labels() {
  return electronApp.evaluate(({ Menu }) => {
    const flatten = (menu) => menu.items.flatMap((item) => [item.label, ...(item.submenu ? flatten(item.submenu) : [])]);
    return flatten(Menu.getApplicationMenu());
  });
}

try {
  assert.equal(process.platform, 'darwin', 'C31 requires macOS LaunchServices');
  assert.equal(process.arch, 'arm64');
  await access(executablePath);
  assert.equal(await realpath(bundle), bundle, 'Use the bundle in this worktree');
  await mkdir(output, { recursive: true });
  // macOS canonicalizes /var to /private/var in app.getPath('userData').
  temporary = await realpath(await mkdtemp(resolve(tmpdir(), 'flame-C31-')));
  const helperSource = resolve(temporary, 'launch-services.swift');
  helper = resolve(temporary, 'launch-services');
  await writeFile(helperSource, swift);
  await command('/usr/bin/xcrun', ['swiftc', helperSource, '-o', helper]);
  original = await snapshot();
  report.originalHandler = original;
  await writeFile(resolve(output, 'handler-before.json'), JSON.stringify(original, null, 2) + '\n');
  assert.deepEqual(original.running, [], 'Do not interfere with an already running test bundle');
  // An absent original handler has no supported "unset default" API. Stop before
  // mutation so this test cannot leave behind a newly installed default.
  assert.ok(original.handler && original.application, 'No restorable original handler; no registration attempted');
  assert.notEqual(original.application, bundle, 'Unregister a previous C31 test bundle before retrying');
  registrationAttempted = true;
  await command(lsregister, ['-f', bundle]);

  await check('packaged-default-studio-and-assets', async () => {
    const profile = resolve(temporary, 'native');
    electronApp = await _electron.launch({ executablePath, cwd: temporary,
      args: [`--user-data-dir=${profile}`, '--enable-logging=stderr'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '', FLAME_LAB_DEV_SERVER_URL: '', FLAME_LAB_ELECTRON_DEVTOOLS: '0' },
      timeout: 30_000 });
    electronApp.process().stderr?.on('data', (bytes) => { nativeStderr += bytes; });
    watch(electronApp.context());
    await electronApp.context().addInitScript(() => { window.__C31_document = `${Date.now()}-${Math.random()}`; });
    page = await electronApp.firstWindow();
    const runtime = await electronApp.evaluate(({ app, BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      globalThis.__C31_failures = [];
      window.webContents.on('did-fail-load', (_e, code, description, url) => globalThis.__C31_failures.push({ code, description, url }));
      window.webContents.on('render-process-gone', (_e, details) => globalThis.__C31_failures.push(details));
      app.on('child-process-gone', (_e, details) => { if (details.type === 'GPU') globalThis.__C31_failures.push(details); });
      return { packaged: app.isPackaged, appPath: app.getAppPath(), userData: app.getPath('userData'),
        execPath: process.execPath, electron: process.versions.electron, chromium: process.versions.chrome,
        node: process.versions.node, webPreferences: window.webContents.getLastWebPreferences() };
    });
    report.runtime = runtime;
    assert.equal(runtime.packaged, true);
    assert.equal(runtime.appPath, resolve(bundle, 'Contents/Resources/app.asar'));
    assert.equal(runtime.execPath, executablePath);
    assert.equal(runtime.userData, profile, 'Never use the real packaged app user profile');
    const state = await ready();
    assert.equal(state.preset, 'bois');
    assert.equal(state.tier, 'M');
    assert.equal(runtime.webPreferences.sandbox, true);
    assert.equal(runtime.webPreferences.contextIsolation, true);
    assert.equal(runtime.webPreferences.nodeIntegration, false);
    // Compare a real response byte-for-byte with the file INSIDE app.asar.
    const html = await page.evaluate(async () => {
      const res = await fetch(location.href);
      return { status: res.status, text: await res.text(), csp: res.headers.get('content-security-policy'),
        scripts: [...document.scripts].map((script) => script.src).filter(Boolean),
        resources: performance.getEntriesByType('resource').map((entry) => entry.name) };
    });
    const packedHtml = await electronApp.evaluate(({ app }) =>
      process.getBuiltinModule('fs').readFileSync(app.getAppPath() + '/dist/index.html', 'utf8'));
    const response = { status: html.status, csp: html.csp, scripts: html.scripts, resources: html.resources };
    report.packagedResponse = response;
    assert.equal(html.status, 200);
    assert.equal(html.text, packedHtml);
    assert.ok(html.csp?.includes("default-src 'self'"));
    assert.ok(html.scripts.some((url) => url.startsWith(`${origin}/assets/`) && url.endsWith('.js')));
    assert.ok(![...html.resources, ...html.scripts].some((url) => /^https?:/.test(url)), 'No development server or network asset');
    // Wait for simulated fire, then capture the composed canvas with preview
    // hidden. This is an explicit screenshot, never a volume readback/frame loop.
    await page.evaluate(() => new Promise((yes) => {
      const off = window.__FLAME_CORE__.onMetrics((m) => { if (m.simulationTime >= 6) { off(); yes(); } });
    }));
    await page.screenshot({ path: resolve(output, 'studio.png') });
    await page.addStyleTag({ content: '[data-flame-preview] { visibility: hidden !important; }' });
    const pixels = PNG.sync.read(await page.locator('canvas#flame-viewport').screenshot({ path: resolve(output, 'simulated-flame.png') }));
    const warmPixels = referenceMask(pixels).length;
    assert.ok(warmPixels >= 25, 'The canvas must contain bright warm pixels with the static preview hidden');
    assert.equal((await snapshot()).application, bundle);
    return { state, runtime, response,
      warmPixels, captures: ['studio.png', 'simulated-flame.png'] };
  });

  await check('packaged-studio-and-legacy-menus', async () => {
    const id = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.id);
    assert.ok((await labels()).includes('Réinitialiser le studio…'));
    assert.ok(!(await labels()).includes('Exporter la scène…'));
    await menu('Pause / Reprendre');
    await page.waitForFunction(() => window.__FLAME_CORE__.isPaused);
    await menu('Pause / Reprendre');
    await page.waitForFunction(() => !window.__FLAME_CORE__.isPaused);
    await menu('Ouvrir le labo legacy');
    await page.waitForURL(`${origin}/legacy.html`);
    await page.locator('.app-shell').waitFor();
    const health = await page.waitForFunction(() => {
      const h = window.__FLAME_LAB_TEST_API__?.getRuntimeHealth();
      return h?.ready && h.fps > 0 && !h.deviceLost ? h : false;
    }, null, { timeout: 90_000 });
    const legacy = await health.jsonValue();
    await health.dispose();
    assert.ok((await labels()).includes('Exporter la scène…'));
    await page.screenshot({ path: resolve(output, 'legacy.png') });
    await menu('Ouvrir le studio');
    await ready();
    assert.ok((await labels()).includes('Réinitialiser le studio…'));
    assert.ok(!(await labels()).includes('Exporter la scène…'));
    assert.deepEqual(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.id)), [id]);
    report.nativeFailures.push(...await electronApp.evaluate(() => globalThis.__C31_failures));
    return { sameWindow: true, legacy: { backend: legacy.backend, ready: legacy.ready, deviceLost: legacy.deviceLost },
      pauseResume: true };
  });
  await check('launchservices-warm-valid', async () => {
    const pid = (await snapshot()).running[0].pid;
    await openLink(warm.input);
    const state = await ready(warm.expected, warm);
    assert.equal((await snapshot()).running[0].pid, pid);
    assert.equal(electronApp.context().pages().length, 1);
    return { state, sameProcess: true, windows: 1 };
  });
  await check('launchservices-warm-hash-only-readmission', async () => {
    const token = await page.evaluate(() => window.__C31_document);
    await openLink(hashOnly.expected);
    await page.waitForFunction((old) => window.__C31_document !== undefined && window.__C31_document !== old, token);
    return { state: await ready(hashOnly.expected, hashOnly), newDocument: true };
  });
  for (const [name, url] of invalid) {
    await check(`launchservices-warm-reject-${name}`, async () => {
      const before = await snapshot();
      const token = await page.evaluate(() => window.__C31_document);
      const currentUrl = page.url();
      let navigations = 0;
      const observe = () => { navigations++; };
      page.on('framenavigated', observe);
      try {
        await openLink(url);
        await delay(1000); // bounded observation for refusal, not a readiness guess
        assert.equal(page.url(), currentUrl);
        assert.equal(await page.evaluate(() => window.__C31_document), token);
        assert.equal(navigations, 0);
        assert.equal(electronApp.context().pages().length, 1);
        assert.deepEqual((await snapshot()).running, before.running);
        return { rejected: url, observationMs: 1000, navigations };
      } finally { page.off('framenavigated', observe); }
    });
  }
  await check('packaged-warm-runtime-health', async () => {
    report.nativeFailures.push(...await electronApp.evaluate(() => globalThis.__C31_failures));
    for (const key of ['rendererErrors', 'consoleErrors', 'failedRequests', 'badResponses', 'nativeFailures']) {
      assert.deepEqual(report[key], [], key);
    }
    assert.ok(!/Content Security Policy|load failed|renderer process gone|GPU process gone/i.test(nativeStderr));
    return { rendererExceptions: 0, consoleErrors: 0, loadFailures: 0, processLosses: 0 };
  });
  await closeApp();
  await check('launchservices-cold-valid-AppleEvent', async () => {
    const launch = await coldOpen(cold.input, 'cold-valid');
    const state = await ready(cold.expected, cold);
    await page.screenshot({ path: resolve(output, 'cold-valid.png') });
    return { launch, state };
  });
  await closeApp();
  // Every hostile envelope is also delivered to a freshly launched process.
  for (const [name, url] of invalid) {
    await check(`launchservices-cold-reject-${name}`, async () => {
      const launch = await coldOpen(url, `cold-${name}`);
      const state = await ready();
      assert.equal(state.preset, 'bois');
      assert.equal(state.tier, 'M');
      assert.notEqual(state.exposure, warm.document.render.exposure);
      return { rejected: url, launch, state };
    });
    await closeApp();
  }
  await check('runtime-health', async () => {
    assert.deepEqual(report.rendererErrors, []);
    assert.deepEqual(report.consoleErrors, []);
    assert.deepEqual(report.failedRequests, []);
    assert.deepEqual(report.badResponses, []);
    assert.deepEqual(report.nativeFailures, []);
    assert.ok(!/Content Security Policy|load failed|renderer process gone|GPU process gone/i.test(nativeStderr));
    for (const entry of report.cases.filter((item) => item.launch)) {
      for (const suffix of ['chromium.log']) {
        const log = resolve(output, `${entry.launch.profile.split('/').at(-1)}-${suffix}`);
        const content = await readFile(log, 'utf8');
        assert.ok(!/violates.*Content Security Policy|Refused to (?:load|execute|connect)|ERR_FILE_NOT_FOUND|\[desktop\] load failed|renderer process gone|GPU process gone/i.test(content), log);
      }
    }
    return { rendererExceptions: 0, consoleErrors: 0, loadFailures: 0, processLosses: 0 };
  });
  report.ok = true;
} catch (error) {
  report.error = error.stack;
  console.error(error);
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(output, 'failure.png'), timeout: 5000 }).catch(() => {});
  process.exitCode = 1;
} finally {
  // Independent cleanup steps: a close failure must not skip protocol rollback.
  for (const [name, work] of [
    ['close-test-app', () => registrationAttempted ? closeApp() : Promise.resolve()],
    ['unregister-and-restore-handler', async () => {
      if (!registrationAttempted) return;
      await command(lsregister, ['-u', bundle]);
      let after = await snapshot();
      if (after.handler !== original.handler || after.application !== original.application) {
        await command(lsregister, ['-f', original.application]);
        await command(helper, ['restore', bundle, original.handler]);
      }
      after = await until(async () => {
        const value = await snapshot();
        return value.handler === original.handler && value.application === original.application ? value : false;
      }, 'Original LaunchServices handler/path not restored; manual review required');
      report.restoredHandler = after;
      assert.ok(!after.applications.includes(bundle), 'Test bundle must be unregistered');
      await writeFile(resolve(output, 'handler-after.json'), JSON.stringify(after, null, 2) + '\n');
    }],
    ['remove-temporary-profiles', async () => {
      if (temporary && (!registrationAttempted || !(await snapshot()).running.length)) {
        await rm(temporary, { recursive: true, force: true });
      }
    }],
  ]) {
    try { await work(); }
    catch (error) {
      report.ok = false;
      (report.cleanupErrors ??= []).push({ name, message: error.stack });
      console.error(`[desktop:packaged] cleanup ${name}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  report.finishedAt = new Date().toISOString();
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'packaged-report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(resolve(output, 'native-stderr.log'), nativeStderr);
  console.log(`[desktop:packaged] ${report.ok ? 'PASS' : 'FAIL'}: ${report.cases.filter((c) => c.ok).length}/${report.cases.length}; artifacts/refonte/C31/packaged-report.json`);
}
