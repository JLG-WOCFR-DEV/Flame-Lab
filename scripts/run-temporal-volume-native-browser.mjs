#!/usr/bin/env node
/** Three native reference scenes; explicit captures and field bundles, never a frame readback loop. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const out = resolve('artifacts/plan-codex-2026-10-16/2.1/before');
await mkdir(out, { recursive: true });
const report = { method: 'temporal-volume-native-reference-v1',
  referenceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  sharedMachine: true, scenes: [], errors: [] };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  for (const scene of ['default', 'bois', 'torche']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(); page.setDefaultTimeout(120_000);
    page.on('pageerror', error => report.errors.push({ scene, error: error.message }));
    page.on('console', message => {
      if (message.type() === 'error' && /WebGPU|device.?lost|pipeline|validation/i.test(message.text())) {
        report.errors.push({ scene, error: message.text().slice(0, 1000) });
      }
    });
    const ready = () => page.waitForFunction(() => {
      const state = window.__FLAME_LAB_TEST_API__?.getState();
      return state?.status.phase === 'ready' && !state.sceneBusy && !document.querySelector('.volume-loading-preview');
    });
    const command = async label => {
      await page.keyboard.press('Meta+k');
      await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill(label);
      await page.getByRole('option').filter({ hasText: label }).click();
    };
    try {
      await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe', { waitUntil: 'domcontentloaded' }); await ready();
      const skip = page.getByRole('button', { name: 'Passer', exact: true });
      if (await skip.count()) await skip.click();
      await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true, temporalDenoise: false, qualityPolicy: 'fixed' }));
      if (scene === 'bois') {
        await page.getByRole('radio', { name: 'Scènes', exact: true }).check();
        await page.getByRole('button', { name: /^Foyer de bois/ }).click(); await ready();
        await page.getByRole('button', { name: 'Allumer le foyer', exact: true }).click();
      } else if (scene === 'torche') {
        await page.getByRole('button', { name: /^Torche, feu/ }).click(); await ready();
      }
      await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true, temporalDenoise: false, qualityPolicy: 'fixed' }));
      await command('Réinitialiser les champs'); await ready();
      await page.getByRole('button', { name: 'Présentation', exact: true }).click();
      const result = { scene, camera: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getVolumeCameraPose()), captures: [] };
      report.scenes.push(result);
      for (const target of [3, 6]) {
        await page.evaluate(target => new Promise(resolve => {
          const api = window.__FLAME_LAB_TEST_API__; api.setVolumeControls({ paused: false });
          const tick = () => {
            const observed = api.getRuntimeHealth().simulatedSeconds;
            if (observed < target) return requestAnimationFrame(tick);
            api.setVolumeControls({ paused: true }); resolve({ observed });
          }; requestAnimationFrame(tick);
        }), target);
        // The native metrics publish sparsely. Record the actual held time in the bundle;
        // target 3/6 s labels are scheduling targets, never claims of exact fixed-step arrival.
        const aa = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.captureLookImagePair({ mode: 'aa' }));
        assert.equal(aa.pixels.identical, true);
        const png = `${scene}-${target}s.png`;
        await page.locator('.flame-canvas').screenshot({ path: join(out, png) });
        const downloadPromise = page.waitForEvent('download');
        await command('Exporter la scène avec les champs');
        const download = await downloadPromise;
        const bundle = `${scene}-${target}s.flame-scene`; await download.saveAs(join(out, bundle)); await ready();
        const bytes = await readFile(join(out, bundle));
        const manifest = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString('utf8'));
        assert.equal(manifest.scene.controls.temporalDenoise, false);
        const capture = { target, aa, png, bundle,
          capturedAtSimulationTime: manifest.fields.capturedAtSimulationTime,
          bundleVersion: bytes.readUInt32LE(8),
          heldHealth: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth()),
          camera: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getVolumeCameraPose()) };
        result.captures.push(capture);
        await writeFile(join(out, 'progress.json'), JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify({ scene, target, time: capture.capturedAtSimulationTime, aa: aa.pixels.identical, bundle }));
      }
      if (scene === 'default') {
        await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: false }));
        result.performance = await page.evaluate(() => new Promise(resolve => {
          const intervals = []; let previous; const start = performance.now();
          const tick = now => {
            if (previous !== undefined) intervals.push(now - previous); previous = now;
            if (now - start < 10_000) return requestAnimationFrame(tick);
            const sorted = [...intervals].sort((a,b) => a-b), p = q => sorted[Math.floor(q*(sorted.length-1))];
            resolve({ durationMs: now-start, samples: intervals.length, medianFps: 1000/p(.5),
              intervalP95Ms: p(.95), intervalMeanMs: intervals.reduce((a,b)=>a+b,0)/intervals.length });
          }; requestAnimationFrame(tick);
        }));
      }
    } finally { await context.close(); }
    assert.deepEqual(report.errors, []);
  }
  report.result = 'PASS';
} catch (error) { report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally {
  await browser?.close();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, failure: report.failure }));
