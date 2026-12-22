// C181: measure gesture-to-first-displayed-change latency (p50/p95 vs 100 ms target) on tsl and approx,
// and separate touch watering-can aim marker appearance from the intentional TOUCH_AIM_MS (220 ms) pour delay.
// Usage: npm run c181:latency -- --port 5767 --out artifacts/refonte/C181/latency
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { TOUCH_AIM_MS } from '../../src/app/useToolInput.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { waitForCampaignLock } from './render-budget-analysis.mjs';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C181/latency' }, trials: { type: 'string', default: '8' } } });
const port = Number(values.port), out = resolve(values.out), trials = Number(values.trials);
assert.ok(Number.isInteger(port) && port >= 5200 && trials >= 3);
await mkdir(out, { recursive: true });
const base = `http://127.0.0.1:${port}`;

function stats(values) {
  const s = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { count: s.length, min: Number(s[0].toFixed(2)), p50: Number(median.toFixed(2)), p95: Number(s[Math.ceil(s.length * 0.95) - 1].toFixed(2)), max: Number(s.at(-1).toFixed(2)) };
}

const release = await waitForCampaignLock(() => acquireCampaignLock('C181 latence de geste'), { timeoutMs: 300000 });
let browser;
const report = {
  lot: 'C181',
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  targetP95Ms: 100,
  intentionalTouchPourDelayMs: TOUCH_AIM_MS,
  startedAt: new Date().toISOString(),
  cases: {},
};
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  report.browser = browser.version();

  for (const engine of ['tsl', 'approx']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const url = engine === 'approx' ? `${base}/?engine=approx&preset=bois&tier=S` : `${base}/?preset=bois&tier=M`;
      await page.goto(url);
      await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
      // Select Souffle tool (key 3 -> tools: none, lance, souffle, eau).
      await page.keyboard.press('3');
      await page.waitForTimeout(400);

      const pointerLatencies = [];
      const keyLatencies = [];
      const box = await page.locator('#flame-viewport').boundingBox();
      const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.5;
      for (let i = 0; i < trials; i++) {
        await page.evaluate(() => {
          const core = window.__FLAME_CORE__;
          window.__C181_LAT__ = { t0: performance.now(), first: null, done: false };
          const off = core.onMetrics((m) => {
            if (!window.__C181_LAT__.done && m.substeps > 0) {
              window.__C181_LAT__.first = performance.now() - window.__C181_LAT__.t0;
              window.__C181_LAT__.done = true;
              off();
            }
          });
          window.__C181_OFF__ = off;
        });
        await page.mouse.move(cx, cy);
        await page.evaluate(() => { window.__C181_LAT__.t0 = performance.now(); });
        await page.mouse.down();
        const ms = await page.evaluate(async () => {
          const t0 = window.__C181_LAT__.t0;
          await new Promise((r) => {
            const check = () => { if (window.__C181_LAT__.done || performance.now() - t0 > 500) r(); else requestAnimationFrame(check); };
            requestAnimationFrame(check);
          });
          window.__C181_OFF__?.();
          return window.__C181_LAT__.first;
        });
        await page.mouse.up();
        if (ms !== null) pointerLatencies.push(ms);
        await page.waitForTimeout(150);

        const beforeLeft = await page.evaluate(() => document.querySelector('.keyboard-aim')?.style.left ?? '');
        await page.evaluate(() => {
          document.querySelector('#flame-viewport')?.focus();
          window.__C181_KT0__ = performance.now();
        });
        await page.keyboard.press('ArrowRight');
        const kms = await page.evaluate(async (prev) => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const afterLeft = document.querySelector('.keyboard-aim')?.style.left ?? '';
          return afterLeft !== prev ? performance.now() - window.__C181_KT0__ : null;
        }, beforeLeft);
        if (kms !== null) keyLatencies.push(kms);
        await page.waitForTimeout(120);
      }

      // Separate canvas rAF acknowledgement timing from simulation step.
      const toolToggleMs = [];
      for (const key of ['4', '3']) {
        await page.evaluate(() => { window.__C181_TT0__ = performance.now(); });
        await page.keyboard.press(key);
        const ms = await page.evaluate(async () => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return performance.now() - window.__C181_TT0__;
        });
        toolToggleMs.push(ms);
      }
      report.cases[engine] = {
        pointerToNextRenderedStepMs: stats(pointerLatencies),
        keyboardAimDomUpdateMs: stats(keyLatencies),
        toolToggleMs: stats(toolToggleMs),
        meets100msTarget: Boolean(stats(pointerLatencies)?.p95 <= 100 && stats(keyLatencies)?.p95 <= 100),
        errors,
      };
      console.log(`latency ${engine}:`, JSON.stringify(report.cases[engine]));
    } finally { await context.close(); }
  }

  // Touch watering-can on TSL Bois: measure marker appearance vs intentional TOUCH_AIM_MS pour start.
  const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  try {
    const page = await touchCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/?preset=bois&tier=M`);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
    await page.keyboard.press('4'); // Eau
    await page.waitForTimeout(500);
    const cdp = await touchCtx.newCDPSession(page);
    const box = await page.locator('#flame-viewport').boundingBox();
    const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.58;
    const markerTimes = [], pourTimes = [];
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        window.__C181_TOUCH__ = { t0: performance.now(), markerMs: null, pourMs: null, stop: false };
        const svg = document.querySelector('svg.water-aim');
        const core = window.__FLAME_CORE__;
        const tick = () => {
          const st = window.__C181_TOUCH__;
          if (st.markerMs === null && svg && svg.style.display !== 'none') st.markerMs = performance.now() - st.t0;
          if (st.pourMs === null && core.toolInput?.active === true && core.toolInput.tool === 'eau') st.pourMs = performance.now() - st.t0;
          if (!st.stop && (st.markerMs === null || st.pourMs === null) && performance.now() - st.t0 < 900) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
      await page.waitForTimeout(450);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const res = await page.evaluate(() => { window.__C181_TOUCH__.stop = true; return { markerMs: window.__C181_TOUCH__.markerMs, pourMs: window.__C181_TOUCH__.pourMs }; });
      if (res.markerMs !== null) markerTimes.push(res.markerMs);
      if (res.pourMs !== null) pourTimes.push(res.pourMs);
      await page.waitForTimeout(250);
    }
    report.cases.touchWaterBois = {
      markerAppearMs: stats(markerTimes),
      pourStartMs: stats(pourTimes),
      intentionalDelayMs: TOUCH_AIM_MS,
      note: 'Émulation tactile Chrome sur Mac M4 ; ne qualifie pas un téléphone réel.',
      errors,
    };
    console.log('latency touchWaterBois:', JSON.stringify(report.cases.touchWaterBois));
  } finally { await touchCtx.close(); }
} finally {
  await browser?.close();
  release();
  report.endedAt = new Date().toISOString();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
