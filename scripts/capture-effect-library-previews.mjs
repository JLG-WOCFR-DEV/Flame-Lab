#!/usr/bin/env node
/**
 * Explicit Electron stills for the effect library. Off the per-frame loop:
 * apply each catalog card, wait simulated time after reset, pause, canvas.toBlob,
 * recrop/encode WebP. Not frozen-look-image-pair and not a Windows/NVIDIA gate.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron as electron } from 'playwright';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(rootDir, 'public/effect-library');

const {
  EFFECT_LIBRARY,
  EFFECT_LIBRARY_PREVIEW_CAPTURE,
} = await import(pathToFileURL(resolve(rootDir, 'src/workbench/effectLibrary.ts')).href);

async function captureWebGpuPng(window) {
  return window.evaluate(async () => {
    const canvas = document.querySelector('canvas.flame-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error('canvas.flame-canvas introuvable.');
    }
    const blob = await new Promise((resolveBlob, rejectBlob) => {
      canvas.toBlob((result) => {
        if (result) resolveBlob(result);
        else rejectBlob(new Error('canvas.toBlob a renvoyé null.'));
      }, 'image/png');
    });
    const buffer = new Uint8Array(await blob.arrayBuffer());
    if (buffer.byteLength < 256) {
      throw new Error('PNG WebGPU trop petit pour une vignette utile.');
    }
    let binary = '';
    for (const byte of buffer) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
}

async function encodeThumbnail(window, pngBase64, category) {
  return window.evaluate(async ({ pngBase64: source, width, height, mimeType, category: kind }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const srcW = image.naturalWidth;
    const srcH = image.naturalHeight;
    const probe = document.createElement('canvas');
    probe.width = srcW;
    probe.height = srcH;
    const probeContext = probe.getContext('2d', { willReadFrequently: true });
    if (!probeContext) throw new Error('Canvas2D indisponible pour le recadrage.');
    probeContext.drawImage(image, 0, 0);
    const pixels = probeContext.getImageData(0, 0, srcW, srcH).data;
    const lumas = [];
    for (let y = 0; y < srcH; y += 2) {
      for (let x = 0; x < srcW; x += 2) {
        const index = (y * srcW + x) * 4;
        lumas.push(0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2]);
      }
    }
    lumas.sort((a, b) => a - b);
    const background = lumas[Math.floor(lumas.length * 0.35)] ?? 0;
    const lumaCut = background + (kind === 'smoke' ? 7 : 14);
    const chromaMin = kind === 'smoke' ? 10 : 16;
    let minX = srcW;
    let minY = srcH;
    let maxX = 0;
    let maxY = 0;
    let hits = 0;
    for (let y = 0; y < srcH; y += 2) {
      for (let x = 0; x < srcW; x += 2) {
        const index = (y * srcW + x) * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        const chroma = Math.max(red, green, blue) - Math.min(red, green, blue);
        if (luma <= lumaCut && chroma <= chromaMin) continue;
        hits += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const ratio = width / height;
    let sx;
    let sy;
    let cropW;
    let cropH;
    if (hits < 48) {
      cropW = Math.max(1, Math.floor(srcW * 0.4));
      cropH = Math.max(1, Math.floor(cropW / ratio));
      sx = Math.max(0, Math.floor((srcW - cropW) * 0.55));
      sy = Math.max(0, Math.min(srcH - cropH, Math.floor((srcH - cropH) * 0.62)));
    } else {
      const padX = Math.floor((maxX - minX) * 0.32) + 12;
      const padY = Math.floor((maxY - minY) * 0.4) + 16;
      minX = Math.max(0, minX - padX);
      minY = Math.max(0, minY - padY);
      maxX = Math.min(srcW - 1, maxX + padX);
      maxY = Math.min(srcH - 1, maxY + padY);
      cropW = maxX - minX + 1;
      cropH = maxY - minY + 1;
      if (cropW / cropH < ratio) {
        const nextW = Math.min(srcW, Math.ceil(cropH * ratio));
        minX = Math.max(0, Math.min(srcW - nextW, minX - Math.floor((nextW - cropW) / 2)));
        cropW = nextW;
      } else {
        const nextH = Math.min(srcH, Math.ceil(cropW / ratio));
        minY = Math.max(0, Math.min(srcH - nextH, minY - Math.floor((nextH - cropH) / 2)));
        cropH = nextH;
      }
      sx = minX;
      sy = minY;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas2D indisponible pour l’encodage WebP.');
    context.drawImage(image, sx, sy, cropW, cropH, 0, 0, width, height);
    const blob = await new Promise((resolveBlob, rejectBlob) => {
      canvas.toBlob((result) => {
        if (result) resolveBlob(result);
        else rejectBlob(new Error('toBlob WebP a renvoyé null.'));
      }, mimeType, 0.88);
    });
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of buffer) binary += String.fromCharCode(byte);
    return {
      mimeType: blob.type,
      byteLength: buffer.byteLength,
      base64: btoa(binary),
    };
  }, {
    pngBase64,
    width: EFFECT_LIBRARY_PREVIEW_CAPTURE.width,
    height: EFFECT_LIBRARY_PREVIEW_CAPTURE.height,
    mimeType: EFFECT_LIBRARY_PREVIEW_CAPTURE.mimeType,
    category,
  });
}

await mkdir(outDir, { recursive: true });
let electronApp;
let exitCode = 1;

try {
  electronApp = await electron.launch({ args: ['.'], cwd: rootDir, timeout: 30_000 });
  const window = await electronApp.firstWindow({ timeout: 30_000 });
  const rendererErrors = [];
  window.on('console', (message) => {
    if (message.type() === 'error') rendererErrors.push(message.text().slice(0, 400));
  });
  window.on('pageerror', (error) => rendererErrors.push(error.message.slice(0, 400)));

  await window.waitForURL((url) => url.protocol === 'flame-lab:', { timeout: 20_000 });
  await window.waitForFunction(() => Boolean(window.__FLAME_LAB_TEST_API__), null, {
    timeout: 20_000,
  });
  await window.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120_000));
  await window.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  await window.locator('.flame-canvas').waitFor({ state: 'visible', timeout: 15_000 });
  await window.getByRole('button', { name: 'Cadrage par défaut' }).click({ timeout: 8_000 }).catch(() => undefined);

  const entries = [];
  for (const effect of EFFECT_LIBRARY) {
    const clicked = await window.evaluate((label) => {
      const button = [...document.querySelectorAll('button.volume-fx-card')]
        .find((node) => node.getAttribute('aria-label')?.startsWith(`${label},`));
      if (!(button instanceof HTMLButtonElement)) return false;
      button.click();
      return true;
    }, effect.label);
    if (!clicked) {
      throw new Error(`Carte bibliothèque introuvable pour ${effect.id}.`);
    }

    const holdSeconds = effect.category === 'smoke'
      ? EFFECT_LIBRARY_PREVIEW_CAPTURE.smokeSimulatedSeconds
      : EFFECT_LIBRARY_PREVIEW_CAPTURE.simulatedSeconds;

    await window.waitForFunction(() => (
      Number(window.__FLAME_LAB_TEST_API__?.getRuntimeHealth()?.activeEmitterSlots ?? 0) > 0
    ), null, { timeout: 20_000 });

    const holdResult = await window.evaluate(async (holdSeconds) => {
      const api = window.__FLAME_LAB_TEST_API__;
      const sleep = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms));
      const readSeconds = () => Number(api.getRuntimeHealth()?.simulatedSeconds ?? 0);
      const waitFrozen = async (timeoutMs) => {
        let previous = readSeconds();
        let stable = 0;
        const deadline = performance.now() + timeoutMs;
        while (performance.now() < deadline) {
          await sleep(70);
          const current = readSeconds();
          if (Math.abs(current - previous) < 1e-4) {
            stable += 1;
            if (stable >= 4) return current;
          } else {
            stable = 0;
          }
          previous = current;
        }
        return readSeconds();
      };

      const before = readSeconds();
      const rewindDeadline = performance.now() + 8_000;
      let rewound = false;
      while (performance.now() < rewindDeadline) {
        if (readSeconds() + 0.05 < before) {
          rewound = true;
          break;
        }
        await sleep(40);
      }
      api.setVolumeControls({ paused: false, emissionEnabled: true });
      await sleep(80);
      const origin = readSeconds();
      const target = origin + holdSeconds;
      const playDeadline = performance.now() + 90_000;
      while (performance.now() < playDeadline) {
        if (readSeconds() >= target - 0.04) break;
        await sleep(80);
      }
      const simulatedSeconds = readSeconds();
      if (simulatedSeconds < target - 0.08) {
        throw new Error(`Hold simulé non atteint (${simulatedSeconds.toFixed(2)} < ${target.toFixed(2)}).`);
      }
      api.setVolumeControls({
        paused: true,
        showDomainBounds: false,
        showWorldAxes: false,
        showEmitterMeshes: false,
        showEmitterWireframe: false,
        diagnosticGrid: false,
      });
      await waitFrozen(3_000);
      await sleep(180);
      return { origin, simulatedSeconds, rewound, holdSeconds };
    }, holdSeconds);

    const pngBase64 = await captureWebGpuPng(window);
    const encoded = await encodeThumbnail(window, pngBase64, effect.category);
    const bytes = Buffer.from(encoded.base64, 'base64');
    const fileName = `${effect.id}.webp`;
    await writeFile(resolve(outDir, fileName), bytes);
    entries.push({
      id: effect.id,
      label: effect.label,
      category: effect.category,
      simulatedSeconds: holdSeconds,
      capturedSimulatedSeconds: holdResult.simulatedSeconds,
      originSimulatedSeconds: holdResult.origin,
      rewound: holdResult.rewound,
      src: `/effect-library/${fileName}`,
      byteLength: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mimeType: encoded.mimeType,
    });
    console.log(`[effect-library:capture] ${effect.id} ${bytes.byteLength} octets`);
  }

  const sidecar = {
    method: EFFECT_LIBRARY_PREVIEW_CAPTURE.method,
    generatedAt: new Date().toISOString(),
    quality: EFFECT_LIBRARY_PREVIEW_CAPTURE.quality,
    simulatedSeconds: EFFECT_LIBRARY_PREVIEW_CAPTURE.simulatedSeconds,
    smokeSimulatedSeconds: EFFECT_LIBRARY_PREVIEW_CAPTURE.smokeSimulatedSeconds,
    pixelSize: [
      EFFECT_LIBRARY_PREVIEW_CAPTURE.width,
      EFFECT_LIBRARY_PREVIEW_CAPTURE.height,
    ],
    mimeType: EFFECT_LIBRARY_PREVIEW_CAPTURE.mimeType,
    camera: 'volume-home',
    capturePolicy: 'Clic réel de carte, reset de champs, 2 s (feu) / 8 s (fumée) simulées, gizmos masqués le temps du still, pause, canvas.toBlob WebGPU, recadrage sur le volume, WebP. Aucun readback ajouté à la boucle par frame.',
    platformClaim: 'macOS/Electron local uniquement ; ne remplace pas la gate Windows 11/Chrome/Edge/NVIDIA.',
    totalByteLength: entries.reduce((sum, item) => sum + item.byteLength, 0),
    rendererErrors,
    entries,
  };
  await writeFile(resolve(outDir, 'sidecar.json'), `${JSON.stringify(sidecar, null, 2)}\n`);
  console.log(`[effect-library:capture] sidecar ${sidecar.totalByteLength} octets au total.`);
  if (rendererErrors.length > 0) {
    throw new Error(`Erreurs renderer pendant la capture : ${rendererErrors[0]}`);
  }
  exitCode = 0;
} finally {
  await electronApp?.close().catch(() => undefined);
}

process.exitCode = exitCode;
