#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseDeepLinkUrl } from '../electron/deepLink.mjs';

const source = await readFile(new URL('../electron/main.mjs', import.meta.url), 'utf8');
const executable = source.replace(/import[\s\S]*?from ['"][^'"]+['"];\n/g, '');
const first = 'flame-lab://app/index.html#flame-core-v1=YWJj';
const latestInput = 'flame-lab://app/?tier=XL&preset=bois&scene=piece#flame-core-v1=ZGVm';
const latest = 'flame-lab://app/index.html?scene=piece&preset=bois&tier=XL#flame-core-v1=ZGVm';
const invalid = 'flame-lab://evil/index.html#flame-core-v1=YWJj';

// Execute the actual main entry and its event handlers, without native windows or GPU.
function boot({ args = [], packaged = true, platform = 'darwin', locked = true, env = {} } = {}) {
  const events = new Map();
  const windows = [];
  const registrations = [];
  let ready = false;
  let onReady;
  let quit = false;
  class Window {
    static getAllWindows() { return windows; }
    static getFocusedWindow() { return windows[0]; }
    constructor() {
      windows.push(this);
      this.loads = [];
      this.minimized = false;
      this.destroyed = false;
      this.rendererEvents = new Map();
      this.reloads = 0;
      this.webContents = {
        on: (name, callback) => this.rendererEvents.set(name, callback),
        once() {}, setWindowOpenHandler() {}, isDestroyed: () => this.destroyed,
        reload: () => { this.reloads += 1; },
        getURL: () => this.loads.at(-1), send() {}, openDevTools() {},
      };
    }
    loadURL(url) { this.loads.push(url); return Promise.resolve(); }
    setWindowButtonPosition() {}
    on() {}
    once() {}
    isDestroyed() { return this.destroyed; }
    isMinimized() { return this.minimized; }
    restore() { this.minimized = false; this.restored = true; }
    show() { this.shown = true; }
    focus() { this.focused = true; }
  }
  const context = {
    app: {
      setName() {}, isPackaged: packaged, getPath: () => '/fixture', setPath() {},
      requestSingleInstanceLock: () => locked, quit: () => { quit = true; },
      getAppPath: () => '/fixture', isReady: () => ready,
      setAsDefaultProtocolClient: (...parameters) => registrations.push(parameters),
      whenReady: () => ({ then: (callback) => { onReady = callback; } }),
      on: (name, callback) => events.set(name, callback),
    },
    BrowserWindow: Window, Menu: { buildFromTemplate: (value) => value, setApplicationMenu() {} },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    session: { defaultSession: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, webRequest: { onHeadersReceived() {} } } },
    process: { argv: ['/electron', '/fixture', ...args], execPath: '/electron', defaultApp: !packaged, env, platform },
    parseDeepLinkUrl, isAbsolute, relative, resolve, pathToFileURL, URL, console, setImmediate,
  };
  runInNewContext(executable, context);
  return {
    windows, registrations, events, get quit() { return quit; },
    deepLinkLoadUrl: context.deepLinkLoadUrl,
    parseDeepLinkNavigationUrl: context.parseDeepLinkNavigationUrl,
    ready() { ready = true; events.get('ready')?.(); onReady?.(); },
    emit: (name, ...parameters) => events.get(name)?.(...parameters),
    open(url) {
      let prevented = false;
      events.get('open-url')?.({ preventDefault: () => { prevented = true; } }, url);
      assert.equal(prevented, true, 'open-url must be handled before or after ready');
    },
  };
}

test('pure load mapping preserves the canonical path, query and opaque fragment on allowed development origins', () => {
  const { deepLinkLoadUrl } = boot();
  for (const target of [first, latest]) {
    assert.equal(deepLinkLoadUrl(target), target);
    assert.equal(deepLinkLoadUrl(target, null), target);
    for (const [developmentUrl, origin] of [
      ['http://127.0.0.1:5208/', 'http://127.0.0.1:5208'],
      ['http://localhost:5208/?preset=bougie', 'http://localhost:5208'],
      ['http://[::1]:5208/legacy.html?quality=safe#old', 'http://[::1]:5208'],
    ]) {
      assert.equal(deepLinkLoadUrl(target, developmentUrl), target.replace('flame-lab://app', origin));
    }
  }
  for (const developmentUrl of [
    'https://example.com/', 'http://example.com/', 'https://localhost:5208/',
    'http://127.0.0.1.evil:5208/', 'http://localhost:5208@evil/',
    'file:///fixture/', 'flame-lab://app/', 'invalid', '',
  ]) assert.throws(() => deepLinkLoadUrl(latest, developmentUrl), /Development URL is not allowed/);
  for (const target of [invalid, latestInput, latest.replace('tier=XL', 'tier=unknown'), null, undefined]) {
    assert.throws(() => deepLinkLoadUrl(target, 'http://localhost:5208/'), /Expected a canonical deep link/);
  }
});

