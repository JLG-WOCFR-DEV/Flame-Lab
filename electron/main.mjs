import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  net,
  protocol,
  session,
  shell,
} from 'electron';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_SCHEME = 'flame-lab';
const APP_HOST = 'app';
const APP_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;
const SMOKE_TEST = process.argv.includes('--smoke-test');
const DESKTOP_COMMAND_CHANNEL = 'flame-lab:command';
const DESKTOP_COMMANDS = new Set([
  'capture',
  'export-scene',
  'export-scene-fields',
  'look-60hz',
  'mode-creation',
  'mode-lab',
  'new-scene',
  'open-help',
  'open-palette',
  'reset-runtime',
  'restore-scene-local',
  'save-scene-local',
  'toggle-pause',
  'toggle-profiler',
]);
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

app.setName('Flame Lab');
if (!app.isPackaged) {
  const validationUserDataDirectory = process.env.FLAME_LAB_VALIDATION_USER_DATA_DIR?.trim();
  app.setPath(
    'userData',
    validationUserDataDirectory
      ? resolve(validationUserDataDirectory)
      : resolve(app.getPath('appData'), 'Flame Lab Development'),
  );
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();

const smokeBootTimeout = SMOKE_TEST
  ? setTimeout(() => {
    console.error('[desktop:smoke] application readiness timeout');
    app.exit(1);
  }, 75_000)
  : null;
if (SMOKE_TEST) console.log('[desktop:smoke] boot');

if (hasSingleInstanceLock) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

function isTrustedAppUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST;
  } catch {
    return false;
  }
}

function isAllowedDevelopmentUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:'
      && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function resolvePackagedAsset(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== APP_HOST) return null;

  const decodedPath = decodeURIComponent(parsed.pathname || '/');
  const relativeRequestPath = decodedPath === '/'
    ? 'index.html'
    : decodedPath.replace(/^\/+/, '');
  const distRoot = resolve(app.getAppPath(), 'dist');
  const assetPath = resolve(distRoot, relativeRequestPath);
  const relativeAssetPath = relative(distRoot, assetPath);
  if (
    relativeAssetPath === ''
    || relativeAssetPath.startsWith('..')
    || isAbsolute(relativeAssetPath)
  ) {
    return null;
  }
  return assetPath;
}

function installPackagedProtocol() {
  protocol.handle(APP_SCHEME, (request) => {
    try {
      const assetPath = resolvePackagedAsset(request.url);
      if (!assetPath) {
        return new Response('Not found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      return net.fetch(pathToFileURL(assetPath).toString());
    } catch {
      return new Response('Bad request', {
        status: 400,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
  });
}

function installSessionGuards() {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionCheckHandler(() => false);
  defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  defaultSession.webRequest.onHeadersReceived(
    { urls: [`${APP_SCHEME}://*/*`] },
    (details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [CONTENT_SECURITY_POLICY],
        },
      });
    },
  );
}

function sendDesktopCommand(command) {
  if (!DESKTOP_COMMANDS.has(command)) return;
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send(DESKTOP_COMMAND_CHANNEL, command);
}

function installApplicationMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Flame Lab',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Comprendre Flame Lab…',
          click: () => sendDesktopCommand('open-help'),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Fichier',
      submenu: [
        {
          label: 'Nouvelle scène',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendDesktopCommand('new-scene'),
        },
        { type: 'separator' },
        {
          label: 'Sauvegarder dans Flame Lab',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendDesktopCommand('save-scene-local'),
        },
        {
          label: 'Restaurer la sauvegarde locale',
          click: () => sendDesktopCommand('restore-scene-local'),
        },
        { type: 'separator' },
        {
          label: 'Exporter la scène…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendDesktopCommand('export-scene'),
        },
        {
          label: 'Exporter la scène avec les champs…',
          click: () => sendDesktopCommand('export-scene-fields'),
        },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Simulation',
      submenu: [
        {
          label: 'Pause / Reprendre',
          click: () => sendDesktopCommand('toggle-pause'),
        },
        {
          label: 'Appliquer le preset 60 Hz',
          click: () => sendDesktopCommand('look-60hz'),
        },
        {
          label: 'Réinitialiser les champs',
          click: () => sendDesktopCommand('reset-runtime'),
        },
        { type: 'separator' },
        {
          label: 'Capture haute qualité…',
          click: () => sendDesktopCommand('capture'),
        },
      ],
    },
    {
      label: 'Présentation',
      submenu: [
        {
          label: 'Palette de commandes…',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendDesktopCommand('open-palette'),
        },
        {
          label: 'Mode Création',
          click: () => sendDesktopCommand('mode-creation'),
        },
        {
          label: 'Mode Labo',
          click: () => sendDesktopCommand('mode-lab'),
        },
        {
          label: 'Afficher / masquer le profiler',
          click: () => sendDesktopCommand('toggle-profiler'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Guide de l’application et des flammes',
          click: () => sendDesktopCommand('open-help'),
        },
      ],
    },
  ]));
}

function installNavigationGuards(window, developmentUrl) {
  const isAllowedNavigation = (rawUrl) => (
    isTrustedAppUrl(rawUrl)
    || (developmentUrl !== null && rawUrl.startsWith(developmentUrl))
  );

  window.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedNavigation(navigationUrl)) event.preventDefault();
  });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') void shell.openExternal(parsed.toString());
    } catch {
      // Invalid or unsafe URLs are denied below.
    }
    return { action: 'deny' };
  });
}

