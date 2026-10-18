#!/usr/bin/env node
/**
 * Chrome automation for the rigid-motion campaign.
 *
 * Usage:
 *   node scripts/run-rigid-motion-campaign-browser.mjs --url http://127.0.0.1:4180
 *   node scripts/run-rigid-motion-campaign-browser.mjs --matrix smoke --quality safe --profile lite
 *   node scripts/run-rigid-motion-campaign-browser.mjs --matrix soak --quality safe --profile lite --repeats 3
 *   node scripts/run-rigid-motion-campaign-browser.mjs --matrix soak --minutes 10 --quality balanced
 *   node scripts/run-rigid-motion-campaign-browser.mjs --matrix smoke --isolate-browser
 *
 * Default: one Chrome session for the whole matrix (faster, shared WebGPU device).
 * --isolate-browser: one Chrome process per preset (legacy flake isolation).
 * soak: repeats the smoke presets (or --preset) and writes SOAK_REPORT.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://localhost:5173/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const quality = arg('quality', 'safe');
const sampleCount = Number(arg('samples', '5'));
const warmupSeconds = Number(arg('warmup', '1'));
const runtimeProfile = arg('profile', 'lite') === 'gate' ? 'gate' : 'lite';
const headless = process.argv.includes('--headless');
const isolateBrowser = process.argv.includes('--isolate-browser');
const matrixMode = process.argv.includes('--matrix');
const matrixName = arg('matrix', 'smoke');
const soakMode = matrixName === 'soak' || process.argv.includes('--soak');
const soakRepeats = Math.max(1, Math.round(Number(arg('repeats', soakMode ? '3' : '1')) || 1));
const soakMinutes = Math.max(0, Number(arg('minutes', '0')) || 0);
const SMOKE_PRESETS = ['translation-slow', 'rotation-slow', 'combined'];
const basePresets = matrixMode || soakMode
  ? (matrixName === 'combined-only' || arg('preset', '') === 'combined'
    ? ['combined']
    : SMOKE_PRESETS)
  : [arg('preset', 'combined')];
/** @type {{ preset: string, repeat: number, key: string }[]} */
const schedule = [];
for (let repeat = 1; repeat <= soakRepeats; repeat += 1) {
  for (const preset of basePresets) {
    schedule.push({
      preset,
      repeat,
      key: soakMode || soakRepeats > 1 ? `${preset}#r${repeat}` : preset,
    });
  }
}
const presets = schedule.map((item) => item.preset);
const outDir = resolve(
  arg(
    'out',
    soakMode
      ? `validation-artifacts/macos-m4-soak-${quality}-${runtimeProfile}-${new Date().toISOString().slice(0, 10)}`
      : `validation-artifacts/macos-m4-browser-${quality}-${new Date().toISOString().slice(0, 10)}`,
  ),
);

await mkdir(outDir, { recursive: true });
const runStamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const soakStartedAt = Date.now();
const matrixItems = [];
let firstEnv = null;
let hardFailure = false;
let worstOutcome = 'go';
const allConsole = [];
const agentDebugTrail = [];
const healthTrail = [];

function attachConsole(page, consoleLines) {
  page.on('console', (message) => {
    const text = `[${message.type()}] ${message.text().slice(0, 400)}`;
    if (consoleLines.length < 120) consoleLines.push(text);
  });
  page.on('pageerror', (error) => {
    consoleLines.push(`[pageerror] ${error.message}`);
  });
  page.on('crash', () => {
    consoleLines.push('[crash] renderer process crashed');
  });
}

