#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

function numericArg(name, fallback) {
  const value = Number(arg(name, String(fallback)));
  return Number.isFinite(value) ? value : fallback;
}

function parseControlsPatch() {
  const raw = arg('controls');
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--controls doit contenir un objet JSON.');
  }
  return parsed;
}

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = resolve(rootDir, 'validation-artifacts', 'volume-look-diagnostic');
const label = arg('label', 'current').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) || 'current';
const controlsPatch = parseControlsPatch();
const thresholds = {
  maxGpuRenderP95Ms: numericArg('max-gpu-render-p95', 16.7),
  maxFrameIntervalP95Ms: numericArg('max-frame-p95', 22),
  maxWhiteClippedShare: numericArg('max-white-clipped-share', 0.08),
  maxBrightNeutralShare: numericArg('max-bright-neutral-share', 0.4),
  maxTemporalHighDeltaShare: numericArg('max-temporal-high-delta-share', 0.025),
  minGpuSamples: Math.max(12, Math.round(numericArg('min-gpu-samples', 24))),
};

async function analyzePngPair(window, firstPng, secondPng) {
  return window.evaluate(async ({ firstBase64, secondBase64 }) => {
    async function imageData(base64) {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas2D indisponible pour le diagnostic explicite.');
      context.drawImage(image, 0, 0);
      return {
        width: canvas.width,
        height: canvas.height,
        pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
      };
    }

    const [first, second] = await Promise.all([
      imageData(firstBase64),
      imageData(secondBase64),
    ]);
    if (first.width !== second.width || first.height !== second.height) {
      throw new Error('Les deux captures du diagnostic n’ont pas la même taille.');
    }

    // Fixed relative plume ROI: excludes the left UI overlay and most of the
    // illuminated floor. It is only valid for this fixed Electron viewport.
    const x0 = Math.floor(first.width * 0.21);
    const x1 = Math.ceil(first.width * 0.52);
    const y0 = Math.floor(first.height * 0.06);
    const y1 = Math.ceil(first.height * 0.58);
    const roiWidth = x1 - x0;
    const roiHeight = y1 - y0;
    const roiPixels = Math.max(1, roiWidth * roiHeight);
    const luminance = new Float32Array(roiPixels);
    let clipped = 0;
    let nearWhite = 0;
    let bright = 0;
    let brightNeutral = 0;
    let warmColored = 0;
    let temporalHighDelta = 0;

    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const sourceIndex = (y * first.width + x) * 4;
        const roiIndex = (y - y0) * roiWidth + (x - x0);
        const red = first.pixels[sourceIndex] / 255;
        const green = first.pixels[sourceIndex + 1] / 255;
        const blue = first.pixels[sourceIndex + 2] / 255;
        const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        const maximum = Math.max(red, green, blue);
        const minimum = Math.min(red, green, blue);
        const saturation = maximum > 0 ? (maximum - minimum) / maximum : 0;
        luminance[roiIndex] = luma;

        if (first.pixels[sourceIndex] >= 254
          && first.pixels[sourceIndex + 1] >= 254
          && first.pixels[sourceIndex + 2] >= 254) clipped += 1;
        if (first.pixels[sourceIndex] >= 245
          && first.pixels[sourceIndex + 1] >= 245
          && first.pixels[sourceIndex + 2] >= 245) nearWhite += 1;
        if (luma >= 0.7) {
          bright += 1;
          if (saturation <= 0.16) brightNeutral += 1;
          if (red >= green && green > blue * 1.04 && saturation >= 0.12) warmColored += 1;
        }

        const temporalDelta = Math.max(
          Math.abs(first.pixels[sourceIndex] - second.pixels[sourceIndex]),
          Math.abs(first.pixels[sourceIndex + 1] - second.pixels[sourceIndex + 1]),
          Math.abs(first.pixels[sourceIndex + 2] - second.pixels[sourceIndex + 2]),
        );
        if (temporalDelta > 20) temporalHighDelta += 1;
      }
    }

    const residuals = [];
    let localBrightPoints = 0;
    for (let y = 1; y < roiHeight - 1; y += 1) {
      for (let x = 1; x < roiWidth - 1; x += 1) {
        const index = y * roiWidth + x;
        const neighborMean = (
          luminance[index - 1]
          + luminance[index + 1]
          + luminance[index - roiWidth]
          + luminance[index + roiWidth]
        ) * 0.25;
        const residual = Math.abs(luminance[index] - neighborMean);
        residuals.push(residual);
        if (luminance[index] - neighborMean > 0.1) localBrightPoints += 1;
      }
    }
    residuals.sort((a, b) => a - b);
    const residualP95 = residuals[Math.floor(Math.max(0, residuals.length - 1) * 0.95)] ?? 0;

    return {
      width: first.width,
      height: first.height,
      roi: { x0, y0, x1, y1, width: roiWidth, height: roiHeight },
      whiteClippedShare: clipped / roiPixels,
      nearWhiteShare: nearWhite / roiPixels,
      brightNeutralShare: brightNeutral / Math.max(1, bright),
      warmColoredShare: warmColored / Math.max(1, bright),
      temporalHighDeltaShare: temporalHighDelta / roiPixels,
      spatialResidualP95: residualP95,
      localBrightPointShare: localBrightPoints / Math.max(1, residuals.length),
    };
  }, {
    firstBase64: firstPng.toString('base64'),
    secondBase64: secondPng.toString('base64'),
  });
}