test('pure navigation recognition applies the unchanged strict envelope to the active development origin only', () => {
  const { parseDeepLinkNavigationUrl } = boot();
  const developmentUrl = 'http://localhost:5208/?preset=bougie';
  assert.equal(parseDeepLinkNavigationUrl(first), first);
  assert.equal(parseDeepLinkNavigationUrl(first, developmentUrl), first);
  assert.equal(parseDeepLinkNavigationUrl(latestInput.replace('flame-lab://app', 'http://localhost:5208'), developmentUrl), latest);
  for (const rawUrl of [
    first.replace('flame-lab://app', 'http://localhost:5208'),
    latest.replace('flame-lab://app', 'http://localhost:5208'),
  ]) {
    assert.equal(parseDeepLinkNavigationUrl(rawUrl), null, 'development recognition must be explicitly enabled');
    assert.equal(parseDeepLinkNavigationUrl(rawUrl, 'http://example.com/'), null);
    assert.equal(parseDeepLinkNavigationUrl(rawUrl, developmentUrl), rawUrl.replace('http://localhost:5208', 'flame-lab://app'));
  }
  for (const rawUrl of [
    null, undefined, 'invalid',
    ...['http://example.com', 'http://localhost:5209', 'http://127.0.0.1:5208',
      'https://localhost:5208', 'http://localhost:5208.evil', 'http://localhost:5208@evil']
      .map((origin) => first.replace('flame-lab://app', origin)),
    ...['/legacy.html', '/core.html', '/sub/../index.html', '/./index.html', '/%69ndex.html', '//index.html']
      .map((path) => `http://localhost:5208${path}#flame-core-v1=YWJj`),
    'http://localhost:5208/index.html?unknown=bois#flame-core-v1=YWJj',
    'http://localhost:5208/index.html?pr%65set=bois#flame-core-v1=YWJj',
    'http://localhost:5208/index.html#flame-core-v1=YWJj\n',
  ]) assert.equal(parseDeepLinkNavigationUrl(rawUrl, developmentUrl), null, String(rawUrl));
});

test('macOS open-url received before ready opens the queued scene on the first load', () => {
  const app = boot();
  app.open(first);
  app.open(latestInput);
  app.open(invalid);
  assert.equal(app.windows.length, 0);
  app.ready();
  assert.equal(app.windows.length, 1);
  assert.deepEqual(app.windows[0].loads, [latest]);
});

test('open-url reuses and restores the existing window, and recreates a closed macOS window', () => {
  const app = boot();
  app.ready();
  const window = app.windows[0];
  window.minimized = true;
  app.open(first);
  assert.equal(app.windows.length, 1);
  assert.deepEqual(window.loads, ['flame-lab://app/index.html', first]);
  assert.ok(window.restored && window.shown && window.focused);
  app.open(invalid);
  assert.equal(window.loads.length, 2);
  window.destroyed = true;
  app.windows.length = 0;
  app.open(latestInput);
  assert.equal(app.windows.length, 1);
  assert.deepEqual(app.windows[0].loads, [latest]);
});

test('Windows/Linux accept startup argv and second-instance arguments in any position', () => {
  for (const platform of ['win32', 'linux']) {
    const app = boot({ platform, args: ['--flag', first, invalid, '--tail'] });
    app.ready();
    const window = app.windows[0];
    assert.deepEqual(window.loads, [first]);
    app.emit('second-instance', {}, ['/app', invalid, latestInput, '--tail']);
    assert.deepEqual(window.loads, [first, latest]);
    app.emit('second-instance', {}, ['/app', invalid, 'https://example.com']);
    assert.deepEqual(window.loads, [first, latest]);
    assert.equal(app.windows.length, 1);
    const startup = boot({ platform, args: [latestInput] });
    startup.ready();
    assert.deepEqual(startup.windows[0].loads, [latest]);
  }
  const early = boot({ platform: 'win32' });
  early.emit('second-instance', {}, ['/app', first]);
  early.ready();
  assert.deepEqual(early.windows[0].loads, [first]);
});

test('development links use the active origin and invalid external input never navigates', () => {
  const app = boot({ args: [invalid], env: { FLAME_LAB_DEV_SERVER_URL: 'http://127.0.0.1:5208/' } });
  app.ready();
  app.open(invalid);
  assert.deepEqual(app.windows[0].loads, ['http://127.0.0.1:5208/']);
  app.open(first);
  assert.equal(app.windows[0].loads.at(-1), 'http://127.0.0.1:5208/index.html#flame-core-v1=YWJj');
  const legacy = boot({ args: ['--entry=legacy.html', first] });
  legacy.ready();
  assert.deepEqual(legacy.windows[0].loads, [first]);
});

