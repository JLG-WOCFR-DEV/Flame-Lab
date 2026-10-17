#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const variant = process.argv.includes('--before') ? 'before' : 'after';
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/1.5', variant);
await mkdir(out, { recursive: true });
const report = { method: 'simple-expert-native-v1', variant, sharedMachine: true, errors: [] };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', error => report.errors.push(error.message));
  const ready = () => page.waitForFunction(() => {
    const s = window.__FLAME_LAB_TEST_API__?.getState();
    return s?.status.phase === 'ready' && !s.sceneBusy && !document.querySelector('.volume-loading-preview');
  });
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe', { waitUntil: 'domcontentloaded' }); await ready();
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3);
  report.performance = await page.evaluate(() => new Promise(resolve => {
    const intervals = []; let previous; const start = performance.now();
    const tick = now => {
      if (previous !== undefined) intervals.push(now - previous); previous = now;
      if (now - start < 10_000) return requestAnimationFrame(tick);
      const sorted = [...intervals].sort((a,b) => a-b);
      const p = q => sorted[Math.floor(q * (sorted.length - 1))];
      resolve({ durationMs: now - start, samples: intervals.length, medianFps: 1000 / p(.5),
        intervalP95Ms: p(.95), intervalMeanMs: intervals.reduce((a,b) => a+b,0) / intervals.length });
    }; requestAnimationFrame(tick);
  }));
  await page.screenshot({ path: join(out, 'panel.png') });
  if (variant === 'after') {
    const panel = page.locator('.control-panel');
    const mode = page.locator('.workbench-app-bar__mode');
    const command = async label => {
      await page.keyboard.press('Meta+k');
      await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill(label);
      await page.getByRole('option').filter({ hasText: label }).click();
    };
    const save = async () => {
      await command('Sauvegarder dans Flame Lab');
      await page.waitForFunction(() => !window.__FLAME_LAB_TEST_API__.getState().sceneBusy);
      return page.evaluate(async () => {
        const { sceneAssetStore } = await import('/src/scene/SceneAssetStore.ts');
        const { DEFAULT_VOLUME_CONTROLS } = await import('/src/components/volumeControlConfig.ts');
        return sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS);
      });
    };
    assert.match(await mode.textContent(), /Simple/);
    assert.equal(await panel.locator('input,select').count(), 7);
    assert.doesNotMatch(await panel.textContent(), /samples|raymarch|pression/i);
    const initial = await save();
    // Change modes through the keyboard without changing the authored scene.
    await mode.focus(); await page.keyboard.press('l');
    await page.waitForFunction(() => document.querySelector('.workbench-app-bar__mode')?.textContent.includes('Expert'));
    assert(await panel.locator('input,select,button').count() > 7);
    await page.screenshot({ path: join(out, 'expert.png') });
    const expert = await save();
    assert.deepEqual(expert.controls, initial.controls);
    assert.deepEqual(expert.emitters, initial.emitters);
    for (const label of ['Mode Simple', 'Mode Expert']) {
      await command(label);
      await mode.focus(); await page.keyboard.press('p');
      await page.getByRole('region', { name: 'Drawer profiler' }).waitFor({ state: 'visible' });
      await page.keyboard.press('p');
      await page.getByRole('region', { name: 'Drawer profiler' }).waitFor({ state: 'hidden' });
    }
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('flame-lab-workbench-preferences-v1')).expertMode === true);
    await page.reload(); await ready();
    assert.match(await mode.textContent(), /Expert/, 'expert preference survives reload');
    await command('Mode Simple');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('flame-lab-workbench-preferences-v1')).expertMode === false);
    await page.reload(); await ready();
    assert.match(await mode.textContent(), /Simple/);
    assert.equal(await panel.locator('input,select').count(), 7);
    const setRange = async (name, value) => {
      const slider = panel.getByRole('slider', { name, exact: true });
      await slider.focus(); await slider.press('Home');
      // Real keyboard gestures use native range steps and normal React actions.
      for (let i = 0; i < value; i++) await slider.press('ArrowRight');
    };
    await setRange('Intensité', 10); // 5
    await setRange('Taille · débit', 80); // .8
    await setRange('Fumée', 100); // 5
    await setRange('Force du vent', 230); // 3, from -20
    await setRange('Direction du vent', 18); // 90°
    await panel.getByRole('combobox', { name: 'Couleur' }).selectOption('wood');
    const edited = await save();
    const source = edited.emitters.find(item => item.id === edited.selectedEmitterId) ?? edited.emitters[0];
    assert.equal(edited.controls.fireIntensity, 5);
    assert.equal(source.settings.surfaceEmissionRate, .8);
    assert.equal(source.settings.smokeDensity, 5);
    const wind = edited.controls.flowForces.find(item => item.id === 'simple-wind-v1');
    assert(Math.abs(wind.strength - 3) < 1e-8);
    assert(Math.abs(wind.axis[2] - 1) < 1e-8);
    assert.equal(edited.controls.emissionGamma, 2.4);
    assert.equal(edited.controls.flameBlueStrength, 0);
    assert.equal(edited.controls.sootStrength, .5);
    await page.screenshot({ path: join(out, 'edited.png') });
    await page.reload(); await ready(); await command('Restaurer la sauvegarde locale'); await ready();
    const restored = await save();
    assert.deepEqual(restored.controls, edited.controls);
    assert.deepEqual(restored.emitters, edited.emitters);
    await panel.getByRole('combobox', { name: 'Profil de qualité' }).selectOption('low'); await ready();
    assert.equal(await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState().quality), 'low');
    assert.equal(await panel.locator('input,select').count(), 7);
    report.checks = ['seven controls', 'no technical labels', 'mode leaves scene unchanged',
      'P and palette in both modes', 'preferences reload', 'seven native controls', 'save/restore', 'quality selector'];
  }
  assert.deepEqual(report.errors, []); report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
} finally {
  await browser?.close();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
