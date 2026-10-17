#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  const [packageSource, mainSource, preloadSource, entitlementsSource, iconSource, viteSource] = await Promise.all([
    readFile(join(rootDir, 'package.json'), 'utf8'),
    readFile(join(rootDir, 'electron', 'main.mjs'), 'utf8'),
    readFile(join(rootDir, 'electron', 'preload.cjs'), 'utf8'),
    readFile(join(rootDir, 'build', 'electron', 'entitlements.mac.plist'), 'utf8'),
    readFile(join(rootDir, 'build', 'electron', 'icon.svg'), 'utf8'),
    readFile(join(rootDir, 'vite.config.ts'), 'utf8'),
  ]);
  const packageJson = JSON.parse(packageSource);

  assert(packageJson.main === 'electron/main.mjs', 'Electron main entry is missing');
  assert(packageJson.devDependencies?.electron === '44.0.0', 'Electron must remain exactly pinned');
  assert(packageJson.devDependencies?.['electron-builder'] === '26.15.7', 'electron-builder must remain exactly pinned');
  for (const script of ['desktop:build', 'desktop:dev', 'desktop:smoke', 'desktop:package', 'desktop:dist']) {
    assert(typeof packageJson.scripts?.[script] === 'string', `Missing ${script} script`);
  }
  assert(packageJson.build?.asar === true, 'Packaged desktop application must use ASAR');
  assert(packageJson.build?.mac?.hardenedRuntime === true, 'macOS hardened runtime must stay enabled');
  assert(packageJson.build?.mac?.icon === 'build/electron/icon.png', 'macOS application icon is missing');
  assert(packageJson.build?.files?.includes('dist/**/*'), 'Desktop bundle must include the Vite output');
  assert(packageJson.build?.files?.includes('electron/**/*'), 'Desktop bundle must include the Electron shell');

  for (const expected of [
    'protocol.registerSchemesAsPrivileged',
    'secure: true',
    'protocol.handle(APP_SCHEME',
    'setPermissionRequestHandler',
    'setPermissionCheckHandler',
    "contextIsolation: true",
    "nodeIntegration: false",
    "sandbox: true",
    "webSecurity: true",
    "setWindowOpenHandler",
    "will-navigate",
    "will-attach-webview",
    'requestSingleInstanceLock',
    "render-process-gone",
    "minWidth: 840",
    "waitUntilReady(40_000)",
    "getRuntimeHealth()",
    'readinessMs',
    "label: 'Fichier'",
    "label: 'Simulation'",
  ]) {
    assert(mainSource.includes(expected), `Electron security contract missing: ${expected}`);
  }
  assert(!mainSource.includes('disableHardwareAcceleration'), 'Hardware acceleration must stay enabled for WebGPU');
  assert(!mainSource.includes('experimentalFeatures: true'), 'Experimental Blink features must stay disabled');
  assert(!mainSource.includes('await app.whenReady()'), 'Top-level await would deadlock Electron readiness');
  assert(preloadSource.includes("contextBridge.exposeInMainWorld('flameLabDesktop'"), 'Minimal desktop bridge is missing');
  assert(preloadSource.includes('ALLOWED_DESKTOP_COMMANDS'), 'Desktop commands must remain allow-listed');
  assert(preloadSource.includes('ipcRenderer.on(DESKTOP_COMMAND_CHANNEL'), 'Desktop command listener is missing');
  assert(preloadSource.includes('ipcRenderer.removeListener(DESKTOP_COMMAND_CHANNEL'), 'Desktop command cleanup is missing');
  assert(!preloadSource.includes('ipcRenderer.send('), 'Renderer must not send arbitrary desktop IPC');
  assert(!preloadSource.includes('ipcRenderer.invoke('), 'Renderer must not invoke arbitrary desktop IPC');
  assert(!preloadSource.includes("exposeInMainWorld('ipcRenderer'"), 'Raw Electron IPC must never be exposed');
  assert(mainSource.includes("script-src 'self' 'wasm-unsafe-eval'"), 'CSP must allow WebAssembly without allowing generic eval');
  assert(!mainSource.includes("script-src 'self' 'unsafe-eval'"), 'CSP must never allow generic eval');
  assert(viteSource.includes('strip-dialkit-remote-font'), 'DialKit remote font stripping is missing');
  assert(viteSource.includes('fonts.googleapis.com'), 'DialKit remote font source contract is missing');
  assert(entitlementsSource.includes('com.apple.security.cs.allow-jit'), 'macOS JIT entitlement is missing');
  assert(iconSource.includes('viewBox="0 0 1024 1024"'), 'macOS source icon must remain 1024 × 1024');

  // The default studio must handle every command its menu sends (PR #1 review).
  const studioMenu = mainSource.slice(mainSource.indexOf('function studioMenuTemplate()'), mainSource.indexOf('function legacyMenuTemplate()'));
  assert(studioMenu.length > 0, 'Studio menu template is missing');
  const studioMenuCommands = [...studioMenu.matchAll(/sendDesktopCommand\('([a-z0-9-]+)'\)/g)].map((match) => match[1]);
  const studioCommandSource = await readFile(join(rootDir, 'src', 'app', 'useDesktopCommands.ts'), 'utf8');
  const actionBarSource = await readFile(join(rootDir, 'src', 'app', 'ActionBar.tsx'), 'utf8');
  for (const command of studioMenuCommands) {
    assert(studioCommandSource.includes(`'${command}'`), `Studio menu sends ${command} but the studio does not handle it`);
  }
  assert(actionBarSource.includes('useDesktopCommands('), 'Studio must subscribe to desktop menu commands');
  assert(mainSource.includes("'did-navigate'") && mainSource.includes('isLegacyEntryUrl('), 'Desktop menu must follow the displayed entry');

  console.log('[desktop:check] secure custom protocol, sandboxed renderer, WebGPU acceleration and macOS packaging contracts verified.');
}

main().catch((error) => {
  console.error(`[desktop:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
