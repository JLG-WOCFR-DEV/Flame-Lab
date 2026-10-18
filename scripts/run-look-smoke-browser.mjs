#!/usr/bin/env node
/**
 * Generic look smoke (user-triggered): boots Flame Lab, switches through the
 * requested quality profiles, lets each settle, then records runtime health,
 * console/page errors and a beauty screenshot per profile. Used to validate
 * look tranches (self-shadow quadrature, composite, advection) without
 * inventing results — artefacts land in validation-artifacts/.
 *
 * Usage:
 *   node scripts/run-look-smoke-browser.mjs --url http://127.0.0.1:4180 \
 *     --qualities balanced,high [--headless] [--settle 6000] [--out DIR] \
 *     [--controls '{"advectionScheme":"maccormack"}']
 *
 * --controls applies a sanitized VolumeControls patch (via the test API)
 * after readiness and before the quality sweep, e.g. to smoke opt-in paths.
 *
 * macOS/Chrome only — not a Windows/NVIDIA claim, not a performance baseline.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const headless = process.argv.includes('--headless');
const settleMs = Math.max(500, Number(arg('settle', '6000')) || 6000);
const qualities = String(arg('qualities', 'balanced,high'))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const controlsPatch = (() => {
  const raw = arg('controls', '');
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--controls doit être un objet JSON.');
  }
  return parsed;
})();
const outDir = resolve(
  arg('out', `validation-artifacts/macos-look-smoke-${new Date().toISOString().slice(0, 10)}`),
);

await mkdir(outDir, { recursive: true });
const consoleLines = [];
const pageErrors = [];
const phases = [];
let hardFailure = false;
let controlsPatchEcho = null;

const browser = await chromium.launch({
  channel: 'chrome',
  headless,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
});

function isGpuErrorLine(line) {
  return /webgpu|device.?lost|validation error|pipeline|uncaptured/i.test(line)
    && !/\[log\]/.test(line);
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (consoleLines.length < 400) {
      consoleLines.push(`[${message.type()}] ${message.text().slice(0, 400)}`);
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  console.log(`[look-smoke] open ${baseUrl}`);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });

  const readiness = await page.evaluate(async () => {
    const started = performance.now();
    while (performance.now() - started < 120_000) {
      const api = window.__FLAME_LAB_TEST_API__;
      if (api) {
        try {
          const state = await api.waitUntilReady(4_000);
          if (state?.status?.phase === 'ready' && state.backend === 'volume3d') {
            return { ok: true, quality: state.quality };
          }
        } catch {
          // keep polling
        }
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    return { ok: false };
  });
  if (!readiness.ok) throw new Error('Flame Lab n’est pas devenu ready.');
  console.log('[look-smoke] ready', readiness);

  if (controlsPatch) {
    controlsPatchEcho = await page.evaluate(async (patch) => {
      const api = window.__FLAME_LAB_TEST_API__;
      if (typeof api.setVolumeControls !== 'function') {
        throw new Error('setVolumeControls manquant (rebuild requis).');
      }
      const before = api.getState()?.metrics?.dispatches ?? null;
      api.setVolumeControls(patch);
      await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
      const after = api.getState()?.metrics?.dispatches ?? null;
      return { dispatchesBefore: before, dispatchesAfter: after };
    }, controlsPatch);
    console.log('[look-smoke] controls patch applied', controlsPatchEcho);
  }

  for (const quality of qualities) {
    const consoleMark = consoleLines.length;
    const errorMark = pageErrors.length;
    const result = await page.evaluate(async ({ requestedQuality, settle }) => {
      const api = window.__FLAME_LAB_TEST_API__;
      try {
        await api.setQuality(requestedQuality);
        await api.waitUntilReady(120_000);
        await new Promise((resolveWait) => setTimeout(resolveWait, settle));
        await api.waitUntilReady(120_000);
        const metricsDeadline = performance.now() + Math.max(4_000, settle);
        let health = typeof api.getRuntimeHealth === 'function' ? api.getRuntimeHealth() : null;
        while (performance.now() < metricsDeadline) {
          const fps = Number(health?.fps ?? 0);
          const frameInterval = Number(health?.frameIntervalP50Ms ?? 0);
          const samples = Number(health?.gpuTimingSamples ?? 0);
          if (fps > 0 || frameInterval > 0 || samples > 0) break;
          await new Promise((resolveWait) => setTimeout(resolveWait, 250));
          health = typeof api.getRuntimeHealth === 'function' ? api.getRuntimeHealth() : null;
        }
        const state = api.getState();
        return {
          ok: true,
          health,
          frameIntervalMs: Number(health?.frameIntervalMs ?? 0) || 0,
          frameIntervalP50Ms: Number(health?.frameIntervalP50Ms ?? 0) || 0,
          frameIntervalP95Ms: Number(health?.frameIntervalP95Ms ?? 0) || 0,
          fps: Number(health?.fps ?? 0) || 0,
          phase: state?.status?.phase ?? null,
          quality: state?.quality ?? null,
        };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }, { requestedQuality: quality, settle: settleMs });

    const newErrors = pageErrors.slice(errorMark);
    const gpuErrors = consoleLines.slice(consoleMark).filter((line) => isGpuErrorLine(line));
    const ok = Boolean(result.ok) && newErrors.length === 0 && gpuErrors.length === 0;
    if (!ok) hardFailure = true;

    const screenshotPath = join(outDir, `capture-${quality}.png`);
    await page.screenshot({ path: screenshotPath });
    phases.push({
      quality,
      ok,
      apiResult: result,
      pageErrors: newErrors,
      gpuConsoleErrors: gpuErrors,
      screenshot: screenshotPath,
    });
    console.log(
      `[look-smoke] ${quality} ok=${ok} phase=${result.phase ?? '?'}`
      + ` pageErrors=${newErrors.length} gpuConsole=${gpuErrors.length}`,
    );
  }
} catch (error) {
  hardFailure = true;
  phases.push({ ok: false, error: error instanceof Error ? error.message : String(error) });
  console.error('[look-smoke] failure:', error);
} finally {
  await browser.close().catch(() => undefined);
}

const runStamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
await writeFile(
  join(outDir, `look-smoke-${runStamp}.json`),
  `${JSON.stringify({
    schemaVersion: 1,
    method: 'macos-look-smoke-browser-v1',
    generatedAt: new Date().toISOString(),
    baseUrl,
    headless,
    settleMs,
    qualities,
    controlsPatch,
    controlsPatchEcho,
    hardFailure,
    phases,
    interpretation: {
      perFrameReadback: false,
      windowsNvidiaGate: false,
      performanceBaseline: false,
    },
  }, null, 2)}\n`,
);
await writeFile(join(outDir, `console-${runStamp}.json`), `${JSON.stringify(consoleLines, null, 2)}\n`);
console.log(`[look-smoke] wrote ${outDir}`);
if (hardFailure) process.exitCode = 1;
