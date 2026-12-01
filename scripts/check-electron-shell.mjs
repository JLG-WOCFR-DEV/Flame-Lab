#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDeepLinkUrl } from '../electron/deepLink.mjs';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  const [packageSource, mainSource, preloadSource, entitlementsSource, iconSource, viteSource, deepLinkSource] = await Promise.all([
    readFile(join(rootDir, 'package.json'), 'utf8'),
    readFile(join(rootDir, 'electron', 'main.mjs'), 'utf8'),
    readFile(join(rootDir, 'electron', 'preload.cjs'), 'utf8'),
    readFile(join(rootDir, 'build', 'electron', 'entitlements.mac.plist'), 'utf8'),
    readFile(join(rootDir, 'build', 'electron', 'icon.svg'), 'utf8'),
    readFile(join(rootDir, 'vite.config.ts'), 'utf8'),
    readFile(join(rootDir, 'electron', 'deepLink.mjs'), 'utf8'),
  ]);
  const packageJson = JSON.parse(packageSource);

  assert(packageJson.main === 'electron/main.mjs', 'Electron main entry is missing');
  assert(packageJson.devDependencies?.electron === '45.5.0', 'Electron must remain exactly pinned');
  assert(packageJson.devDependencies?.['electron-builder'] === '26.15.7', 'electron-builder must remain exactly pinned');
  for (const script of ['desktop:build', 'desktop:dev', 'desktop:smoke', 'desktop:package', 'desktop:dist']) {
    assert(typeof packageJson.scripts?.[script] === 'string', `Missing ${script} script`);
  }
  assert(packageJson.build?.asar === true, 'Packaged desktop application must use ASAR');
  assert(packageJson.build?.mac?.hardenedRuntime === true, 'macOS hardened runtime must stay enabled');
  assert(packageJson.build?.mac?.icon === 'build/electron/icon.png', 'macOS application icon is missing');
  assert(packageJson.build?.files?.includes('dist/**/*'), 'Desktop bundle must include the Vite output');
  assert(packageJson.build?.files?.includes('electron/**/*'), 'Desktop bundle must include the Electron shell');
  assert(packageJson.build?.protocols?.some((entry) => entry.name === 'Flame Lab' && entry.schemes?.includes('flame-lab')),
    'macOS packaging must declare the flame-lab desktop protocol');
  assert(packageJson.scripts?.['desktop:check']?.includes('scripts/test-electron-deep-link.mjs'),
    'Desktop checks must execute the URL validator tests');
  for (const expected of [
    "from './deepLink.mjs'", 'app.setAsDefaultProtocolClient(APP_SCHEME)',
    'app.setAsDefaultProtocolClient(APP_SCHEME, process.execPath, [resolve(process.argv[1])])',
    "app.on('open-url'", "app.on('second-instance', (_event, commandLine)",
    'handleDeepLinkArguments(process.argv)', 'handleDeepLinkArguments(commandLine)',
    'parseDeepLinkUrl(rawUrl)', 'pendingDeepLink', 'event.preventDefault()',
    'isAllowedDevelopmentUrl(process.env.FLAME_LAB_DEV_SERVER_URL)',
    "'did-navigate-in-page'", 'isMainFrame && parseDeepLinkNavigationUrl(url, developmentUrl) !== null',
  ]) assert(mainSource.includes(expected), `Desktop deep-link contract missing: ${expected}`);
  assert([...mainSource.matchAll(/window\.loadURL\(deepLinkLoadUrl\(target, developmentUrl\)\)/g)].length === 2,
    'Immediate and queued deep links must both map to the validated development origin at load time');
  assert(mainSource.indexOf("app.on('open-url'") < mainSource.indexOf('app.whenReady()'),
    'macOS open-url listener must be installed before readiness');
  assert(deepLinkSource.includes('MAX_DEEP_LINK_LENGTH = 16_384') && deepLinkSource.includes('rawUrl.length > MAX_DEEP_LINK_LENGTH'),
    'Incoming deep-link URLs must be bounded before matching');
  assert(parseDeepLinkUrl('flame-lab://app/?tier=M&preset=bois&scene=piece#flame-core-v1=YWJj')
    === 'flame-lab://app/index.html?scene=piece&preset=bois&tier=M#flame-core-v1=YWJj',
    'Deep links must target only the canonical studio URL');
  assert(!/JSON\.parse|decodeURIComponent|\batob\s*\(|\beval\s*\(/.test(deepLinkSource),
    'Desktop URL validation must not decode or interpret the scene document');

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
    "core.onMetrics(",
    "backend: 'FlameCoreV2'",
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
  assert(!/script-src[^"\n]*'unsafe-inline'/.test(mainSource), 'CSP must never allow inline scripts');
  for (const name of (await readdir(rootDir)).filter((name) => name.endsWith('.html'))) {
    const html = await readFile(join(rootDir, name), 'utf8');
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      assert(/(?:^|\s)src\s*=\s*["'][^"']+["']/i.test(attributes) && body.trim() === '',
        `${name}: served pages must use external scripts to comply with the Electron CSP`);
    }
  }
  assert(entitlementsSource.includes('com.apple.security.cs.allow-jit'), 'macOS JIT entitlement is missing');
  assert(iconSource.includes('viewBox="0 0 1024 1024"'), 'macOS source icon must remain 1024 × 1024');

  // The default studio must handle every command its menu sends (PR #1 review).
  const studioMenu = mainSource.slice(mainSource.indexOf('function studioMenuTemplate()'), mainSource.indexOf('function installNavigationGuards('));
  assert(studioMenu.length > 0, 'Studio menu template is missing');
  const studioMenuCommands = [...studioMenu.matchAll(/sendDesktopCommand\('([a-z0-9-]+)'\)/g)].map((match) => match[1]);
  const studioCommandSource = await readFile(join(rootDir, 'src', 'app', 'useDesktopCommands.ts'), 'utf8');
  const actionBarSource = await readFile(join(rootDir, 'src', 'app', 'ActionBar.tsx'), 'utf8');
  for (const command of studioMenuCommands) {
    assert(studioCommandSource.includes(`'${command}'`), `Studio menu sends ${command} but the studio does not handle it`);
  }
  assert(actionBarSource.includes('useDesktopCommands('), 'Studio must subscribe to desktop menu commands');
  assert(!mainSource.includes('legacyMenuTemplate') && !mainSource.includes('Ouvrir le labo legacy'), 'Legacy menu must be absent');
  assert(/input: \{\s*index: 'index\.html', core: 'core\.html', next: 'next\.html', flamme2d: 'flamme2d\.html',\s*\.\.\.\(mode === 'sites' \? \{ palette: 'palette\.html' \} : \{\}\),\s*\}/.test(viteSource),
    'Build the root-relative v2 entries and reserve the palette prototype for Sites');

  console.log('[desktop:check] secure protocol, validated desktop deep links, sandboxed renderer, WebGPU and macOS packaging contracts verified.');
}

main().catch((error) => {
  console.error(`[desktop:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
