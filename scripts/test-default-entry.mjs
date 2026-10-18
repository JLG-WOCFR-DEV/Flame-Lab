#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [studio, legacy, alias, bench, electronSource, appShell] = await Promise.all([
  read('index.html'), read('legacy.html'), read('next.html'), read('core.html'), read('electron/main.mjs'),
  read('src/app/AppShell.tsx'),
]);
assert.match(studio, /src="\/src\/app\/main\.tsx"/);
assert.match(legacy, /src="\/src\/main\.tsx"/);
assert.match(bench, /src="\/src\/core-app\/main\.ts"/);
const firstFrameModule = bench.match(/<script\b[^>]*\bsrc="([^"]*firstFrameMark\.ts)"[^>]*>/)?.[1];
assert.equal(firstFrameModule, './src/core-app/firstFrameMark.ts');
assert.ok(bench.indexOf(firstFrameModule) < bench.indexOf('/src/core-app/main.ts'),
  'Le marqueur doit être chargé avant le module principal du banc');
const frameCallbacks = [];
const marks = [];
runInNewContext(await read(firstFrameModule), {
  requestAnimationFrame: (callback) => { frameCallbacks.push(callback); },
  performance: { mark: (name) => { marks.push(name); } },
});
assert.equal(frameCallbacks.length, 1, 'Un seul premier rAF doit être demandé');
assert.deepEqual(marks, [], 'Le marqueur doit attendre le premier rAF');
frameCallbacks[0]();
assert.deepEqual(marks, ['flame-core:bench:first-frame']);
assert.match(await read('src/core-app/bench.ts'),
  /performance\.measure\('flame-core:bench:first-frame-to-live', 'flame-core:bench:first-frame', 'flame-core:bench:preview-hidden'\)/,
  'Le banc doit toujours mesurer le délai depuis ce marqueur');
assert.doesNotMatch(alias, /src\/.*main/);
const aliasModule = alias.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"[^>]*>/)?.[1];
assert.equal(aliasModule, './src/app/nextAlias.ts');
const redirect = await read(aliasModule);
const fallback = alias.match(/<a\b[^>]*\bhref="([^"]+)"/)?.[1];
const wordmark = appShell.match(/<a\b[^>]*\bclassName="wordmark"[^>]*\bhref="([^"]+)"/)?.[1];
for (const [label, href] of [['secours', fallback], ['logo', wordmark]]) {
  assert.ok(['./', './index.html', 'index.html'].includes(href), `${label}: entrée studio relative requise`);
}
for (const base of ['http://localhost:5199/', 'http://localhost:5199/studio/', 'flame-lab://app/']) {
  const aliasUrl = new URL('next.html', base);
  for (const href of [fallback, wordmark]) {
    assert.ok([base, base + 'index.html'].includes(new URL(href, aliasUrl).href));
  }
  for (const [search, hash] of [
    ['', ''], ['?scene=bougie', ''], ['', '#flame-core-v1=YWJj-_'],
    ['?preset=bougie&tier=S', '#flame-core-v1=YWJj-_'],
    ['?scene=piece&keep=%2B%26', '#flame-core-v1=%2F%3D'],
  ]) {
    let target;
    runInNewContext(redirect, { window: { location: { search, hash, replace: (url) => { target = url; } } } });
    assert.ok(target.startsWith('./'), 'La redirection doit rester relative au dossier de next.html');
    assert.equal(new URL(target, aliasUrl).href, base + search + hash);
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
  let packagedProtocol;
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
    protocol: { registerSchemesAsPrivileged() {}, handle(_scheme, handler) { packagedProtocol = handler; } },
    net: { fetch: async (url) => url },
    session: { defaultSession: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, webRequest: { onHeadersReceived() {} } } },
    process: { argv: args, env, platform: 'darwin' },
    isAbsolute, relative, resolve, pathToFileURL, URL, console,
  });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].url, expected);
  for (const path of ['', 'index.html']) {
    assert.equal(await packagedProtocol({ url: `flame-lab://app/${path}?scene=piece#flame-core-v1=YWJj` }),
      pathToFileURL(resolve('/fixture', 'dist', 'index.html')).href, 'Les deux URL studio doivent servir dist/index.html');
  }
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
// Electron's CSP requires external scripts on every root page it can serve.
for (const name of (await readdir(new URL('../', import.meta.url))).filter((name) => name.endsWith('.html'))) {
  for (const [, attributes, body] of (await read(name)).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    assert.match(attributes, /(?:^|\s)src\s*=\s*["'][^"']+["']/i, `${name}: script inline interdit par la CSP Electron`);
    assert.equal(body.trim(), '', `${name}: le JavaScript doit rester dans le fichier externe`);
  }
}
console.log('[default-entry] PASS: external root scripts, relative studio links, alias query/hash over HTTP and flame-lab, packaged root/index and Electron default/dev/menu.');
