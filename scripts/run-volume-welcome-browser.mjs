#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/1.3');
await mkdir(out, { recursive: true });
const report = { method: 'first-visit-wood-welcome-v1', errors: [], checks: [], sharedMachine: true };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage(); page.setDefaultTimeout(120_000);
  page.on('pageerror', error => report.errors.push(error.message));
  const ready = () => page.waitForFunction(() => {
    const state = window.__FLAME_LAB_TEST_API__?.getState();
    return state?.status.phase === 'ready' && !state.sceneBusy;
  });
  const palette = async () => {
    await page.getByRole('button', { name: /Ouvrir la palette de commandes/ }).click();
    await page.getByRole('searchbox', { name: 'Rechercher une commande' }).waitFor();
  };
  await page.addInitScript(() => {
    const probe = window.__welcomeProbe = { firstReady: null, firstIgnition: null, active: true };
    const tick = () => {
      if (!probe.active) return;
      const state = window.__FLAME_LAB_TEST_API__?.getState();
      if (state?.status.phase === 'ready' && probe.firstReady === null) probe.firstReady = performance.now();
      const wood = state?.emitterScene?.emitters.find(e => e.model.name === 'Foyer de bois');
      if (wood && ['igniting', 'burning'].includes(wood.lifecycle) && probe.firstIgnition === null) probe.firstIgnition = performance.now();
      requestAnimationFrame(tick);
    }; requestAnimationFrame(tick);
  });
  await page.goto('http://127.0.0.1:5199/legacy.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.volume-welcome').waitFor();
  await page.waitForFunction(() => window.__welcomeProbe.firstIgnition !== null);
  report.timing = await page.evaluate(() => {
    const probe = window.__welcomeProbe;
    return { firstReady: probe.firstReady, firstIgnition: probe.firstIgnition,
      ignitionAfterFirstFrameMs: probe.firstIgnition - probe.firstReady };
  });
  assert(report.timing.ignitionAfterFirstFrameMs <= 3000, 'first ignition must occur within three seconds of initial readiness');
  await page.waitForFunction(() => performance.now() >= window.__welcomeProbe.firstReady + 3000);
  assert.equal(await page.locator('.app-shell[data-presentation="true"]').count(), 1);
  assert.equal(await page.locator('.control-panel:visible').count(), 0);
  assert.equal(await page.locator('.volume-layers:visible').count(), 0);
  await page.screenshot({ path: join(out, 'welcome-at-three-seconds.png') });
  report.checks.push('fresh visit loads Bois, ignites, frames the scene and hides technical panels');
  await page.evaluate(() => { window.__welcomeProbe.active = false; });
  report.performance = await page.evaluate(() => new Promise(resolve => {
    const intervals = []; let previous; const began = performance.now();
    const tick = now => {
      if (previous !== undefined) intervals.push(now - previous); previous = now;
      if (performance.now() - began < 10000) return requestAnimationFrame(tick);
      const values = [...intervals].sort((a,b) => a-b), p = q => values[Math.floor(q * (values.length - 1))];
      resolve({ samples: values.length, medianFps: 1000 / p(.5), p95Ms: p(.95),
        meanMs: intervals.reduce((a,b) => a+b,0) / intervals.length });
    }; requestAnimationFrame(tick);
  }));
  await page.getByRole('button', { name: 'Lance-flammes', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.volume-welcome button:disabled'));
  assert.equal(await page.getByRole('button', { name: 'Lance-flammes', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.viewport-interaction-surface[data-tool="flamethrower"]').count(), 1);
  await page.getByRole('button', { name: 'Arroser', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.volume-welcome button:disabled'));
  assert.equal(await page.getByRole('button', { name: 'Arroser', exact: true }).getAttribute('aria-pressed'), 'true');
  report.checks.push('both welcome toys select their existing interaction while presentation remains active');
  await page.getByRole('button', { name: 'Explorer les réglages', exact: true }).click();
  assert.equal(await page.locator('.volume-welcome').count(), 0);
  assert.equal(await page.locator('.app-shell[data-presentation="false"]').count(), 1);
  await page.getByRole('button', { name: 'Présentation', exact: true }).click();
  assert.equal(await page.locator('.volume-welcome').count(), 0, 'ordinary presentation must not reopen the first-visit card');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.app-shell[data-presentation="false"]').count(), 1);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true }));
  await palette();
  await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill('Sauvegarder dans Flame Lab');
  await page.getByRole('option', { name: /Sauvegarder dans Flame Lab/ }).click();
  await ready();
  report.savedEmitter = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState().emitterScene.selectedEmitterId);
  assert.equal(await page.evaluate(() => localStorage.getItem('flame-lab-welcome-seen-v1')), '1');
  await page.reload(); await ready();
  await page.waitForFunction(id => window.__FLAME_LAB_TEST_API__.getState().emitterScene.selectedEmitterId === id, report.savedEmitter);
  assert.equal(await page.locator('.volume-welcome').count(), 0);
  report.checks.push('returning visit restores the actual local scene without welcome');
  await palette();
  await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill('Comprendre Flame Lab');
  await page.getByRole('option', { name: /Comprendre Flame Lab/ }).click();
  await page.getByRole('button', { name: 'Revoir l’accueil', exact: true }).click();
  await page.locator('.volume-welcome').waitFor();
  report.checks.push('Guide replays the real welcome');
  await page.screenshot({ path: join(out, 'welcome-replayed.png') });
  assert.deepEqual(report.errors, []);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
  report.state = await page?.evaluate(() => window.__FLAME_LAB_TEST_API__?.getState()).catch(() => null);
} finally {
  await browser?.close();
  await writeFile(join(out, 'welcome-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, checks: report.checks, timing: report.timing,
  performance: report.performance, failure: report.failure, out }));
