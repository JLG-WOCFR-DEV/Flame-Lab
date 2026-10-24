#!/usr/bin/env node
// Real Electron main/renderer processes. No VM doubles and no server lifecycle here.
// Use FLAME_LAB_DEV_SERVER_URL for a server already managed by Portly, otherwise
// prepare dist/ with npm run desktop:build. See docs/refonte/journal/C24.md.
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from 'playwright';
import { createSceneDocument } from '../src/core/persistence/sceneDocument.ts';
import { encodeSceneHash } from '../src/core/persistence/share.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = resolve(root, process.env.DESKTOP_ARTIFACT_DIR ?? 'artifacts/refonte/C24');
const developmentUrl = process.env.FLAME_LAB_DEV_SERVER_URL || null;
const origin = developmentUrl ? new URL(developmentUrl).origin : 'flame-lab://app';
if (developmentUrl) {
  const url = new URL(developmentUrl);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.ok((await fetch(new URL('/index.html', url), { signal: AbortSignal.timeout(10_000) })).ok,
    'Start a dedicated Portly server before desktop:native');
} else {
  await access(resolve(root, 'dist/index.html'));
  await access(resolve(root, 'dist/legacy.html'));
}

// Expected canonical URLs are explicit, independent of electron/deepLink.mjs.
function fixture(scene, preset, tier, exposure) {
  const document = createSceneDocument(preset, tier);
  document.camera = scene === 'piece'
    ? { position: [0.65, 1.2, 3.3], target: [-0.45, 0.58, 0.25], fov: 48 }
    : { position: [0.21, 0.14, 0.3], target: [0, 0.055, 0], fov: 38 };
  document.render.exposure = exposure;
  document.flow.drag = 1.37;
  const hash = encodeSceneHash(document);
  const query = `scene=${scene}&preset=${preset}&tier=${tier}`;
  return { document, hash, query,
    input: `flame-lab://app/?tier=${tier}&preset=${preset}&scene=${scene}${hash}`,
    expected: `${origin}/index.html?${query}${hash}` };
}
const cold = fixture('piece', 'bois', 'S', 1.7);
const running = fixture('bougie', 'bougie', 'M', 2.3);
const hashOnly = fixture('bougie', 'bougie', 'M', 3.1);
const report = { ok: false, startedAt: new Date().toISOString(),
  mode: developmentUrl ? 'development-server' : 'desktop-build-unpackaged',
  developmentUrl, root, cases: [], rendererErrors: [], consoleErrors: [],
  limitations: ['macOS LaunchServices delivery is not exercised (open-url is emitted in main)',
    'No signed/packaged app, Windows/Linux delivery or performance qualification'] };
await mkdir(artifacts, { recursive: true });
const profile = await mkdtemp(resolve(tmpdir(), 'flame-lab-C24-'));
let electronApp;
let page;
let phase = 'startup';
let stderr = '';

async function check(name, work) {
  phase = name;
  console.log(`[desktop:native] ${name}`);
  const result = { name, ok: false };
  report.cases.push(result);
  Object.assign(result, await work(), { ok: true });
}

async function mainState() {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const window = windows[0];
    return { windows: windows.length, id: window?.webContents.id,
      url: window?.webContents.getURL(), loading: window?.webContents.isLoadingMainFrame(),
      loads: globalThis.__C24_native.loads, starts: globalThis.__C24_native.starts,
      guards: globalThis.__C24_native.guards };
  });
}

async function emitLink(url) {
  const prevented = await electronApp.evaluate(({ app }, target) => {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    app.emit('open-url', event, target);
    return event.defaultPrevented;
  }, url);
  assert.equal(prevented, true, 'The real open-url listener must handle the event');
}