async function runSmokeTest(window) {
  const readinessStartedAt = performance.now();
  const timeout = setTimeout(() => {
    console.error('[desktop:smoke] timeout');
    app.exit(1);
  }, 60_000);

  try {
    const report = await window.webContents.executeJavaScript(`(async () => {
      for (let index = 0; index < 80 && !document.querySelector('.app-shell'); index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      let runtime = null;
      for (let index = 0; index < 120 && !window.__FLAME_LAB_TEST_API__; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (window.__FLAME_LAB_TEST_API__) {
        await window.__FLAME_LAB_TEST_API__.waitUntilReady(40_000);
        await new Promise((resolve) => setTimeout(resolve, 1_200));
        const health = window.__FLAME_LAB_TEST_API__.getRuntimeHealth();
        runtime = {
          ready: health.ready,
          backend: health.backend,
          quality: health.quality,
          fps: health.fps,
          frameCpuP95Ms: health.frameCpuP95Ms,
          gpuComputeP95Ms: health.gpuComputeP95Ms,
          gpuRenderP95Ms: health.gpuRenderP95Ms,
          gpuTimingStatus: health.gpuTimingStatus,
          bottleneck: health.bottleneck,
          deviceLost: health.deviceLost,
        };
      }
      return {
        url: location.href,
        secureContext: window.isSecureContext,
        webgpu: Boolean(navigator.gpu),
        adapter: adapter ? {
          vendor: adapter.info?.vendor ?? null,
          architecture: adapter.info?.architecture ?? null,
          device: adapter.info?.device ?? null,
          description: adapter.info?.description ?? null,
          isFallbackAdapter: adapter.info?.isFallbackAdapter ?? false,
        } : null,
        rendererMounted: Boolean(document.querySelector('.app-shell')),
        desktopMarker: document.documentElement.dataset.flameLabDesktop === 'true',
        runtime,
        userAgent: navigator.userAgent,
      };
    })()`);
    report.readinessMs = Math.round(performance.now() - readinessStartedAt);
    const succeeded = report.secureContext
      && report.webgpu
      && report.adapter !== null
      && report.rendererMounted
      && report.desktopMarker
      && report.runtime?.ready === true
      && report.runtime.deviceLost === false
      && report.runtime.fps > 0;
    console.log(`[desktop:smoke] ${JSON.stringify({ succeeded, ...report })}`);
    clearTimeout(timeout);
    if (smokeBootTimeout) clearTimeout(smokeBootTimeout);
    app.exit(succeeded ? 0 : 1);
  } catch (error) {
    clearTimeout(timeout);
    if (smokeBootTimeout) clearTimeout(smokeBootTimeout);
    console.error(`[desktop:smoke] ${error instanceof Error ? error.stack : String(error)}`);
    app.exit(1);
  }
}

function createMainWindow() {
  const developmentUrl = isAllowedDevelopmentUrl(process.env.FLAME_LAB_DEV_SERVER_URL)
    ? process.env.FLAME_LAB_DEV_SERVER_URL
    : null;
  const window = new BrowserWindow({
    title: 'Flame Lab',
    width: 1600,
    height: 1000,
    minWidth: 840,
    minHeight: 640,
    show: false,
    backgroundColor: '#060608',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: resolve(app.getAppPath(), 'electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.setWindowButtonPosition({ x: 14, y: 16 });
  installNavigationGuards(window, developmentUrl);
  window.once('ready-to-show', () => {
    if (!SMOKE_TEST) window.show();
  });
  window.webContents.once('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error(`[desktop] load failed (${errorCode}): ${errorDescription}`);
    if (SMOKE_TEST) app.exit(1);
  });
  window.webContents.once('did-finish-load', () => {
    if (SMOKE_TEST) void runSmokeTest(window);
  });
  let rendererRecoveryAttempted = false;
  let recoveryDialogOpen = false;
  const offerRendererRecovery = async (reason) => {
    if (SMOKE_TEST) {
      app.exit(1);
      return;
    }
    if (rendererRecoveryAttempted || recoveryDialogOpen || window.isDestroyed()) return;
    recoveryDialogOpen = true;
    const response = await dialog.showMessageBox(window, {
      type: 'error',
      title: 'Flame Lab doit être rechargé',
      message: 'Le processus d’affichage ne répond plus.',
      detail: `${reason}\nLa scène autosauvegardée reste disponible.`,
      buttons: ['Recharger Flame Lab', 'Quitter'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    recoveryDialogOpen = false;
    if (response.response === 0 && !window.isDestroyed()) {
      rendererRecoveryAttempted = true;
      window.webContents.reload();
    } else {
      app.quit();
    }
  };
  window.on('unresponsive', () => {
    void offerRendererRecovery('La fenêtre macOS a cessé de répondre.');
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[desktop] renderer process gone (${details.reason}, ${details.exitCode})`);
    if (details.reason !== 'clean-exit') {
      void offerRendererRecovery(`Arrêt du renderer : ${details.reason} (${details.exitCode}).`);
    }
  });

  if (developmentUrl) {
    void window.loadURL(developmentUrl);
    if (process.env.FLAME_LAB_ELECTRON_DEVTOOLS === '1') {
      window.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    void window.loadURL(APP_URL);
  }
  return window;
}

if (hasSingleInstanceLock) app.whenReady().then(() => {
  if (SMOKE_TEST) console.log('[desktop:smoke] app ready');
  installPackagedProtocol();
  installSessionGuards();
  installApplicationMenu();
  createMainWindow();
});

app.on('second-instance', () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
});

app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU') {
    console.error(`[desktop] GPU process gone (${details.reason}, ${details.exitCode})`);
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
