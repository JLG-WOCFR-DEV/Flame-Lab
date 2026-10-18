#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const verified = await verifyCurrentDesktopBuild(root);
const out = join(root, 'artifacts/quality-2026-09-19/qa', verified.identity.buildId.slice(0,16));
await mkdir(out, { recursive: true });
const userData = await mkdtemp(join(tmpdir(), 'flame-library-qa-'));
let app;
const checks = [];
try {
  app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
  const page = await app.firstWindow();
  await page.goto('flame-lab://app/legacy.html?quality=safe');
  const requests = [];
  const errors = [];
  page.on('request', (request) => { if (request.url().includes('-atlas.webp')) requests.push(request.url()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForFunction(() => !!window.__FLAME_LAB_TEST_API__);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await verifyRendererForCampaign(page, verified);
  const nativeCapture = async (file, rect) => {
    const clip = rect ? Object.fromEntries(Object.entries(rect).map(([key,value]) => [key,Math.round(value)])) : undefined;
    const encoded = await app.evaluate(async ({ BrowserWindow }, clip) =>
      (await BrowserWindow.getAllWindows()[0].capturePage(clip)).toPNG().toString('base64'), clip);
    await writeFile(join(out,file),Buffer.from(encoded,'base64'));
  };
  const skipTour = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skipTour.count()) await skipTour.click();
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  const cards = page.locator('.volume-fx-card');
  const animation = page.locator('.volume-fx-card__animation[data-ready="true"]');
  await page.mouse.move(1100, 100);
  await page.waitForTimeout(400);
  assert.equal(requests.length, 0, 'No atlas request before interaction');
  await cards.first().hover();
  await page.waitForTimeout(80);
  assert.equal(requests.length, 0, 'Hover delay respected');
  await animation.waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await animation.count(), 1);
  await cards.nth(1).focus();
  await cards.nth(1).locator('.volume-fx-card__animation[data-ready="true"]').waitFor({ state: 'visible' });
  assert.equal(await animation.count(), 1, 'Only one active atlas');
  console.log('[library-qa] checkpoint');
  checks.push('lazy loading, hover delay, focus and single playback');
  await page.mouse.move(1100,100);
  await cards.first().focus(); await animation.waitFor({ state: 'visible' });
  await page.locator('.volume-fx-library__grid').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await page.waitForTimeout(350);
  assert.equal(await animation.count(), 0, 'Offscreen preview stops');
  await page.locator('.volume-fx-library__grid').evaluate((node) => { node.scrollTop = 0; });
  checks.push('offscreen playback stops');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  assert.equal(await animation.count(), 0);
  const before = requests.length;
  await cards.nth(2).focus();
  await page.waitForTimeout(350);
  assert.equal(requests.length, before);
  console.log('[library-qa] checkpoint');
  checks.push('reduced motion cancels and prevents loading');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(150);
  await page.locator('input[type="search"]').focus();
  await cards.first().focus();
  await animation.waitFor({ state: 'visible', timeout: 15000 });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await animation.count(), 0);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  console.log('[library-qa] checkpoint');
  checks.push('hidden document stops playback');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const touchBefore = requests.length;
  await cards.nth(1).focus();
  await page.waitForTimeout(350);
  assert.equal(requests.length, touchBefore, 'Touch stays static');
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp.detach();
  console.log('[library-qa] checkpoint');
  checks.push('touch remains static');
  // Electron's custom protocol bypasses Playwright routing. Inject a failed
  // fetch response for one asset while preserving all other real requests.
  await page.evaluate(() => {
    window.__originalPreviewFetch = window.fetch;
    window.fetch = (input, init) => String(input).includes('braise-atlas.webp')
      ? Promise.resolve(new Response('',{status:404})) : window.__originalPreviewFetch(input,init);
  });
  await cards.filter({ hasText: 'Braise' }).focus();
  await page.waitForTimeout(700);
  assert.equal(await animation.count(), 0);
  assert.equal(await cards.filter({ hasText: 'Braise' }).locator('img').isVisible(), true);
  await page.evaluate(() => { window.fetch = window.__originalPreviewFetch; delete window.__originalPreviewFetch; });
  console.log('[library-qa] checkpoint');
  checks.push('failed atlas retains poster');
  await cards.first().click();
  await page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true }).waitFor();
  assert.equal(await cards.count(), 0);
  assert.equal(await page.locator('.volume-layers').isVisible(), true);
  assert.equal(await page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true }).evaluate((e) => e === document.activeElement), true);
  console.log('[library-qa] checkpoint');
  checks.push('Creation collapse preserves objects and restores focus');
  if(process.argv.includes('--previews-only')) {
    await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__.getState();return !s.sceneBusy&&s.status.phase==='ready';});
    const state=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());
    assert.ok(state.emitterScene.emitters.some(emitter=>emitter.id==='effect-bougie-v1'),'The adopted Candle card creates its original wick scene.');
    await nativeCapture('candle-card-applied.png');
    const build=await finishCampaignBuildVerification(root,page,verified);assert.deepEqual(errors,[]);
    await writeFile(join(out,'previews-report.json'),JSON.stringify({build,checks,selectedEmitter:state.emitterScene.selectedEmitterId,
      visibility:'Explicit document.hidden listener test, not native OS occlusion.',requests},null,2));
    console.log(JSON.stringify({checks,out,scope:'Preview lifecycle and adopted Candle card only; no helper matrix.'}));
  }else{
  await page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true }).click();
  // Observe actual rAF intervals on the same live scene, before/with playback.
  const sample = () => page.evaluate(() => new Promise((resolve) => {
    const values = []; let previous = 0; const start = performance.now();
    function tick(now) { if (previous) values.push(now - previous); previous = now;
      if (now - start < 5000) requestAnimationFrame(tick);
      else { values.sort((a,b) => a-b); resolve({ count: values.length, p50: values[Math.floor(values.length*.5)], p95: values[Math.floor(values.length*.95)] }); }
    } requestAnimationFrame(tick);
  }));
  await page.mouse.move(1100, 100); await page.locator('input[type="search"]').focus();
  const still = await sample();
  await cards.first().focus(); await animation.waitFor({ state: 'visible' });
  const animated = await sample();
  await page.locator('input[type="search"]').focus();
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ qualityPolicy: 'auto', renderScale: 0.42, raySteps: 40 }));
  await page.waitForTimeout(3000);
  const adaptive = await page.evaluate(async () => {
    const samples = [];
    for (let i=0; i<40; i++) {
      const h = window.__FLAME_LAB_TEST_API__.getRuntimeHealth();
      samples.push({ raySteps: h.raySteps, renderScale: h.renderScale, gpuRenderMs: h.gpuRenderMs, frameP95: h.frameIntervalP95Ms });
      await new Promise((resolve) => setTimeout(resolve,250));
    }
    return samples;
  });
  const layouts = [];
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused:true }));
  await page.waitForTimeout(650);
  const qualityClip = await page.locator('canvas.flame-canvas').boundingBox();
  const adaptiveFrozen = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
  await nativeCapture('quality-adaptive.png',qualityClip);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ qualityPolicy:'fixed', raySteps:128, renderScale:1 }));
  await page.waitForTimeout(650);
  await nativeCapture('quality-fixed.png',qualityClip);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused:false, raySteps:40, renderScale:.42 }));
  for (const width of [360,768,1280]) {
    await app.evaluate(({ BrowserWindow }, width) => { const win = BrowserWindow.getAllWindows()[0]; win.setMinimumSize(0,0); win.setContentSize(width,900); }, width);
    await page.waitForTimeout(350);
    const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      card: (() => { const r = document.querySelector('.volume-fx-card__preview').getBoundingClientRect(); return [r.width,r.height]; })() }));
    assert.equal(layout.width, width);
    assert.ok(layout.scrollWidth <= width, `Horizontal overflow at ${width}`);
    assert.ok(Math.abs(layout.card[0]-layout.card[1]) < 1, 'Square poster');
    layouts.push(layout);
    await nativeCapture(`library-${width}.png`);
  }
  console.log('[library-qa] checkpoint');
  checks.push('layouts 360, 768, 1280');
  // Helpers compared independently at the same simulated state and fixed quality.
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true,
    qualityPolicy: 'fixed', temporalDenoise: false, raySteps: 64, renderScale: 1 }));
  await page.waitForTimeout(600);
  const poses = {
    normal: { position: [5,4,10], target: [0,2.5,0], fov: 35, freeFly: false },
    grazing: { position: [7,1.1,12], target: [0,1.5,0], fov: 35, freeFly: false },
    close: { position: [3,3,6], target: [0,2,0], fov: 35, freeFly: false },
  };
  for (const [angle, pose] of Object.entries(poses)) {
    await page.evaluate((pose) => window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(pose), pose);
    for (const helper of ['none','grid','bounds','contours']) {
      await page.evaluate((helper) => window.__FLAME_LAB_TEST_API__.setVolumeControls({
        showFloorGrid: helper === 'grid', showDomainBounds: helper === 'bounds', showEmitterWireframe: helper === 'contours', showWorldAxes: false,
      }), helper);
      await page.waitForTimeout(550);
      const clip = await page.locator('canvas.flame-canvas').boundingBox();
      await nativeCapture(`${angle}-${helper}.png`,clip);
    }
  }
  const build = await finishCampaignBuildVerification(root, page, verified);
  assert.deepEqual(errors, []);
  await writeFile(join(out,'report.json'), JSON.stringify({ build, checks, layouts, interaction: { still, animated }, adaptive, adaptiveFrozen,
    helperComparisons: 'Three angles × four independent helper states; same paused simulation, fixed render quality. Visual review required.' }, null, 2));
  console.log(JSON.stringify({ checks, layouts, interaction: { still, animated }, out }, null, 2));
  }
} finally { await app?.close(); await rm(userData, { recursive: true, force: true }); }