async function readyStudio(expected) {
  await page.waitForURL(expected.expected);
  await page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 90_000 });
  const state = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return { preset: core?.presetId, tier: core?.gridTier, running: core?.isRunning,
      exposure: core?.renderParams.exposure, drag: core?.flow.drag,
      camera: core?.getCameraPose(), desktop: window.flameLabDesktop?.isElectron,
      marker: document.documentElement.dataset.flameLabDesktop, hidden: document.hidden,
      decorated: core?.scene.getObjectByName(`studio-scene/${new URL(location.href).searchParams.get('scene')}`) !== undefined };
  });
  assert.equal(state.preset, expected.document.preset);
  assert.equal(state.tier, expected.document.tier);
  assert.equal(state.exposure, expected.document.render.exposure, 'C6 document must reach the core');
  assert.equal(state.drag, expected.document.flow.drag);
  for (const key of ['position', 'target']) {
    state.camera[key].forEach((value, i) => assert.ok(Math.abs(value - expected.document.camera[key][i]) < 1e-6));
  }
  assert.equal(state.camera.fov, expected.document.camera.fov);
  assert.equal(state.running, true);
  assert.equal(state.desktop, true);
  assert.equal(state.marker, 'true');
  assert.equal(state.hidden, false);
  assert.equal(state.decorated, true, 'The scene query must load its decor');
  return state;
}

async function unchanged(action) {
  const before = await mainState();
  const token = await page.evaluate(() => window.__C24_document);
  await action();
  // Observation window for a negative assertion; positive cases use readiness events.
  await page.waitForTimeout(400);
  const after = await mainState();
  for (const key of ['windows', 'id', 'url', 'loads', 'starts']) assert.equal(after[key], before[key], key);
  assert.equal(after.loading, false);
  assert.equal(await page.evaluate(() => window.__C24_document), token);
  return after;
}

async function menuLabels() {
  return electronApp.evaluate(({ Menu }) => {
    const flatten = (menu) => menu.items.flatMap((item) => [item.label, ...(item.submenu ? flatten(item.submenu) : [])]);
    return flatten(Menu.getApplicationMenu());
  });
}

async function clickMenu(label) {
  await electronApp.evaluate(({ Menu, BrowserWindow }, label) => {
    const find = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) return item;
        const nested = item.submenu && find(item.submenu);
        if (nested) return nested;
      }
    };
    const item = find(Menu.getApplicationMenu());
    if (!item?.enabled || typeof item.click !== 'function') throw new Error(`Menu unavailable: ${label}`);
    item.click(item, BrowserWindow.getAllWindows()[0], {});
  }, label);
}