test('development routing translates queued, startup, second-instance and recreated-window links at load time', () => {
  const env = { FLAME_LAB_DEV_SERVER_URL: 'http://localhost:5208/?preset=bougie#old' };
  const mappedFirst = first.replace('flame-lab://app', 'http://localhost:5208');
  const mappedLatest = latest.replace('flame-lab://app', 'http://localhost:5208');
  const app = boot({ packaged: false, env });
  app.open(first);
  app.open(latestInput);
  app.open(invalid);
  app.ready();
  const window = app.windows[0];
  assert.deepEqual(window.loads, [mappedLatest]);
  app.open(first);
  app.emit('second-instance', {}, ['/app', latestInput]);
  assert.deepEqual(window.loads, [mappedLatest, mappedFirst, mappedLatest]);
  window.destroyed = true;
  app.windows.length = 0;
  app.open(first);
  assert.deepEqual(app.windows[0].loads, [mappedFirst]);
  for (const platform of ['win32', 'linux']) {
    const startup = boot({ packaged: false, platform, env, args: [latestInput] });
    startup.ready();
    assert.deepEqual(startup.windows[0].loads, [mappedLatest]);
  }
  for (const developmentUrl of ['http://example.com/', 'https://localhost:5208/', 'invalid']) {
    const denied = boot({ env: { FLAME_LAB_DEV_SERVER_URL: developmentUrl }, args: [first] });
    denied.ready();
    denied.open(latestInput);
    assert.deepEqual(denied.windows[0].loads, [first, latest]);
  }
});

test('development navigation guard accepts the exact active origin, including mapped links, and rejects foreign origins', () => {
  for (const developmentUrl of ['http://127.0.0.1:5208/', 'http://localhost:5208/?preset=bougie', 'http://[::1]:5208/legacy.html']) {
    const app = boot({ env: { FLAME_LAB_DEV_SERVER_URL: developmentUrl } });
    app.ready();
    const navigate = app.windows[0].rendererEvents.get('will-navigate');
    const origin = new URL(developmentUrl).origin;
    for (const url of [developmentUrl, first.replace('flame-lab://app', origin), latest.replace('flame-lab://app', origin)]) {
      let prevented = false;
      navigate({ preventDefault: () => { prevented = true; } }, url);
      assert.equal(prevented, false, url);
    }
    for (const url of [
      'https://example.com/', 'http://localhost:5209/', 'http://localhost.evil:5208/',
      'http://localhost:5208@evil/', `${origin}0/index.html`, 'invalid',
    ]) {
      let prevented = false;
      navigate({ preventDefault: () => { prevented = true; } }, url);
      assert.equal(prevented, true, url);
    }
  }
});

test('register the packaged protocol and the development executable/app path only for the lock holder', () => {
  const packaged = boot();
  packaged.ready();
  assert.deepEqual(packaged.registrations, [['flame-lab']]);
  const dev = boot({ packaged: false });
  dev.ready();
  assert.equal(JSON.stringify(dev.registrations), JSON.stringify([['flame-lab', '/electron', ['/fixture']]]));
  const duplicate = boot({ locked: false, args: [first] });
  duplicate.ready();
  assert.ok(duplicate.quit);
  assert.equal(duplicate.windows.length, 0);
  assert.equal(duplicate.registrations.length, 0);
});

for (const developmentUrl of [null, 'http://localhost:5208/', 'http://127.0.0.1:5208/?preset=bougie', 'http://[::1]:5208/legacy.html']) {
  test(`hash-only main-frame navigation reruns C6 admission on ${developmentUrl ?? 'the packaged origin'}`, async () => {
    const app = boot({ env: developmentUrl ? { FLAME_LAB_DEV_SERVER_URL: developmentUrl } : {} });
    app.ready();
    const window = app.windows[0];
    const navigate = window.rendererEvents.get('did-navigate-in-page');
    const mappedFirst = developmentUrl ? first.replace('flame-lab://app', new URL(developmentUrl).origin) : first;
    const mappedLatest = developmentUrl ? latest.replace('flame-lab://app', new URL(developmentUrl).origin) : latest;
    assert.equal(typeof navigate, 'function');
    navigate({}, mappedFirst, false);
    navigate({}, mappedLatest, false);
    navigate({}, invalid, true);
    navigate({}, mappedLatest.replace('tier=XL', 'tier=unknown'), true);
    navigate({}, mappedLatest.split('#')[0], true);
    navigate({}, first.replace('flame-lab://app', 'http://localhost:5209'), true);
    navigate({}, first.replace('flame-lab://app', 'http://example.com'), true);
    await new Promise(setImmediate);
    assert.equal(window.reloads, 0);
    navigate({}, mappedFirst, true);
    assert.equal(window.reloads, 0, 'allow the hash navigation promise to settle first');
    await new Promise(setImmediate);
    assert.equal(window.reloads, 1);
    navigate({}, mappedLatest, true);
    assert.equal(window.reloads, 1, 'query-bearing hash navigation must also settle before reload');
    await new Promise(setImmediate);
    assert.equal(window.reloads, 2, 'studio queries must not prevent C6 readmission');
    navigate({}, mappedLatest, true);
    window.destroyed = true;
    await new Promise(setImmediate);
    assert.equal(window.reloads, 2, 'a closed window must not be reloaded');
  });
}
