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
  runInNewContext(executable, {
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
  });
  return {
    windows, registrations, events, get quit() { return quit; },
    ready() { ready = true; events.get('ready')?.(); onReady?.(); },
    emit: (name, ...parameters) => events.get(name)?.(...parameters),
    open(url) {
      let prevented = false;
      events.get('open-url')?.({ preventDefault: () => { prevented = true; } }, url);
      assert.equal(prevented, true, 'open-url must be handled before or after ready');
    },
  };
}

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

test('invalid external input never navigates; valid links always target the packaged studio', () => {
  const app = boot({ args: [invalid], env: { FLAME_LAB_DEV_SERVER_URL: 'http://127.0.0.1:5208/' } });
  app.ready();
  app.open(invalid);
  assert.deepEqual(app.windows[0].loads, ['http://127.0.0.1:5208/']);
  app.open(first);
  assert.equal(app.windows[0].loads.at(-1), first);
  const legacy = boot({ args: ['--entry=legacy.html', first] });
  legacy.ready();
  assert.deepEqual(legacy.windows[0].loads, [first]);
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

test('hash-only main-frame navigation reloads the studio to rerun C6 admission', async () => {
  const app = boot();
  app.ready();
  const window = app.windows[0];
  const navigate = window.rendererEvents.get('did-navigate-in-page');
  assert.equal(typeof navigate, 'function');
  navigate({}, first, false);
  navigate({}, latest, false);
  navigate({}, invalid, true);
  navigate({}, latest.replace('tier=XL', 'tier=unknown'), true);
  navigate({}, latest.split('#')[0], true);
  assert.equal(window.reloads, 0);
  navigate({}, first, true);
  assert.equal(window.reloads, 0, 'allow the hash navigation promise to settle first');
  await new Promise(setImmediate);
  assert.equal(window.reloads, 1);
  navigate({}, latest, true);
  assert.equal(window.reloads, 1, 'query-bearing hash navigation must also settle before reload');
  await new Promise(setImmediate);
  assert.equal(window.reloads, 2, 'studio queries must not prevent C6 readmission');
  navigate({}, latest, true);
  window.destroyed = true;
  await new Promise(setImmediate);
  assert.equal(window.reloads, 2, 'a closed window must not be reloaded');
});