async function captureCanvasPng(electronApp, window, bounds, outputPath) {
  const browserWindow = await electronApp.browserWindow(window);
  const captureBounds = {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height)),
  };
  const base64 = await browserWindow.evaluate(async (nativeWindow, rect) => {
    const image = await nativeWindow.capturePage(rect);
    return image.toPNG().toString('base64');
  }, captureBounds);
  const png = Buffer.from(base64, 'base64');
  await writeFile(outputPath, png);
  return png;
}

await mkdir(artifactDir, { recursive: true });
let electronApp;
let exitCode = 1;

try {
  electronApp = await electron.launch({ args: ['.', '--entry=legacy.html'], cwd: rootDir, timeout: 30_000 });
  const window = await electronApp.firstWindow({ timeout: 30_000 });
  const rendererErrors = [];
  window.on('console', (message) => {
    if (message.type() === 'error') rendererErrors.push(message.text().slice(0, 500));
  });
  window.on('pageerror', (error) => rendererErrors.push(error.message.slice(0, 500)));

  await window.waitForURL((url) => url.protocol === 'flame-lab:', { timeout: 15_000 });
  await window.waitForFunction(() => Boolean(window.__FLAME_LAB_TEST_API__), null, {
    timeout: 15_000,
  });
  await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.waitUntilReady(40_000));

  const runtime = await window.evaluate(async ({ patch, requiredSamples }) => {
    const api = window.__FLAME_LAB_TEST_API__;
    if (!api) throw new Error('API de test Flame Lab absente.');
    api.setVolumeControls({ ...(patch ?? {}), paused: false });
    const simulationDeadline = performance.now() + 25_000;
    let health = api.getRuntimeHealth();
    while (performance.now() < simulationDeadline) {
      health = api.getRuntimeHealth();
      const seconds = Number(health?.simulatedSeconds ?? 0);
      const samples = Number(health?.gpuTimingSamples ?? 0);
      if (seconds >= 2 && samples >= requiredSamples) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    // Performance is sampled while simulation is running. Paused rendering is
    // intentionally capped to 30 Hz and must not be reported as runtime FPS.
    const performanceHealth = api.getRuntimeHealth();
    api.setVolumeControls({ paused: true });
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
    const state = api.getState();
    return {
      health: performanceHealth,
      effective: {
        gpuComputeP50Ms: Number(state?.metrics?.gpuComputeP50Ms ?? 0),
        gpuRenderP50Ms: Number(state?.metrics?.gpuRenderP50Ms ?? 0),
        effectiveRaySteps: Number(state?.metrics?.effectiveRaySteps ?? 0),
        effectiveRenderScale: Number(state?.metrics?.effectiveRenderScale ?? 0),
        hybridMode: state?.metrics?.hybridMode ?? null,
        adaptiveRayActive: Boolean(state?.metrics?.adaptiveRayActive),
      },
    };
  }, { patch: controlsPatch, requiredSamples: thresholds.minGpuSamples });

  const canvas = window.locator('.flame-canvas');
  await canvas.waitFor({ state: 'visible', timeout: 10_000 });
  const canvasBounds = await canvas.boundingBox();
  if (!canvasBounds) throw new Error('Dimensions du canvas Flame Lab indisponibles.');
  const firstName = `${label}.png`;
  const secondName = `${label}-next.png`;
  // Native Electron capture avoids Playwright's element/page stability wait:
  // the WebGPU canvas is intentionally redrawn while the app is alive.
  const firstPng = await captureCanvasPng(
    electronApp,
    window,
    canvasBounds,
    resolve(artifactDir, firstName),
  );
  await window.waitForTimeout(250);
  const secondPng = await captureCanvasPng(
    electronApp,
    window,
    canvasBounds,
    resolve(artifactDir, secondName),
  );
  const visual = await analyzePngPair(window, firstPng, secondPng);
  const health = runtime.health;
  const failedChecks = [];
  const gpuRenderP95Ms = Number(health?.gpuRenderP95Ms ?? 0);
  const frameIntervalP95Ms = Number(health?.frameIntervalP95Ms ?? 0);

  if (health?.ready !== true) failedChecks.push('runtime-not-ready');
  if (health?.deviceLost !== false) failedChecks.push('gpu-device-lost');
  if (Number(health?.gpuTimingSamples ?? 0) < thresholds.minGpuSamples) failedChecks.push('insufficient-gpu-samples');
  if (gpuRenderP95Ms > thresholds.maxGpuRenderP95Ms) failedChecks.push('gpu-render-over-60hz-budget');
  if (frameIntervalP95Ms > thresholds.maxFrameIntervalP95Ms) failedChecks.push('frame-pacing-over-budget');
  if (visual.whiteClippedShare > thresholds.maxWhiteClippedShare) failedChecks.push('highlight-clipping');
  if (visual.brightNeutralShare > thresholds.maxBrightNeutralShare) failedChecks.push('pale-highlights');
  if (visual.temporalHighDeltaShare > thresholds.maxTemporalHighDeltaShare) failedChecks.push('temporal-grain');
  if (rendererErrors.length > 0) failedChecks.push('renderer-errors');

  const report = {
    schemaVersion: 2,
    method: 'electron-volume-look-diagnostic-v2',
    generatedAt: new Date().toISOString(),
    label,
    controlsPatch,
    thresholds,
    runtime: {
      ready: health?.ready ?? false,
      backend: health?.backend ?? null,
      quality: health?.quality ?? null,
      fps: Number(health?.fps ?? 0),
      frameIntervalP95Ms,
      frameCpuP95Ms: Number(health?.frameCpuP95Ms ?? 0),
      gpuComputeP95Ms: Number(health?.gpuComputeP95Ms ?? 0),
      gpuRenderP95Ms,
      gpuTimingSamples: Number(health?.gpuTimingSamples ?? 0),
      raySteps: Number(health?.raySteps ?? 0),
      renderScale: Number(health?.renderScale ?? 0),
      ...runtime.effective,
      bottleneck: health?.bottleneck ?? null,
      deviceLost: health?.deviceLost ?? null,
    },
    visual,
    failedChecks,
    rendererErrors,
    screenshots: [
      `validation-artifacts/volume-look-diagnostic/${firstName}`,
      `validation-artifacts/volume-look-diagnostic/${secondName}`,
    ],
    interpretation: {
      visualMetric: 'Proxies ROI de clipping, couleur et instabilité; pas une note esthétique.',
      capturePolicy: 'Deux captures explicites après pause; aucun readback ajouté à la boucle par frame.',
      platformClaim: 'macOS/Electron local uniquement',
    },
  };
  await writeFile(resolve(artifactDir, `${label}.json`), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  exitCode = failedChecks.length === 0 ? 0 : 1;
} finally {
  await electronApp?.close().catch(() => undefined);
}

process.exitCode = exitCode;
