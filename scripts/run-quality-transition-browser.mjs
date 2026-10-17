#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const variant = process.argv.includes('--after') ? 'after' : 'before';
const out = resolve('artifacts/plan-codex-2026-10-16/1.2', variant);
await mkdir(out, { recursive: true });
const report = { method: 'quality-transition-cpu-spans-v1', variant, errors: [],
  viewport: [1280, 900], dpr: 1, sharedMachine: true, simulationQualification: false };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', error => report.errors.push(error.message));
  const ready = quality => page.waitForFunction(({expected, checkPreview}) => {
    const state = window.__FLAME_LAB_TEST_API__?.getState();
    return state?.status.phase === 'ready' && state.quality === expected
      && (!checkPreview || !document.querySelector('.volume-loading-preview'));
  }, {expected:quality, checkPreview:variant === 'after'}, { timeout: 120_000 });
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=low', { waitUntil: 'domcontentloaded' });
  await ready('low');
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await page.evaluate(expectPreview => {
    const probe = window.__qualityTransitionProbe = { startedAt: performance.now(), sinceMs: Date.now(),
      firstPreviewMs: null, readyMs: null, active: true, expectPreview, phases: [] };
    const tick = () => {
      if (!probe.active) return;
      const state = window.__FLAME_LAB_TEST_API__.getState();
      const elapsed = performance.now() - probe.startedAt;
      const image = document.querySelector('.volume-loading-preview img');
      if (image?.complete && image.naturalWidth > 0 && probe.firstPreviewMs === null) probe.firstPreviewMs = elapsed;
      const phase = `${state.quality}:${state.status.phase}:${state.status.message}`;
      if (probe.phases.at(-1)?.phase !== phase) probe.phases.push({ elapsed, phase });
      if (state.quality === 'safe' && state.status.phase === 'ready'
        && (!probe.expectPreview || !document.querySelector('.volume-loading-preview'))) {
        probe.readyMs = elapsed; probe.active = false;
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, variant === 'after');
  await page.getByLabel('Qualité du volume 3D', { exact: true }).selectOption('safe');
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getState().quality === 'safe');
  await page.screenshot({ path: join(out, 'during-transition.png') });
  await ready('safe');
  await page.waitForFunction(() => window.__qualityTransitionProbe.readyMs !== null);
  report.transition = await page.evaluate(() => window.__qualityTransitionProbe);
  report.spans = await page.evaluate(async () => {
    const { getRuntimeEvents } = await import('/src/diagnostics/runtimeProfiler.ts');
    return getRuntimeEvents({ sinceMs: window.__qualityTransitionProbe.sinceMs })
      .filter(event => event.scope === 'volume3d-initialize').map(event => event.detail);
  });
  if (variant === 'after') {
    assert(report.transition.firstPreviewMs !== null && report.transition.firstPreviewMs <= 300,
      `loading preview must paint within 300 ms: ${report.transition.firstPreviewMs}`);
    assert.equal(await page.locator('.volume-loading-preview').count(), 0);
  }
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3);
  report.performance = await page.evaluate(() => new Promise(resolve => {
    const intervals = []; let previous; const startedAt = performance.now();
    const tick = now => {
      if (previous !== undefined) intervals.push(now - previous); previous = now;
      if (performance.now() - startedAt < 10_000) return requestAnimationFrame(tick);
      const ordered = [...intervals].sort((a,b) => a-b);
      const p = q => ordered[Math.min(ordered.length - 1, Math.floor(q * (ordered.length - 1)))];
      resolve({ durationMs: performance.now() - startedAt, sampleCount: intervals.length,
        medianFps: 1000 / p(.5), intervalP95Ms: p(.95),
        intervalMeanMs: intervals.reduce((a,b) => a+b, 0) / intervals.length });
    }; requestAnimationFrame(tick);
  }));
  await page.screenshot({ path: join(out, 'ready.png') });
  report.health = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
  report.remainingInitializationMarks = await page.evaluate(() =>
    performance.getEntries().filter(entry => entry.name.startsWith('flame-volume-init:')).length);
  assert.equal(report.remainingInitializationMarks, 0, 'User Timing entries must be cleared after initialization');
  assert.deepEqual(report.errors, []);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, transition: report.transition,
  spans: report.spans, performance: report.performance, failure: report.failure, out }));
