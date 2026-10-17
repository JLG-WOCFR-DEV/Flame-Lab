/** Cold UI recipe order, real portable files and history; no volume readback. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { SCENE_LIBRARY } from '../src/workbench/sceneLibrary.ts';
import { SOURCE_RECIPES, sourceRecipeEmitterId, sourceRecipeCamera } from '../src/workbench/sourceRecipes.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const sourceMode = process.argv.includes('--sources');
const entries = sourceMode ? SOURCE_RECIPES : SCENE_LIBRARY;
const out = resolve(process.env.FLAME_QA_OUTPUT ?? `artifacts/plan-codex-2026-10-16/3.1/${sourceMode ? 'source-order' : 'scene-order'}`);
await mkdir(out, { recursive: true });
const report = { method: sourceMode ? 'cold-source-recipe-order-native-v1' : 'cold-guided-scene-order-native-v1', source: await fingerprintRuntimeSource(process.cwd()), cases: [], errors: [] };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120000);
  page.on('response', r => { if (r.url().includes('/volume/VolumeFireEngine.ts')) report.engineModuleUrl = r.url(); });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  const ready = () => page.waitForFunction(() => {
    const s = window.__FLAME_LAB_TEST_API__?.getState();
    return s?.status.phase === 'ready' && !s.sceneBusy && !document.querySelector('.volume-loading-preview');
  });
  const command = async label => {
    await page.keyboard.press('Meta+k');
    await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill(label);
    await page.getByRole('option').filter({ hasText: label }).click();
  };
  const library = async tab => {
    const outer = page.getByRole('button', { name: /^Afficher la bibliothèque,/ });
    if (await outer.count()) await outer.click();
    const inner = page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true });
    if (await inner.count()) await inner.click();
    await page.getByRole('radio', { name: tab, exact: true }).check();
  };
  const guided = async entry => {
    await library(sourceMode ? 'Sources' : 'Scènes');
    await page.getByRole('button', { name: new RegExp(`^${entry.label}`) }).click();
    await ready();
    await page.waitForFunction(id => window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters[0]?.id === id,
      sourceMode ? sourceRecipeEmitterId(entry.id) : `scene-${entry.id}-v${entry.assetVersion ?? 1}`);
    const cameras=await page.evaluate(async()=>{const e=window.__orderEngine;return {live:e.getCameraPose(),bookmark:(await import('/src/workbench/cameraBookmarks.ts')).loadCameraBookmarks().volume.a,render:{toneMapping:e.renderer.toneMapping,outputTransform:e.renderPipeline.outputColorTransform,bloom:Boolean(e.bloomPass),bloomScale:e.bloomPass?.getResolutionScale()??null,gamma:e.uEmissionGamma.value,gain:e.uVolumeEmissionGain.value,glow:e.uFireGlowSpread.value,intensity:e.uFireIntensity.value}};});
    const expected=sourceMode?sourceRecipeCamera(entry.id):entry.camera;
    for(const actual of [cameras.live,cameras.bookmark]){for(const axis of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(actual[axis][i]-expected[axis][i])<1e-5,entry.id+': live/recipe A camera '+axis);assert.equal(actual.fov,expected.fov);}
    (report.recipeCameras??=[]).push({id:entry.id,...cameras});
    return page.evaluate(async () => (await window.__orderEngine.exportSceneSessionSnapshot({ includeFields: false })).document);
  };
  const effect = async label => {
    await library('Effets');
    await page.locator('.volume-fx-card').filter({ has: page.getByText(label, { exact: true }) }).click();
    await ready();
  };
  const compare = (a, b) => {
    assert.equal(b.simulationTime, 0);
    assert.deepEqual(b.controls, a.controls);
    const source = e => ({ source: e.source, settings: e.settings, transform: e.transform,
      selectedPrimitiveIds: e.selectedPrimitiveIds, material: e.material, lifecycle: e.lifecycle, envelope: e.envelope });
    assert.deepEqual(b.emitters.map(source), a.emitters.map(source));
  };
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe'); await ready();
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await command('Mode Expert');
  await page.evaluate(async url => {
    const { VolumeFireEngine } = await import(url), original = VolumeFireEngine.prototype.applyControls;
    VolumeFireEngine.prototype.applyControls = function (...args) { window.__orderEngine = this; return original.apply(this, args); };
  }, report.engineModuleUrl);
  for (const entry of entries) {
    const baseline = await guided(entry);
    report.activeCase = { id: entry.id, baseline };
    if (sourceMode && report.cases.length === 0 && process.env.FLAME_QA_RECORD_BASELINE === '1') {
      const a = await page.evaluate(async () => { const a = await window.__orderEngine.exportSceneConfiguration();
        return { json: await a.json.text(), bundle: [...new Uint8Array(await a.bundle.arrayBuffer())] }; });
      const dir = join(out, 'legacy-source'); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'flame-lab.config.json'), a.json); await writeFile(join(dir, 'scene.flame-scene'), Buffer.from(a.bundle));
      report.baselineExport = { id: entry.id, jsonSha256: sha256(a.json), bundleSha256: sha256(Buffer.from(a.bundle)) };
    }
    if (sourceMode && !report.sourcePerformance && process.env.FLAME_QA_SOURCE_PERFORMANCE === '1') {
      await page.getByRole('button', { name: 'Présentation', exact: true }).click();
      await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: false, qualityPolicy: 'fixed' }));
      await page.waitForFunction(() => window.__orderEngine.simulationTime >= 3);
      report.sourcePerformance = await page.evaluate(() => new Promise(resolve => {
        const values = []; let previous; const start = performance.now();
        const tick = now => { if (previous !== undefined) values.push(now - previous); previous = now;
          if (now - start < 10000) return requestAnimationFrame(tick);
          const sorted = [...values].sort((a, b) => a - b);
          resolve({ durationMs: now - start, samples: values.length, medianFps: 1000 / sorted[Math.floor(sorted.length * .5)],
            p95: sorted[Math.floor(sorted.length * .95)], mean: values.reduce((a, b) => a + b, 0) / values.length });
        }; requestAnimationFrame(tick);
      }));
      report.performanceContext = await page.evaluate(() => ({ canvas: [window.__orderEngine.canvas.width, window.__orderEngine.canvas.height],
        steps: window.__orderEngine.volumeMaterial.steps, scale: window.__orderEngine.volumePass.getResolutionScale(), id: 'animated-jet' }));
      await page.screenshot({ path: join(out, 'source-performance.png') });
      await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true })); await page.keyboard.press('Escape');
    }
    await effect('Panache');
    const afterPlume = await guided(entry);
    report.activeCase.afterPlume = afterPlume; compare(baseline, afterPlume);
    await command('Annuler'); await ready();
    await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters[0]?.id === 'effect-panache-v1');
    await command('Rétablir'); await ready();
    compare(baseline, await page.evaluate(async () => (await window.__orderEngine.exportSceneSessionSnapshot({ includeFields: false })).document));
    await effect('Bougie');
    const afterCandle = await guided(entry);
    report.activeCase.afterCandle = afterCandle; compare(baseline, afterCandle);
    const artifact = await page.evaluate(async () => {
      const a = await window.__orderEngine.exportSceneConfiguration();
      return { json: await a.json.text(), bundle: [...new Uint8Array(await a.bundle.arrayBuffer())] };
    });
    const folder = join(out, entry.id); await mkdir(folder, { recursive: true });
    const bundle = Buffer.from(artifact.bundle), config = JSON.parse(artifact.json);
    assert.equal(config.schemaVersion, 1); assert.equal(config.bundle.schemaVersion, 2);
    assert.equal(config.bundle.sha256, sha256(bundle));
    await writeFile(join(folder, 'flame-lab.config.json'), artifact.json);
    await writeFile(join(folder, 'scene.flame-scene'), bundle);
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const section = page.locator('.control-section').filter({ has: page.locator('h3', { hasText: 'Scène & persistance' }) });
    if (await section.getAttribute('data-open') === 'false') await section.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab', { exact: true }).setInputFiles(join(folder, 'scene.flame-scene'));
    await page.getByRole('button', { name: 'Charger en pause', exact: true }).click(); await ready();
    compare(baseline, await page.evaluate(async () => (await window.__orderEngine.exportSceneSessionSnapshot({ includeFields: false })).document));
    report.cases.push({ id: entry.id, quality: 'safe', baselineControls: baseline.controls,
      afterPlume: true, afterCandle: true, history: true, nativeImport: true, bundleSha256: sha256(bundle), jsonSha256: sha256(artifact.json) });
    delete report.activeCase;
    console.log('[scene-order]', entry.id, 'cold order / history / portable import PASS');
  }
  for (const tier of ['low', 'balanced']) {
    await page.evaluate(q => window.__FLAME_LAB_TEST_API__.setQuality(q), tier); await ready();
    const entry = entries.find(e => e.id === (sourceMode ? 'animated-jet' : 'bois'));
    const baseline = await guided(entry);
    await effect('Bougie');
    const next = await guided(entry); compare(baseline, next);
    const p = VOLUME_QUALITY_PROFILES[tier];
    assert.equal(next.controls.raySteps, p.defaultRaySteps);
    assert.equal(next.controls.renderScale, p.defaultRenderScale);
    assert.equal(next.controls.temporalDenoise, p.defaultTemporalDenoise);
    assert.equal(next.controls.bloom, tier !== 'low');
    await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ qualityPolicy: 'fixed' }));
    await page.waitForFunction(({ steps, scale }) => window.__orderEngine.volumeMaterial.steps === steps
      && window.__orderEngine.volumePass.getResolutionScale() === scale,
    { steps: p.defaultRaySteps, scale: p.defaultRenderScale }, { timeout: 8000 });
    const renderBudget = await page.evaluate(() => ({ steps: window.__orderEngine.volumeMaterial.steps, scale: window.__orderEngine.volumePass.getResolutionScale() }));
    assert.equal(renderBudget.steps, p.defaultRaySteps); assert.equal(renderBudget.scale, p.defaultRenderScale);
    report.cases.push({ id: entry.id, quality: tier, afterCandle: true, controls: next.controls, renderBudget, budgetPolicy: 'fixed' });
  }
  if (process.env.FLAME_QA_LEGACY_SOURCE) {
    const path = resolve(process.env.FLAME_QA_LEGACY_SOURCE), bytes = await readFile(path);
    const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)));
    assert.equal(header.scene.emitters[0].id, sourceRecipeEmitterId('animated-jet'));
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const section = page.locator('.control-section').filter({ has: page.locator('h3', { hasText: 'Scène & persistance' }) });
    if (await section.getAttribute('data-open') === 'false') await section.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab', { exact: true }).setInputFiles(path);
    await page.getByRole('button', { name: 'Charger en pause', exact: true }).click(); await ready();
    const received = await page.evaluate(async () => (await window.__orderEngine.exportSceneSessionSnapshot({ includeFields: false })).document);
    assert.deepEqual(received.controls, { ...header.scene.controls, paused: true });
    assert.deepEqual(received.emitters, header.scene.emitters);
    report.legacySource = { bundleSha256: sha256(bytes), controlsUnchanged: true, emittersUnchanged: true };
  }
  if (process.env.FLAME_QA_LEGACY_ROOM) {
    const path = resolve(process.env.FLAME_QA_LEGACY_ROOM), bytes = await readFile(path);
    const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)));
    assert.equal(header.scene.controls.domainHeight, 8);
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const section = page.locator('.control-section').filter({ has: page.locator('h3', { hasText: 'Scène & persistance' }) });
    if (await section.getAttribute('data-open') === 'false') await section.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab', { exact: true }).setInputFiles(path);
    await page.getByRole('button', { name: 'Charger en pause', exact: true }).click(); await ready();
    const received = await page.evaluate(async () => ({
      document: (await window.__orderEngine.exportSceneSessionSnapshot({ includeFields: false })).document,
      worldSize: window.__orderEngine.getEmitterSceneInfo().emitters[0].worldBoundsSize,
    }));
    assert.deepEqual(received.document.controls, { ...header.scene.controls, paused: true });
    assert.deepEqual(received.document.emitters, header.scene.emitters);
    const expected = [6.159999847412109, 3.2799999700486655, 4.559999942779541];
    received.worldSize.forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-8));
    report.legacyRoom = { bundleSha256: sha256(bytes), controlsUnchanged: true, emittersUnchanged: true, worldSize: received.worldSize };
  }
  report.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  assert.equal(report.sourceAfter.value, report.source.value); assert.deepEqual(report.errors, []);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
} finally {
  await browser?.close(); await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, cases: report.cases.length, failure: report.failure, out }));
