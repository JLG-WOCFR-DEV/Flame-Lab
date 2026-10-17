#!/usr/bin/env node
/**
 * Browser smoke: Planar2D placement zoom must not kill the runtime.
 * Default: densify on (`ENABLE_PLANAR_MAC_DENSIFY = true`).
 * Rollback: `?planarDensify=0`. `--densify` keeps the explicit proto query.
 *
 * Requires:
 *   - playwright (optional peer; skips cleanly if missing)
 *   - preview/dev server: --url http://127.0.0.1:4180
 *
 * Usage:
 *   node scripts/run-planar-focus-smoke-browser.mjs --url http://127.0.0.1:4180
 *   node scripts/run-planar-focus-smoke-browser.mjs --url http://127.0.0.1:4180 --headless
 *
 * Does not invent GPU success when WebGPU is unavailable — fails loudly.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const headless = process.argv.includes('--headless');
const densifyProto = process.argv.includes('--densify');
const pageUrl = densifyProto
  ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}planarDensify=1`
  : baseUrl;
const outDir = resolve(
  arg('out', `validation-artifacts/planar-focus-smoke-${new Date().toISOString().slice(0, 10)}`),
);

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('[planar-focus-smoke] playwright absent — smoke navigateur ignoré (exit 0).');
  console.log('  Installer: npm i -D playwright && npx playwright install chromium');
  process.exit(0);
}

await mkdir(outDir, { recursive: true });
const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const consoleLines = [];
const pageErrors = [];

const launchArgs = [
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  '--disable-features=TranslateUI',
];

/** Prefer system Chrome (channel) so we do not require a full playwright browser download. */
async function launchBrowser() {
  const attempts = [
    { channel: 'chrome', headless, args: launchArgs },
    { channel: 'chrome', headless: false, args: launchArgs },
    { headless, args: launchArgs },
  ];
  let lastError = null;
  for (const options of attempts) {
    try {
      const browser = await chromium.launch(options);
      console.log(
        `[planar-focus-smoke] browser launch: ${options.channel ?? 'bundled-chromium'} headless=${options.headless}`,
      );
      return browser;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Impossible de lancer un navigateur Playwright.');
}

const browser = await launchBrowser();

let hardFailure = null;
const report = {
  stamp,
  url: pageUrl,
  densifyProto,
  steps: [],
  statusMessages: [],
  pageErrors: [],
  console: [],
  ok: false,
};

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (consoleLines.length < 100) {
      consoleLines.push(`[${message.type()}] ${message.text().slice(0, 300)}`);
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(String(error?.message ?? error).slice(0, 400));
  });

  await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  report.steps.push('goto');

  // Wait for test API + ready
  await page.waitForFunction(
    () => Boolean(window.__FLAME_LAB_TEST_API__?.waitUntilReady),
    null,
    { timeout: 90_000 },
  );
  report.steps.push('api-present');

  await page.evaluate(async () => {
    await window.__FLAME_LAB_TEST_API__.waitUntilReady(90_000);
  });
  report.steps.push('ready');

  const ensurePlanar = async (stepPrefix) => {
    const state = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState());
    if (state.backend === 'planar2d') return;
    const switched = await page.evaluate(async () => {
      const api = window.__FLAME_LAB_TEST_API__;
      if (typeof api.changeBackend === 'function') {
        await api.changeBackend('planar2d');
        return 'api';
      }
      const btn = [...document.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === 'Atelier Flamme 2D',
      );
      btn?.click();
      return btn ? 'button' : 'missing';
    });
    report.steps.push(`${stepPrefix}:${switched}`);
    if (switched === 'missing') {
      throw new Error('Impossible de basculer en Planar2D (pas d’API ni bouton).');
    }
    await page.waitForFunction(
      () => window.__FLAME_LAB_TEST_API__?.getState?.()?.backend === 'planar2d',
      null,
      { timeout: 30_000 },
    );
    await page.evaluate(async () => {
      await window.__FLAME_LAB_TEST_API__.waitUntilReady(120_000);
    });
    report.steps.push(`${stepPrefix}-ready`);
  };

  await ensurePlanar('switch-planar');

  // Capture status before zoom
  const readStatus = async () => page.evaluate(() => {
    const api = window.__FLAME_LAB_TEST_API__;
    const state = api.getState?.() ?? {};
    const msg = document.querySelector('.runtime-status')?.textContent ?? '';
    return {
      phase: state.status?.phase ?? null,
      message: state.status?.message ?? msg,
      backend: state.backend ?? null,
      statusText: msg,
    };
  });

  const before = await readStatus();
  report.statusMessages.push({ at: 'before-zoom', ...before });
  if (before.phase === 'error') {
    throw new Error(`Planar déjà en erreur avant zoom: ${before.message}`);
  }

  // Confirm MAC metrics before zoom (waitUntilReady already checks pressureLevels).
  const metricsBefore = await page.evaluate(() => {
    const m = window.__FLAME_LAB_TEST_API__.getState()?.metrics ?? {};
    return { pressureLevels: m.pressureLevels ?? 0, fps: m.fps ?? 0 };
  });
  report.metricsBefore = metricsBefore;
  if (!(metricsBefore.pressureLevels > 0)) {
    throw new Error('Planar metrics absentes avant zoom (viewport MAC pas prêt).');
  }

  // Drive placement via overlay zoom / pan. C4 proto: 20 gestures.
  await page.evaluate(async () => {
    const zoomIn = document.querySelector('[aria-label="Rapprocher"]');
    const zoomOut = document.querySelector('[aria-label="Élargir"]');
    if (!zoomIn || !zoomOut) throw new Error('Boutons zoom introuvables');
    const canvas = document.querySelector('canvas');
    const clickN = async (el, n) => {
      for (let i = 0; i < n; i += 1) {
        el.click();
        await new Promise((r) => setTimeout(r, 80));
      }
    };
    await clickN(zoomIn, 8);
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      for (let i = 0; i < 4; i += 1) {
        canvas.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, button: 0, clientX: cx, clientY: cy, pointerId: 1,
        }));
        canvas.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, button: 0, clientX: cx + 24 + i * 4, clientY: cy - 12, pointerId: 1,
        }));
        canvas.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, button: 0, clientX: cx + 24 + i * 4, clientY: cy - 12, pointerId: 1,
        }));
        await new Promise((r) => setTimeout(r, 80));
      }
    }
    await clickN(zoomOut, 4);
    await clickN(zoomIn, 4);
  });
  report.steps.push(densifyProto ? 'zoom-pan-x20-densify' : 'zoom-pan-x20');

  // Wait for densify debounce (420ms) + rebuild create
  await page.waitForTimeout(3500);

  let after = await readStatus();
  report.statusMessages.push({ at: 'after-zoom', ...after });

  // Allow densify/init to settle without treating brief rebuild as failure
  for (let i = 0; i < 20; i += 1) {
    const text = `${after.phase ?? ''} ${after.message ?? ''}`.toLowerCase();
    if (
      after.phase === 'error'
      || text.includes('gpudevice perdu')
      || text.includes('focus 2d stoppé')
      || text.includes('uncaptured')
    ) {
      throw new Error(`Sim 2D morte après densify: phase=${after.phase} msg=${after.message}`);
    }
    if (
      after.phase === 'ready'
      && !String(after.message ?? '').includes('recalcul MAC')
      && !String(after.message ?? '').includes('Compilation MAC')
    ) {
      break;
    }
    await page.waitForTimeout(500);
    after = await readStatus();
    report.statusMessages.push({ at: `settle-${i}`, ...after });
  }

  report.pageErrors = pageErrors;
  report.console = consoleLines.slice(-40);

  if (after.phase !== 'ready') {
    throw new Error(`Densify non stabilisé: phase=${after.phase} msg=${after.message}`);
  }
  if (pageErrors.length > 0) {
    throw new Error(`pageerror après densify: ${pageErrors[0]}`);
  }
  const textureInitError = [...pageErrors, ...consoleLines]
    .find((line) => /Texture already initialized/i.test(line));
  if (textureInitError) {
    throw new Error(`ExternalTexture rebind: ${textureInitError}`);
  }

  // Overlay should show live MAC (post-rebuild), never the would-be target.
  const overlay = await page.evaluate(() => document.querySelector('.viewport-camera-overlay')?.innerText ?? '');
  report.overlay = overlay.replace(/\s+/g, ' ').trim();
  const metricsAfter = await page.evaluate(() => {
    const m = window.__FLAME_LAB_TEST_API__.getState()?.metrics ?? {};
    return { gridResolution: m.gridResolution ?? 0, pressureLevels: m.pressureLevels ?? 0 };
  });
  report.metricsAfter = metricsAfter;
  const densifyExpected = !String(pageUrl).includes('planarDensify=0');
  if (densifyExpected) {
    const live = Number(metricsAfter.gridResolution) || 0;
    if (live !== 1024 && !/MAC 1024/.test(report.overlay)) {
      throw new Error(
        `C4: MAC post-rebuild attendu 1024², obtenu grid=${live} overlay=${report.overlay}`,
      );
    }
  } else if (/MAC 1024/.test(report.overlay)) {
    throw new Error(`Densify off mais overlay affiche 1024² : ${report.overlay}`);
  }

  // Hard-refresh: C4 gate before keeping the production flag on.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => Boolean(window.__FLAME_LAB_TEST_API__?.waitUntilReady),
    null,
    { timeout: 90_000 },
  );
  await page.evaluate(async () => {
    await window.__FLAME_LAB_TEST_API__.waitUntilReady(90_000);
  });
  await ensurePlanar('hard-refresh-planar');
  await page.evaluate(async () => {
    const zoomIn = document.querySelector('[aria-label="Rapprocher"]');
    if (!zoomIn) throw new Error('Bouton Rapprocher introuvable après hard-refresh');
    for (let i = 0; i < 8; i += 1) {
      zoomIn.click();
      await new Promise((r) => setTimeout(r, 80));
    }
  });
  await page.waitForTimeout(3500);
  const afterRefresh = await readStatus();
  report.statusMessages.push({ at: 'after-hard-refresh', ...afterRefresh });
  if (afterRefresh.phase === 'error') {
    throw new Error(`Sim 2D morte après hard-refresh: ${afterRefresh.message}`);
  }
  if (pageErrors.some((line) => /Texture already initialized/i.test(line))) {
    throw new Error(`ExternalTexture rebind après hard-refresh: ${pageErrors[0]}`);
  }
  report.steps.push('hard-refresh');

  report.ok = true;
  console.log('[planar-focus-smoke] densify zoom survived ·', after.message || after.statusText);
  console.log('[planar-focus-smoke] overlay ·', report.overlay);
} catch (error) {
  hardFailure = error instanceof Error ? error.message : String(error);
  report.ok = false;
  report.error = hardFailure;
  console.error('[planar-focus-smoke] ÉCHEC:', hardFailure);
} finally {
  await writeFile(
    resolve(outDir, `planar-focus-smoke-${stamp}.json`),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );
  await browser.close();
}

if (hardFailure) process.exit(1);
process.exit(0);