try {
  electronApp = await _electron.launch({ args: ['.', cold.input], cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', FLAME_LAB_DEV_SERVER_URL: developmentUrl ?? '',
      FLAME_LAB_ELECTRON_DEVTOOLS: '0', FLAME_LAB_VALIDATION_USER_DATA_DIR: profile }, timeout: 30_000 });
  electronApp.process().stderr?.on('data', (data) => { stderr += data.toString(); });
  electronApp.context().setDefaultTimeout(30_000);
  // Also runs in transient about:blank documents, where secure-context crypto
  // APIs may be absent. This is an identity marker, never a security token.
  await electronApp.context().addInitScript(() => { window.__C24_document = `${Date.now()}-${Math.random()}`; });
  page = await electronApp.firstWindow();
  page.on('pageerror', (error) => report.rendererErrors.push({ phase, message: error.message }));
  page.on('console', (message) => {
    if (message.type() === 'error') report.consoleErrors.push({ phase, message: message.text() });
  });
  report.runtime = await electronApp.evaluate(({ app, BrowserWindow }, coldLink) => {
    const window = BrowserWindow.getAllWindows()[0];
    const probe = globalThis.__C24_native = { loads: 0, starts: 0, guards: [], failures: [] };
    window.webContents.on('did-finish-load', () => { probe.loads++; });
    window.webContents.on('did-start-navigation', (_event, _url, _inPlace, mainFrame) => { if (mainFrame) probe.starts++; });
    // Registered after the application's guard: observe whether it cancelled the real event.
    window.webContents.on('will-navigate', (event, url) => probe.guards.push({ url, prevented: event.defaultPrevented }));
    window.webContents.on('render-process-gone', (_event, details) => probe.failures.push(details));
    app.on('child-process-gone', (_event, details) => { if (details.type === 'GPU') probe.failures.push(details); });
    return { electron: process.versions.electron, chromium: process.versions.chrome,
      node: process.versions.node, platform: process.platform, arch: process.arch,
      packaged: app.isPackaged, pid: process.pid, argvHasColdLink: process.argv.includes(coldLink),
      webPreferences: window.webContents.getLastWebPreferences() };
  }, cold.input);

  await check('cold-argv-scene-preset-tier', async () => {
    const state = await readyStudio(cold);
    // firstWindow can attach after the initial document's init-script point.
    await page.evaluate(() => { window.__C24_document ??= `${Date.now()}-${Math.random()}`; });
    await page.waitForFunction(() => /\d+ fps/.test(document.querySelector('.hud')?.textContent ?? ''));
    await page.screenshot({ path: resolve(artifacts, 'studio.png') });
    assert.ok((await menuLabels()).includes('Réinitialiser le studio…'));
    assert.ok(!(await menuLabels()).includes('Exporter la scène…'));
    assert.equal(report.runtime.argvHasColdLink, true);
    return { url: page.url(), state };
  });

  await check('open-url-canonical-target', async () => {
    const before = await mainState();
    await emitLink(running.input);
    const state = await readyStudio(running);
    assert.equal((await mainState()).id, before.id, 'Reuse the existing window');
    assert.equal((await mainState()).windows, 1);
    return { input: running.input, url: page.url(), state };
  });

  await check('open-url-hash-only-C6-readmission', async () => {
    const token = await page.evaluate(() => window.__C24_document);
    const before = await mainState();
    await emitLink(`flame-lab://app/index.html?${hashOnly.query}${hashOnly.hash}`);
    await page.waitForFunction((previous) => window.__C24_document !== undefined && window.__C24_document !== previous, token);
    const state = await readyStudio(hashOnly);
    assert.notEqual(await page.evaluate(() => window.__C24_document), token, 'R8 must reload the document');
    assert.ok((await mainState()).loads > before.loads);
    return { url: page.url(), state };
  });

  for (const [name, url] of [
    ['foreign-host', `flame-lab://evil/index.html?${cold.query}${cold.hash}`],
    ['unlisted-query', `flame-lab://app/index.html?${cold.query}&unknown=bois${cold.hash}`],
    ['javascript-scheme', 'javascript:globalThis.__C24_hostile=true'],
    ['path-traversal', `flame-lab://app/sub/../index.html?${cold.query}${cold.hash}`],
    ['encoded-traversal', `flame-lab://app/%2e%2e/index.html${cold.hash}`],
    ['invalid-tier', `flame-lab://app/index.html?tier=XXL${cold.hash}`],
    ['duplicate-query', `flame-lab://app/index.html?tier=S&tier=M${cold.hash}`],
    ['file-scheme', pathToFileURL(resolve(root, 'README.md')).href],
  ]) {
    await check(`reject-link-${name}`, async () => {
      await unchanged(() => emitLink(url));
      assert.equal(await page.evaluate(() => window.__C24_hostile), undefined);
      return { rejected: url };
    });
  }

  await check('menu-legacy-and-return', async () => {
    const before = await mainState();
    await clickMenu('Ouvrir le labo legacy');
    await page.waitForURL(`${origin}/legacy.html`);
    await page.locator('.app-shell').waitFor();
    await page.waitForFunction(() => Boolean(window.__FLAME_LAB_TEST_API__), null, { timeout: 60_000 });
    await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(60_000));
    // Read the condition and returned snapshot atomically: legacy can briefly
    // rebuild after its initial ready phase (automatic startup settings).
    const health = await page.waitForFunction(() => {
      const health = window.__FLAME_LAB_TEST_API__.getRuntimeHealth();
      return health.ready && health.fps > 0 && !health.deviceLost ? health : false;
    }, null, { timeout: 90_000 });
    const legacy = await health.jsonValue();
    await health.dispose();
    assert.equal(legacy.ready, true);
    assert.equal(legacy.deviceLost, false);
    assert.ok((await menuLabels()).includes('Exporter la scène…'));
    await page.screenshot({ path: resolve(artifacts, 'legacy.png') });
    await clickMenu('Ouvrir le studio');
    await page.waitForURL(`${origin}/index.html`);
    await page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 90_000 });
    assert.equal((await mainState()).id, before.id);
    assert.equal((await mainState()).windows, 1);
    assert.ok(!(await menuLabels()).includes('Exporter la scène…'));
    assert.ok((await menuLabels()).includes('Réinitialiser le studio…'));
    return { legacy: { backend: legacy.backend, ready: legacy.ready, deviceLost: legacy.deviceLost },
      returnedUrl: page.url(), sameWindow: true };
  });

  // loadURL/Page.goto bypass will-navigate. Use real renderer-initiated links.
  const port = developmentUrl ? Number(new URL(developmentUrl).port || 80) : 0;
  const otherPort = Number(`${port}0`) <= 65_535 ? Number(`${port}0`) : port - 1;
  const foreignOrigins = developmentUrl ? [
    `http://${new URL(developmentUrl).hostname === 'localhost' ? '127.0.0.1' : 'localhost'}:${new URL(developmentUrl).port}/index.html`,
    `http://${new URL(developmentUrl).hostname}:${otherPort}/index.html`,
    `https://${new URL(developmentUrl).host}/index.html`,
  ] : ['flame-lab://evil/index.html', 'flame-lab://app.evil/index.html'];
  for (const url of [...foreignOrigins, 'https://example.invalid/index.html', pathToFileURL(resolve(root, 'README.md')).href]) {
    await check(`navigation-denied-${new URL(url).protocol}-${new URL(url).host || 'local-file'}`, async () => {
      const before = await mainState();
      // Blocked navigations can still emit did-start-navigation; only a commit/load is forbidden.
      const token = await page.evaluate(() => window.__C24_document);
      await page.evaluate((target) => {
        const link = document.createElement('a');
        link.href = target;
        document.body.append(link);
        link.click();
        link.remove();
      }, url);
      await page.waitForTimeout(400);
      const after = await mainState();
      assert.equal(after.url, before.url);
      assert.equal(after.loads, before.loads);
      assert.equal(after.id, before.id);
      assert.equal(after.windows, 1);
      assert.equal(await page.evaluate(() => window.__C24_document), token);
      const observed = after.guards.slice(before.guards.length);
      if (new URL(url).protocol !== 'file:') {
        assert.equal(observed.length, 1, 'A real will-navigate event must exercise the guard');
        assert.equal(observed[0].prevented, true);
      } else {
        // Chromium may block HTTP -> file before will-navigate. Also exercise the
        // installed native listener explicitly, without calling loadURL(file).
        assert.equal(await electronApp.evaluate(({ BrowserWindow }, target) => {
          const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
          BrowserWindow.getAllWindows()[0].webContents.emit('will-navigate', event, target);
          return event.defaultPrevented;
        }, url), true);
      }
      return { url, nativeEvents: observed, fileGuardEmittedSeparately: new URL(url).protocol === 'file:' };
    });
  }

  await check('navigation-allowed-exact-origin', async () => {
    const before = await mainState();
    await page.evaluate((target) => { location.href = target; }, cold.expected);
    const state = await readyStudio(cold);
    const after = await mainState();
    assert.equal(after.id, before.id);
    assert.equal(after.windows, 1);
    assert.ok(after.guards.slice(before.guards.length).some((event) => event.url === cold.expected && !event.prevented));
    return { url: page.url(), state };
  });

  await check('runtime-health', async () => {
    assert.deepEqual(report.rendererErrors, [], 'No renderer exception');
    assert.deepEqual(report.consoleErrors.filter((entry) =>
      !(entry.phase.startsWith('navigation-denied-file:') && entry.message.includes('Not allowed to load local resource'))), [],
    'No unexpected renderer console error');
    assert.deepEqual(await electronApp.evaluate(() => globalThis.__C24_native.failures), [], 'No renderer/GPU process loss');
    return { rendererExceptions: 0, unexpectedConsoleErrors: 0, processLosses: 0 };
  });
  report.ok = true;
} catch (error) {
  report.error = error.stack;
  console.error(error);
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(artifacts, 'failure.png'), timeout: 5_000 }).catch(() => {});
  process.exitCode = 1;
} finally {
  if (electronApp) {
    await electronApp.close().catch((error) => {
      report.ok = false;
      report.closeError = error.message;
      electronApp.process().kill('SIGTERM');
      process.exitCode = 1;
    });
  }
  await rm(profile, { recursive: true, force: true });
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(artifacts, 'native-report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(resolve(artifacts, 'native-stderr.log'), stderr);
  console.log(`[desktop:native] ${report.ok ? 'PASS' : 'FAIL'}: ${report.cases.filter((item) => item.ok).length}/${report.cases.length} cases; ${resolve(artifacts, 'native-report.json')}`);
}