async function waitReady(page) {
  return page.evaluate(async () => {
    const started = performance.now();
    while (performance.now() - started < 120_000) {
      const api = window.__FLAME_LAB_TEST_API__;
      if (api) {
        try {
          const state = await api.waitUntilReady(4_000);
          if (state?.status?.phase === 'ready' && state.backend === 'volume3d') {
            return {
              ok: true,
              state: {
                phase: state.status.phase,
                message: state.status.message,
                quality: state.quality,
                backend: state.backend,
              },
            };
          }
        } catch {
          // keep polling
        }
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    const api = window.__FLAME_LAB_TEST_API__;
    const state = api?.getState?.();
    return {
      ok: false,
      reason: state?.status?.message ?? 'timeout',
      state: state
        ? { phase: state.status?.phase, message: state.status?.message, backend: state.backend }
        : null,
    };
  });
}

async function runCampaignOnPage(page, campaignPreset, consoleLines) {
  const campaign = await page.evaluate(async ({
    preset: activePreset,
    sampleCount: samples,
    warmupSeconds: warmup,
    quality: requestedQuality,
    runtimeProfile: profile,
  }) => {
    const api = window.__FLAME_LAB_TEST_API__;
    try {
      await api.waitUntilReady(120_000);
      if (typeof api.setQuality === 'function') {
        await api.setQuality(requestedQuality);
      }
      await api.waitUntilReady(120_000);
      const before = api.getState();
      if (before.status?.phase === 'error') {
        throw new Error(`Runtime phase=error: ${before.status?.message}`);
      }
      const healthBefore = typeof api.getRuntimeHealth === 'function'
        ? api.getRuntimeHealth()
        : null;
      const debugBefore = typeof api.dumpDebugSnapshot === 'function'
        ? api.dumpDebugSnapshot()
        : null;
      const env = typeof api.getEnvironmentSnapshot === 'function'
        ? api.getEnvironmentSnapshot()
        : {
          generatedAt: new Date().toISOString(),
          applicationVersion: api.applicationVersion,
          apiVersion: api.apiVersion,
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          hardwareConcurrency: navigator.hardwareConcurrency ?? null,
          deviceMemoryGiB: navigator.deviceMemory ?? null,
          secureContext: window.isSecureContext,
          webgpu: typeof navigator.gpu !== 'undefined',
          quality: before.quality,
          requestedQuality,
          backend: before.backend,
          capabilities: before.metrics?.capabilities ?? null,
          runtimeProfile: profile,
        };
      const artifact = await api.runRigidMotionCampaign({
        preset: activePreset,
        sampleCount: samples,
        warmupSeconds: warmup,
        preserveSceneFields: true,
        resetFieldsBeforeRun: true,
        capturePeakFrame: false,
        runtimeProfile: profile,
      });
      const report = artifact.report;
      await new Promise((resolveWait) => setTimeout(resolveWait, 750));
      await api.waitUntilReady(120_000);
      const healthAfter = typeof api.getRuntimeHealth === 'function'
        ? api.getRuntimeHealth()
        : null;
      const debugAfter = typeof api.dumpDebugSnapshot === 'function'
        ? api.dumpDebugSnapshot()
        : null;
      return {
        ok: true,
        env,
        outcome: report.outcome,
        checks: report.checks,
        summary: report.summary,
        warnings: report.warnings,
        errors: report.errors,
        restoration: report.restoration,
        interpretation: report.interpretation,
        fullReport: report,
        healthBefore,
        healthAfter,
        debugBefore,
        debugAfter,
      };
    } catch (error) {
      let debugAfter = null;
      let healthAfter = null;
      try {
        healthAfter = typeof api?.getRuntimeHealth === 'function'
          ? api.getRuntimeHealth()
          : null;
        debugAfter = typeof api?.dumpDebugSnapshot === 'function'
          ? api.dumpDebugSnapshot()
          : null;
      } catch {
        // ignore
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        state: api?.getState?.()
          ? {
            phase: api.getState().status?.phase,
            message: api.getState().status?.message,
            quality: api.getState().quality,
          }
          : null,
        healthBefore: null,
        healthAfter,
        debugBefore: null,
        debugAfter,
      };
    }
  }, {
    preset: campaignPreset,
    sampleCount,
    warmupSeconds,
    quality,
    runtimeProfile,
  });

  return { ...campaign, consoleLines };
}

async function runOnePresetIsolated(campaignPreset) {
  const consoleLines = [];
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: [
      '--enable-unsafe-webgpu',
      '--ignore-gpu-blocklist',
      '--disable-features=TranslateUI',
    ],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    attachConsole(page, consoleLines);
    const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}quality=${quality}&t=${Date.now()}`;
    console.log(`[browser-campaign] open ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const readiness = await waitReady(page);
    if (!readiness.ok) {
      let debugSnapshot = null;
      try {
        debugSnapshot = await page.evaluate(() => window.__FLAME_LAB_TEST_API__?.dumpDebugSnapshot?.() ?? null);
      } catch {
        // ignore
      }
      return {
        ok: false,
        error: `not ready: ${readiness.reason}`,
        state: readiness.state,
        consoleLines,
        debugBefore: debugSnapshot,
        debugAfter: null,
      };
    }
    console.log('[browser-campaign] ready', readiness.state);
    return runCampaignOnPage(page, campaignPreset, consoleLines);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

async function runMatrixSharedSession() {
  const consoleLines = [];
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: [
      '--enable-unsafe-webgpu',
      '--ignore-gpu-blocklist',
      '--disable-features=TranslateUI',
    ],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    attachConsole(page, consoleLines);
    const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}quality=${quality}&t=${Date.now()}`;
    console.log(`[browser-campaign] open shared ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const readiness = await waitReady(page);
    if (!readiness.ok) {
      hardFailure = true;
      worstOutcome = 'no-go';
      const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      await writeFile(
        join(outDir, `failure-ready-${stamp}.json`),
        `${JSON.stringify({ error: readiness.reason, state: readiness.state, console: consoleLines }, null, 2)}\n`,
      );
      for (const preset of presets) {
        matrixItems.push({
          preset,
          outcome: 'no-go',
          error: `not ready: ${readiness.reason}`,
          state: readiness.state,
        });
      }
      allConsole.push({ preset: '*', lines: consoleLines });
      return;
    }
    console.log('[browser-campaign] ready', readiness.state);
    // Wait until React metrics (incl. adapter capabilities) have published once.
    await page.evaluate(async () => {
      const started = performance.now();
      while (performance.now() - started < 8_000) {
        const api = window.__FLAME_LAB_TEST_API__;
        const caps = api?.getState?.()?.metrics?.capabilities
          ?? api?.getEnvironmentSnapshot?.()?.capabilities;
        if (caps && Number(caps.maxTextureDimension3D) > 0) return;
        await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      }
    });

    for (const step of schedule) {
      if (soakMinutes > 0) {
        const elapsedMin = (Date.now() - soakStartedAt) / 60_000;
        if (elapsedMin >= soakMinutes) {
          console.log(
            `[browser-campaign] soak wall budget reached (${elapsedMin.toFixed(1)} ≥ ${soakMinutes} min) — stop.`,
          );
          break;
        }
      }
      console.log(
        `[browser-campaign] run ${step.key}`
        + (soakMode ? ` (repeat ${step.repeat}/${soakRepeats})` : '')
        + '…',
      );
      const beforeLen = consoleLines.length;
      let campaign;
      try {
        campaign = await runCampaignOnPage(page, step.preset, consoleLines);
        campaign = {
          ...campaign,
          consoleLines: consoleLines.slice(beforeLen),
          scheduleKey: step.key,
          repeat: step.repeat,
        };
      } catch (error) {
        campaign = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          consoleLines: consoleLines.slice(beforeLen),
          scheduleKey: step.key,
          repeat: step.repeat,
          debugBefore: null,
          debugAfter: null,
          healthBefore: null,
          healthAfter: null,
        };
      }
      await recordPresetResult(step.preset, campaign);
      if (campaign.healthAfter?.deviceLost || /device lost|GPUDevice perdu/i.test(campaign.error ?? '')) {
        hardFailure = true;
        worstOutcome = 'no-go';
        console.error('[browser-campaign] device lost — abort soak/matrix.');
        break;
      }
    }
    allConsole.push({ preset: 'shared-session', lines: consoleLines });
  } finally {
    await browser.close().catch(() => undefined);
  }
}

