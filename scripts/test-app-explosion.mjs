import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';
import { getPreset } from '../src/core/presets.ts';

// Explicit visual snapshots at simulated phases, never a per-frame readback.
// Start the dedicated worktree server through Portly before running this check.
const base = process.env.APP_URL ?? 'http://localhost:5209/';
const out = resolve('artifacts/refonte/C9/explosion');
await mkdir(out, { recursive: true });
const document = createSceneDocument('bois', 'S');
const height = getPreset(document.preset).worldHeight;
document.camera = { position: [0, height * 0.6, height * 2.4], target: [0, height * 0.5, 0], fov: 40 };
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(120_000);
const report = { browser: browser.version(), recipe: document.preset, tier: document.tier,
  scope: 'Luminous screen footprint above the existing fire; this view and these simulated phases only.', phases: [], errors: [] };
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });

async function captureAt(time) {
  return await page.evaluate(async (target) => {
    const core = window.__FLAME_CORE__;
    const time = await new Promise((resolve) => {
      const off = core.onMetrics((metrics) => {
        if (metrics.simulationTime + 1e-8 < target) return;
        core.stop(); off(); resolve(metrics.simulationTime);
      });
      core.start();
    });
    core.renderFrame();
    return { time, png: document.querySelector('canvas').toDataURL('image/png').split(',')[1] };
  }, time);
}

try {
  await page.goto(createShareUrl(document, base)); await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  const projection = await page.evaluate(async (h) => {
    const core = window.__FLAME_CORE__;
    core.stop();
    const screen = (y) => {
      const p = core.camera.position.clone().set(0, y, 0).project(core.camera);
      return { x: (p.x + 1) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2 };
    };
    return { aim: screen(h * 0.5), top: screen(h).y, bottom: screen(0).y, cutoff: screen(h * 0.25).y };
  }, height);
  const phases = [1 / 30, 1 / 15, 0.1, 0.2, 0.3, 0.45, 0.6];
  await page.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  const baseline = [];
  for (const phase of phases) baseline.push(await captureAt(phase));

  await page.locator('canvas').focus(); await page.keyboard.press('6');
  await page.locator('.tool-dock [aria-pressed="true"]').filter({ hasText: 'Explosion' }).waitFor();
  await page.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const setInput = core.setToolInput.bind(core);
    core.setToolInput = (input) => { window.explosionInput = input; setInput(input); };
    const setBrushes = core.setToolBrushes.bind(core);
    window.explosionBrushes = [];
    core.setToolBrushes = (brushes) => { if (brushes.length) window.explosionBrushes.push(brushes); setBrushes(brushes); };
  });
  await page.mouse.move(projection.aim.x, projection.aim.y); await page.mouse.down();
  report.input = await page.evaluate(() => window.explosionInput);
  assert.equal(report.input?.tool, 'explosion'); assert.equal(report.input.active, true);
  for (const [index, phase] of phases.entries()) {
    const frame = await captureAt(phase);
    // Keep the press across a simulated step; a paused core cannot see edges.
    if (index === 0) await page.mouse.up();
    const file = `explosion-${phase.toFixed(2)}s.png`;
    await writeFile(resolve(out, file), Buffer.from(frame.png, 'base64'));
    const footprint = await page.evaluate(async ({ before, after, projection }) => {
      const pixels = async (encoded) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
        return ctx.getImageData(0, 0, canvas.width, canvas.height);
      };
      const old = await pixels(before), shot = await pixels(after);
      let top = shot.height, bottom = -1, count = 0, peakRed = 0;
      for (let y = Math.max(0, Math.floor(projection.top)); y < Math.min(shot.height, projection.cutoff); y++) {
        for (let x = 0; x < shot.width; x++) {
          const i = (x + shot.width * y) * 4;
          const [r, g, b] = shot.data.subarray(i, i + 3);
          peakRed = Math.max(peakRed, r - old.data[i]);
          if (r > 80 && r > g * 1.05 && r > b * 1.4 && r > old.data[i] + 25) {
            top = Math.min(top, y); bottom = Math.max(bottom, y); count++;
          }
        }
      }
      return { count, peakRed, heightInDomain: count ? (bottom - top + 1) / (projection.bottom - projection.top) : 0 };
    }, { before: baseline[index].png, after: frame.png, projection });
    report.phases.push({ time: frame.time, baselineTime: baseline[index].time, file, ...footprint });
  }
  report.emittedPuff = await page.evaluate(() => window.explosionBrushes[0]?.[0]);
  assert.ok(report.phases.some((p) => p.count > 10), 'the visual shot is visible');
  // C211 made the plume taller on purpose (about 65 % of the frame); it must still leave air above it.
  assert.ok(report.phases.every((p) => p.heightInDomain <= 0.75), 'the plume leaves a quarter of the frame free');
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.errors.push(error.stack ?? String(error)); process.exitCode = 1;
} finally {
  await context.close(); await browser.close();
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
