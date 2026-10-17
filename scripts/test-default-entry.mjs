#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [studio, legacy, alias, bench, electronSource] = await Promise.all([
  read('index.html'), read('legacy.html'), read('next.html'), read('core.html'), read('electron/main.mjs'),
]);
assert.match(studio, /src="\/src\/app\/main\.tsx"/);
assert.match(legacy, /src="\/src\/main\.tsx"/);
assert.match(bench, /src="\/src\/core-app\/main\.ts"/);
assert.doesNotMatch(alias, /src\/.*main/);
const redirect = alias.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(redirect);
for (const origin of ['http://localhost:5208', 'flame-lab://app']) {
  for (const [search, hash] of [
    ['', ''], ['?preset=bougie&tier=S', '#flame-core-v1=YWJj-_'],
    ['?scene=piece&keep=%2B%26', '#flame-core-v1=%2F%3D'],
  ]) {
    let target;
    runInNewContext(redirect, { window: { location: { search, hash, replace: (url) => { target = url; } } } });
    assert.equal(new URL(target, origin + '/next.html').href, origin + '/' + search + hash);
  }
}

// Execute the actual Electron entry and menu handlers with bounded shell doubles.
// GPU readiness and native rendering are checked separately in the browser.
const executable = electronSource.replace(/import[\s\S]*?from ['"][^'"]+['"];\n/g, '');
for (const [env, args, expected] of [
  [{}, [], 'flame-lab://app/index.html'],
  [{}, ['--entry=legacy.html'], 'flame-lab://app/legacy.html'],
  [{ FLAME_LAB_DEV_SERVER_URL: 'http://127.0.0.1:5208/?preset=bois' }, [], 'http://127.0.0.1:5208/?preset=bois'],
  [{ FLAME_LAB_DEV_SERVER_URL: 'http://127.0.0.1:5208/?quality=safe' }, ['--entry=legacy.html'], 'http://127.0.0.1:5208/legacy.html?quality=safe'],
  [{ FLAME_LAB_DEV_SERVER_URL: 'https://untrusted.example' }, [], 'flame-lab://app/index.html'],
]) {
  const windows = [];
  let menu;
  class Window {
    static getAllWindows() { return windows; }
    static getFocusedWindow() { return windows[0]; }
    constructor() {
      windows.push(this);
      this.webContents = {
        on() {}, once() {}, setWindowOpenHandler() {}, isDestroyed: () => false,
        getURL: () => this.url, send() {},
      };
    }
    loadURL(url) { this.url = url; return Promise.resolve(); }
    setWindowButtonPosition() {}
    on() {}
    once() {}
    isDestroyed() { return false; }
  }
  runInNewContext(executable, {
    app: { setName() {}, isPackaged: true, requestSingleInstanceLock: () => true,
      getAppPath: () => '/fixture', whenReady: () => ({ then: (fn) => fn() }), on() {} },
    BrowserWindow: Window, Menu: { buildFromTemplate: (value) => value, setApplicationMenu: (value) => { menu = value; } },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    session: { defaultSession: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, webRequest: { onHeadersReceived() {} } } },
    process: { argv: args, env, platform: 'darwin' },
    isAbsolute, relative, resolve, pathToFileURL, URL, console,
  });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].url, expected);
  const file = menu.find((item) => item.label === 'Fichier');
  file.submenu.find((item) => item.label === 'Ouvrir le labo legacy').click();
  assert.equal(new URL(windows[0].url).pathname, '/legacy.html');
  assert.equal(new URL(windows[0].url).search, '');
  file.submenu.find((item) => item.label === 'Ouvrir le studio').click();
  assert.equal(new URL(windows[0].url).pathname, '/index.html');
  assert.equal(windows.length, 1);
}

// Exercise the actual smoke probe: the first metric can precede React's ready commit.
const smokeProbe = electronSource.match(/executeJavaScript\(`([\s\S]*?)`\)/)?.[1];
assert.ok(smokeProbe);
let phase = 'warming';
let unsubscribed = 0;
const smoke = await runInNewContext(smokeProbe, {
  location: { pathname: '/index.html', href: 'flame-lab://app/index.html' },
  navigator: { gpu: { requestAdapter: async () => ({ info: { vendor: 'fixture' } }) }, userAgent: 'fixture' },
  document: {
    querySelector: () => ({ dataset: { phase } }),
    documentElement: { dataset: { flameLabDesktop: 'true' } },
  },
  window: { isSecureContext: true, __FLAME_CORE__: {
    onMetrics(callback) {
      queueMicrotask(() => {
        callback({ fps: 60, tier: 'M' });
        phase = 'ready';
        callback({ fps: 60, tier: 'M' });
      });
      return () => { unsubscribed += 1; };
    },
  } },
});
assert.equal(smoke.runtime.ready, true);
assert.equal(smoke.runtime.backend, 'FlameCoreV2');
assert.equal(unsubscribed, 1);

for (const name of await readdir(new URL('.', import.meta.url))) {
  if (!/^(run-|capture-|probe-).*\.mjs$/.test(name)) continue;
  const source = await read(`scripts/${name}`);
  assert.doesNotMatch(source, /flame-lab:\/\/app\/index\.html/, `${name}: cible Electron legacy implicite`);
  assert.doesNotMatch(source, /http:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:index\.html)?\?(?:quality|autorun|flameBaseline|flameCampaign)=/,
    `${name}: cible navigateur legacy implicite`);
  if (source.includes('electron.launch')) {
    assert.match(source, /args\s*:\s*\[\s*'\.', '--entry=legacy\.html'/, `${name}: URL initiale legacy explicite requise`);
  }
}
console.log('[default-entry] PASS: studio/legacy/bench, alias query/hash, Electron default/dev/menu in one window and explicit legacy campaign URLs.');
