#!/usr/bin/env node
/**
 * Browser validation for the T1.2 transmittance composite (user-triggered).
 *
 * Boots Flame Lab, waits for Volume3D ready in the default 'legacy' composite,
 * switches compositeMode to 'transmittance' through the sanitized test API,
 * lets the forked lighting model rebuild + render, checks runtime health and
 * console/page errors (device-poison guard), captures screenshots of both
 * modes, then switches back to 'legacy' and re-checks health (rollback path).
 *
 * Usage:
 *   node scripts/run-composite-mode-browser.mjs --url http://127.0.0.1:4180 [--headless]
 *
 * macOS/Chrome only — does not claim Windows/NVIDIA gate completion.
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
const settleMs = Math.max(500, Number(arg('settle', '4000')) || 4000);
const outDir = resolve(
  arg('out', `validation-artifacts/macos-composite-mode-${new Date().toISOString().slice(0, 10)}`),
);

await mkdir(outDir, { recursive: true });
const consoleLines = [];
const pageErrors = [];

const browser = await chromium.launch({
  channel: 'chrome',
  headless,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
});

const phases = [];
let hardFailure = false;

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

  console.log(`[composite-mode] open ${baseUrl}`);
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
  if (!readiness.ok) {
    throw new Error('Flame Lab n’est pas devenu ready.');
  }
  console.log('[composite-mode] ready', readiness);

  const runPhase = async (mode, label) => {
    const consoleMark = consoleLines.length;
    const errorMark = pageErrors.length;
    const result = await page.evaluate(async ({ requestedMode, settle }) => {
      const api = window.__FLAME_LAB_TEST_API__;
      try {
        if (typeof api.setVolumeControls !== 'function') {
          throw new Error('setVolumeControls manquant (rebuild requis).');
        }
        api.setVolumeControls({ compositeMode: requestedMode });
        // Let the post-processing rebuild + material recompile render frames.
        await new Promise((resolveWait) => setTimeout(resolveWait, settle));
        await api.waitUntilReady(60_000);
        const health = typeof api.getRuntimeHealth === 'function' ? api.getRuntimeHealth() : null;
        const state = api.getState();
        return {
          ok: true,
          health,
          phase: state?.status?.phase ?? null,
          quality: state?.quality ?? null,
        };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }, { requestedMode: mode, settle: settleMs });

    const newConsole = consoleLines.slice(consoleMark);
    const newErrors = pageErrors.slice(errorMark);
    const gpuErrors = newConsole.filter((line) => isGpuErrorLine(line));
    const ok = Boolean(result.ok) && newErrors.length === 0 && gpuErrors.length === 0;
    if (!ok) hardFailure = true;

    const screenshotPath = join(outDir, `capture-${label}.png`);
    await page.screenshot({ path: screenshotPath });

    const phase = {
      mode,
      label,
      ok,
      apiResult: result,
      pageErrors: newErrors,
      gpuConsoleErrors: gpuErrors,
      screenshot: screenshotPath,
    };
    phases.push(phase);
    console.log(
      `[composite-mode] ${label} mode=${mode} ok=${ok}`
      + ` phase=${result.phase ?? '?'} pageErrors=${newErrors.length} gpuConsole=${gpuErrors.length}`,
    );
    return phase;
  };

  await runPhase('legacy', '1-legacy-baseline');
  await runPhase('transmittance', '2-transmittance');
  // Exercise the rebuild path twice (device-poison guard on repeated switches).
  await runPhase('legacy', '3-legacy-rollback');
  await runPhase('transmittance', '4-transmittance-again');
  await runPhase('legacy', '5-legacy-final');
} catch (error) {
  hardFailure = true;
  phases.push({ ok: false, error: error instanceof Error ? error.message : String(error) });
  console.error('[composite-mode] failure:', error);
} finally {
  await browser.close().catch(() => undefined);
}

const runStamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const report = {
  schemaVersion: 1,
  method: 'macos-composite-mode-browser-validation-v1',
  generatedAt: new Date().toISOString(),
  baseUrl,
  headless,
  settleMs,
  hardFailure,
  phases,
  interpretation: {
    validatesShaderCompilesAndRenders: true,
    validatesRollbackToLegacy: true,
    perFrameReadback: false,
    windowsNvidiaGate: false,
    provesRadiometricCorrectness: false,
  },
};
await writeFile(
  join(outDir, `composite-mode-${runStamp}.json`),
  `${JSON.stringify(report, null, 2)}\n`,
);
await writeFile(join(outDir, `console-${runStamp}.json`), `${JSON.stringify(consoleLines, null, 2)}\n`);
console.log(`[composite-mode] wrote ${outDir}`);
if (hardFailure) process.exitCode = 1;