async function recordPresetResult(campaignPreset, campaign) {
  const scheduleKey = campaign.scheduleKey ?? campaignPreset;
  allConsole.push({ preset: scheduleKey, lines: campaign.consoleLines ?? [] });
  const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');

  healthTrail.push({
    key: scheduleKey,
    preset: campaignPreset,
    repeat: campaign.repeat ?? 1,
    ok: Boolean(campaign.ok),
    outcome: campaign.outcome ?? null,
    healthBefore: campaign.healthBefore ?? null,
    healthAfter: campaign.healthAfter ?? null,
  });

  agentDebugTrail.push({
    preset: scheduleKey,
    basePreset: campaignPreset,
    repeat: campaign.repeat ?? 1,
    ok: Boolean(campaign.ok),
    outcome: campaign.outcome ?? null,
    error: campaign.error ?? null,
    healthBefore: campaign.healthBefore ?? null,
    healthAfter: campaign.healthAfter ?? null,
    debugBefore: campaign.debugBefore ?? null,
    debugAfter: campaign.debugAfter ?? null,
    consoleTail: (campaign.consoleLines ?? []).slice(-20),
  });

  const envCandidate = campaign.env
    ?? campaign.debugAfter?.environment
    ?? null;
  const envHasAdapter = Boolean(
    envCandidate?.adapter?.vendor
    || envCandidate?.capabilities?.adapterVendor
    || envCandidate?.capabilities?.maxTextureDimension3D,
  );
  if (envCandidate && (!firstEnv || (!firstEnv.capabilities && envHasAdapter))) {
    firstEnv = {
      ...envCandidate,
      runtimeProfile,
      requestedQuality: quality,
    };
    await writeFile(join(outDir, 'env.json'), `${JSON.stringify(firstEnv, null, 2)}\n`);
  }

  const safeKey = String(scheduleKey).replaceAll(/[^a-zA-Z0-9._#-]+/g, '-');
  if (!campaign.ok) {
    hardFailure = true;
    worstOutcome = 'no-go';
    await writeFile(
      join(outDir, `failure-${safeKey}-${stamp}.json`),
      `${JSON.stringify({
        key: scheduleKey,
        preset: campaignPreset,
        repeat: campaign.repeat ?? 1,
        error: campaign.error,
        state: campaign.state ?? null,
        console: campaign.consoleLines ?? [],
        healthAfter: campaign.healthAfter ?? null,
        debugAfter: campaign.debugAfter ?? null,
      }, null, 2)}\n`,
    );
    matrixItems.push({
      key: scheduleKey,
      preset: campaignPreset,
      repeat: campaign.repeat ?? 1,
      outcome: 'no-go',
      error: campaign.error,
      state: campaign.state ?? null,
      healthAfter: campaign.healthAfter ?? null,
    });
    console.error(`[browser-campaign] failed ${scheduleKey}:`, campaign.error);
    return;
  }

  const reportPath = join(
    outDir,
    `campaign-${campaign.fullReport.quality}-${safeKey}-${stamp}.json`,
  );
  await writeFile(reportPath, `${JSON.stringify(campaign.fullReport, null, 2)}\n`);
  await writeFile(
    join(outDir, `summary-${safeKey}-${stamp}.json`),
    `${JSON.stringify({
      key: scheduleKey,
      outcome: campaign.outcome,
      checks: campaign.checks,
      summary: campaign.summary,
      warnings: campaign.warnings,
      errors: campaign.errors,
      restoration: campaign.restoration,
      runtimeProfile: campaign.fullReport.options?.runtimeProfile ?? runtimeProfile,
      quality: campaign.fullReport.quality,
      healthAfter: campaign.healthAfter ?? null,
    }, null, 2)}\n`,
  );

  if (campaign.debugAfter) {
    await writeFile(
      join(outDir, `agent-debug-${safeKey}-${stamp}.json`),
      `${JSON.stringify(campaign.debugAfter, null, 2)}\n`,
    );
  }

  console.log(`[browser-campaign] ${campaignPreset} outcome=${campaign.outcome}`);
  console.log(`[browser-campaign] wrote ${reportPath}`);
  for (const check of campaign.checks) {
    console.log(`  - ${check.status.padEnd(7)} ${check.id}: ${check.message}`);
  }
  if (campaign.debugAfter?.hints?.headline) {
    console.log(`[browser-campaign] agent: ${campaign.debugAfter.hints.headline}`);
  }
  const gpu = campaign.summary?.gpuComputeP95Ms?.p50;
  const fps = campaign.summary?.fps?.p50;
  if (Number.isFinite(gpu) || Number.isFinite(fps)) {
    console.log(
      `[browser-campaign] perf gpuP50=${Number.isFinite(gpu) ? gpu.toFixed(1) : '?'} ms`
      + ` fpsP50=${Number.isFinite(fps) ? fps.toFixed(1) : '?'} quality=${campaign.fullReport.quality}`,
    );
  }

  matrixItems.push({
    key: campaign.scheduleKey ?? campaignPreset,
    preset: campaignPreset,
    repeat: campaign.repeat ?? 1,
    outcome: campaign.outcome,
    checks: campaign.checks,
    summary: campaign.summary,
    warnings: campaign.warnings,
    errors: campaign.errors,
    restoration: campaign.restoration,
    reportFile: reportPath,
    healthAfter: campaign.healthAfter ?? null,
    runtimeProfile: campaign.fullReport.options?.runtimeProfile ?? runtimeProfile,
    options: {
      rotationAmplitudeDegrees: campaign.fullReport.options.rotationAmplitudeDegrees,
      translationAmplitude: campaign.fullReport.options.translationAmplitude,
      runtimeProfile: campaign.fullReport.options?.runtimeProfile ?? runtimeProfile,
    },
  });
  if (campaign.outcome === 'no-go') worstOutcome = 'no-go';
  else if (campaign.outcome === 'conditional-go' && worstOutcome === 'go') {
    worstOutcome = 'conditional-go';
  }
}

console.log(`[browser-campaign] schedule=${schedule.map((s) => s.key).join(', ')}`);
console.log(`[browser-campaign] profile=${runtimeProfile} quality=${quality}`);
console.log(`[browser-campaign] session=${isolateBrowser ? 'isolate' : 'shared'}`);
console.log(
  `[browser-campaign] soak=${soakMode} repeats=${soakRepeats}`
  + (soakMinutes > 0 ? ` minutes=${soakMinutes}` : ''),
);
console.log(`[browser-campaign] out=${outDir}`);

if (isolateBrowser) {
  for (const step of schedule) {
    if (soakMinutes > 0 && (Date.now() - soakStartedAt) / 60_000 >= soakMinutes) break;
    console.log(`[browser-campaign] run ${step.key}…`);
    let campaign;
    try {
      campaign = await runOnePresetIsolated(step.preset);
      campaign = { ...campaign, scheduleKey: step.key, repeat: step.repeat };
    } catch (error) {
      campaign = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        consoleLines: [],
        scheduleKey: step.key,
        repeat: step.repeat,
        debugBefore: null,
        debugAfter: null,
        healthBefore: null,
        healthAfter: null,
      };
    }
    await recordPresetResult(step.preset, campaign);
  }
} else {
  await runMatrixSharedSession();
}

await writeFile(
  join(outDir, `console-${runStamp}.json`),
  `${JSON.stringify(allConsole, null, 2)}\n`,
);

const agentDebugBundle = {
  schemaVersion: 1,
  method: 'flame-lab-browser-campaign-agent-debug-v1',
  generatedAt: new Date().toISOString(),
  applicationVersion: firstEnv?.applicationVersion ?? null,
  apiVersion: firstEnv?.apiVersion ?? null,
  quality: firstEnv?.quality ?? quality,
  runtimeProfile,
  sessionMode: isolateBrowser ? 'isolate-browser' : 'shared-browser',
  presets,
  hardFailure,
  worstOutcome,
  items: agentDebugTrail,
  environment: firstEnv,
};
await writeFile(
  join(outDir, 'agent-debug.json'),
  `${JSON.stringify(agentDebugBundle, null, 2)}\n`,
);
console.log(`[browser-campaign] wrote ${join(outDir, 'agent-debug.json')}`);

const matrixReport = {
  schemaVersion: soakMode || soakRepeats > 1 ? 2 : 1,
  method: soakMode
    ? 'scripted-relative-wall-trajectory-campaign-soak-v1'
    : 'scripted-relative-wall-trajectory-campaign-matrix-v1',
  generatedAt: new Date().toISOString(),
  quality: firstEnv?.quality ?? quality,
  runtimeProfile,
  sessionMode: isolateBrowser ? 'isolate-browser' : 'shared-browser',
  soak: soakMode || soakRepeats > 1,
  soakRepeats,
  soakMinutesBudget: soakMinutes || null,
  wallMilliseconds: Date.now() - soakStartedAt,
  basePresets,
  presets: schedule.map((item) => item.key),
  items: matrixItems,
  summary: {
    goCount: matrixItems.filter((item) => item.outcome === 'go').length,
    conditionalGoCount: matrixItems.filter((item) => item.outcome === 'conditional-go').length,
    noGoCount: matrixItems.filter((item) => item.outcome === 'no-go').length,
    completedRuns: matrixItems.length,
    scheduledRuns: schedule.length,
    worstOutcome,
    hardFailure,
  },
  environment: firstEnv,
};
const matrixLabel = soakMode ? 'soak' : (matrixMode ? matrixName : 'single');
const matrixPath = join(outDir, `matrix-${matrixLabel}-${runStamp}.json`);
await writeFile(matrixPath, `${JSON.stringify(matrixReport, null, 2)}\n`);
console.log(`[browser-campaign] matrix worst=${worstOutcome}`);
console.log(`[browser-campaign] wrote ${matrixPath}`);

function finite(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function mean(values) {
  const nums = values.filter((value) => Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

if (soakMode || soakRepeats > 1) {
  const gpuSeries = matrixItems.map((item) => finite(item.summary?.gpuComputeP95Ms?.p50));
  const fpsSeries = matrixItems.map((item) => finite(item.summary?.fps?.p50));
  const droppedSeries = matrixItems.map((item) => finite(item.summary?.droppedSimulationSeconds?.maximum
    ?? item.summary?.droppedSimulationSeconds?.max
    ?? item.healthAfter?.droppedSimulationSeconds));
  const overloadSeries = matrixItems.map((item) => finite(item.healthAfter?.overloadFrames));
  const outcomes = matrixItems.map((item) => item.outcome);
  const deviceLost = healthTrail.some((item) => item.healthAfter?.deviceLost)
    || agentDebugTrail.some((item) => /device lost|GPUDevice perdu/i.test(item.error ?? ''));
  const restorationFails = matrixItems.filter((item) => item.restoration && item.restoration.succeeded === false).length;
  const soakReport = {
    schemaVersion: 1,
    method: 'macos-m4-rigid-motion-soak-analysis-v1',
    generatedAt: new Date().toISOString(),
    quality,
    runtimeProfile,
    soakRepeats,
    soakMinutesBudget: soakMinutes || null,
    wallMilliseconds: Date.now() - soakStartedAt,
    wallMinutes: (Date.now() - soakStartedAt) / 60_000,
    completedRuns: matrixItems.length,
    scheduledRuns: schedule.length,
    worstOutcome,
    hardFailure,
    deviceLost,
    restorationFails,
    outcomeHistogram: {
      go: outcomes.filter((value) => value === 'go').length,
      'conditional-go': outcomes.filter((value) => value === 'conditional-go').length,
      'no-go': outcomes.filter((value) => value === 'no-go').length,
      failed: matrixItems.filter((item) => !item.outcome).length,
    },
    stability: {
      gpuComputeP50Ms: {
        values: gpuSeries,
        mean: mean(gpuSeries),
        min: gpuSeries.filter(Number.isFinite).length
          ? Math.min(...gpuSeries.filter(Number.isFinite))
          : null,
        max: gpuSeries.filter(Number.isFinite).length
          ? Math.max(...gpuSeries.filter(Number.isFinite))
          : null,
      },
      fpsP50: {
        values: fpsSeries,
        mean: mean(fpsSeries),
        min: fpsSeries.filter(Number.isFinite).length
          ? Math.min(...fpsSeries.filter(Number.isFinite))
          : null,
        max: fpsSeries.filter(Number.isFinite).length
          ? Math.max(...fpsSeries.filter(Number.isFinite))
          : null,
      },
      droppedSimulationSecondsMax: {
        values: droppedSeries,
        mean: mean(droppedSeries),
        max: droppedSeries.filter(Number.isFinite).length
          ? Math.max(...droppedSeries.filter(Number.isFinite))
          : null,
      },
      overloadFrames: {
        values: overloadSeries,
        max: overloadSeries.filter(Number.isFinite).length
          ? Math.max(...overloadSeries.filter(Number.isFinite))
          : null,
      },
    },
    healthTrail,
    items: matrixItems.map((item) => ({
      key: item.key,
      preset: item.preset,
      repeat: item.repeat,
      outcome: item.outcome,
      gpuP50: finite(item.summary?.gpuComputeP95Ms?.p50),
      fpsP50: finite(item.summary?.fps?.p50),
      restorationSucceeded: item.restoration?.succeeded ?? null,
      deviceLost: Boolean(item.healthAfter?.deviceLost),
    })),
    interpretation: {
      userTriggeredReadbacksOnly: true,
      perFrameReadback: false,
      liteProfileDefault: runtimeProfile === 'lite',
      notTenMinuteWallUnlessMinutesSet: soakMinutes < 10,
      windowsNvidiaGate: false,
    },
  };
  await writeFile(join(outDir, 'SOAK_REPORT.json'), `${JSON.stringify(soakReport, null, 2)}\n`);
  const soakMd = [
    '# Rigid-motion soak report (macOS local)',
    '',
    `Generated: ${soakReport.generatedAt}`,
    `Quality: ${quality} · profile: ${runtimeProfile}`,
    `Wall: ${soakReport.wallMinutes.toFixed(2)} min · runs ${soakReport.completedRuns}/${soakReport.scheduledRuns}`,
    `Worst outcome: **${worstOutcome}** · deviceLost=${deviceLost} · hardFailure=${hardFailure}`,
    '',
    '## Outcomes',
    '',
    `- go: ${soakReport.outcomeHistogram.go}`,
    `- conditional-go: ${soakReport.outcomeHistogram['conditional-go']}`,
    `- no-go: ${soakReport.outcomeHistogram['no-go']}`,
    `- failed: ${soakReport.outcomeHistogram.failed}`,
    '',
    '## Stability',
    '',
    `- GPU p50 mean/min/max: ${soakReport.stability.gpuComputeP50Ms.mean?.toFixed?.(1) ?? 'n/a'}`
    + ` / ${soakReport.stability.gpuComputeP50Ms.min?.toFixed?.(1) ?? 'n/a'}`
    + ` / ${soakReport.stability.gpuComputeP50Ms.max?.toFixed?.(1) ?? 'n/a'} ms`,
    `- FPS p50 mean/min/max: ${soakReport.stability.fpsP50.mean?.toFixed?.(1) ?? 'n/a'}`
    + ` / ${soakReport.stability.fpsP50.min?.toFixed?.(1) ?? 'n/a'}`
    + ` / ${soakReport.stability.fpsP50.max?.toFixed?.(1) ?? 'n/a'}`,
    `- dropped sim seconds max: ${soakReport.stability.droppedSimulationSecondsMax.max ?? 'n/a'}`,
    `- overload frames max: ${soakReport.stability.overloadFrames.max ?? 'n/a'}`,
    `- restoration fails: ${restorationFails}`,
    '',
    '## Runs',
    '',
  ];
  for (const item of soakReport.items) {
    soakMd.push(
      `- **${item.key}**: ${item.outcome ?? 'FAILED'}`
      + ` · gpuP50=${item.gpuP50?.toFixed?.(1) ?? '?'}`
      + ` · fpsP50=${item.fpsP50?.toFixed?.(1) ?? '?'}`
      + ` · restore=${item.restorationSucceeded}`
      + (item.deviceLost ? ' · DEVICE LOST' : ''),
    );
  }
  soakMd.push('');
  soakMd.push('Not a Windows/NVIDIA gate claim. Lite soak complements the 10 min wall soak in the runbook.');
  soakMd.push('');
  await writeFile(join(outDir, 'SOAK_REPORT.md'), `${soakMd.join('\n')}\n`);
  console.log(`[browser-campaign] wrote ${join(outDir, 'SOAK_REPORT.json')}`);
  console.log(
    `[browser-campaign] soak wall=${soakReport.wallMinutes.toFixed(2)}m`
    + ` worst=${worstOutcome}`
    + ` gpuMean=${soakReport.stability.gpuComputeP50Ms.mean?.toFixed?.(1) ?? '?'}`
    + ` fpsMean=${soakReport.stability.fpsP50.mean?.toFixed?.(1) ?? '?'}`
    + ` deviceLost=${deviceLost}`,
  );
}

if (hardFailure) process.exit(1);
process.exit(worstOutcome === 'no-go' ? 2 : 0);
