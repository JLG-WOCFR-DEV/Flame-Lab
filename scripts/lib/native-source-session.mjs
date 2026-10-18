import assert from 'node:assert/strict';
import { VOLUME_QUALITY_PROFILES } from '../../src/volume/quality.ts';

/** Existing public UI and test API only. All times come from native saves. */
export async function prepareNativeSourceSession(page, quality, recipe) {
  const profile = VOLUME_QUALITY_PROFILES[quality];
  assert(profile && ['torche', 'animated-jet'].includes(recipe));
  page.setDefaultTimeout(45000);
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__);
  const ready = () => page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await ready();
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await page.evaluate(q => window.__FLAME_LAB_TEST_API__.setQuality(q), quality);
  await ready();
  const open = page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true });
  if (await open.count()) await open.click();
  if (recipe === 'animated-jet') {
    await page.getByRole('radio', { name: 'Sources', exact: true }).check();
    await page.getByRole('region', { name: 'Recettes de sources', exact: true }).getByRole('button').filter({ hasText: 'Jet animé' }).click();
    await ready();
    await page.getByRole('button', { name: 'Lancer la recette', exact: true }).click();
  } else {
    await page.locator('.volume-fx-card').filter({ hasText: 'Torche' }).first().click();
    await ready();
    const close = page.getByRole('button', { name: 'Replier la bibliothèque', exact: true });
    if (await close.count()) await close.click();
  }
  const controls = { paused: true, emissionEnabled: true, qualityPolicy: 'fixed', adaptiveSimulationQuality: false,
    simulationQuality: 1, simulationSpeed: 1, temporalDenoise: false, debugView: 'beauty',
    emissionReconstruction: false, autoRotateEmitter: false, cameraFollowEmitter: false,
    pressureIterations: profile.defaultPressureIterations, raySteps: profile.defaultRaySteps,
    renderScale: profile.defaultRenderScale, denoise: profile.defaultDenoise, bloom: profile.defaultBloom,
    sharpen: profile.defaultSharpen, sharpenAmount: profile.defaultSharpenAmount };
  const patch = async value => {
    await page.evaluate(async p => {
      window.__FLAME_LAB_TEST_API__.setVolumeControls(p);
      for(let i=0;i<4;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
    }, value);
    if(Object.hasOwn(value,'emissionEnabled'))await page.getByRole('button',{
      name:value.emissionEnabled?'Couper injection':'Autoriser injection',exact:true,
    }).waitFor({state:'visible'});
    await ready();
  };
  const document = () => page.evaluate(() => JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9') || 'null'));
  const health = () => page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
  const save = async (expected = {}) => {
    const previous = (await document())?.savedAt;
    await page.keyboard.press('Meta+k');
    const dialog = page.getByRole('dialog', { name: 'Commandes' });
    const search = dialog.getByLabel('Rechercher une commande', { exact: true });
    await search.fill('Sauvegarder dans Flame Lab');
    await dialog.getByRole('option').filter({ hasText: 'Sauvegarder dans Flame Lab' }).waitFor();
    await search.press('Enter'); await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(({ previous, expected }) => {
      const d = JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9') || 'null');
      return d && d.savedAt !== previous && Object.entries(expected).every(([key, value]) => d.controls[key] === value);
    }, { previous, expected });
    await ready(); return document();
  };
  const reset = async () => {
    await patch({ paused: true });
    await page.getByRole('button', { name: 'Réinitialiser la simulation', exact: true }).click();
    await page.waitForFunction(({ quality, grid }) => {
      const api = window.__FLAME_LAB_TEST_API__, h = api.getRuntimeHealth();
      return h.quality === quality && h.simulatedSeconds === 0 && api.getState().emitterScene.timelineTime === 0
        && h.grid.length === grid.length && h.grid.every((v, i) => v === grid[i]);
    }, { quality, grid: [...profile.grid] }, { timeout: 8000, polling: 'raf' });
    return save({ paused: true });
  };
  const pauseAt = async target => {
    await page.evaluate(async target => {
      const api = window.__FLAME_LAB_TEST_API__, deadline = performance.now() + 120000;
      api.setVolumeControls({ paused: false });
      while (api.getState().emitterScene.timelineTime < target) {
        if (performance.now() > deadline) throw new Error('Simulated phase did not advance');
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      api.setVolumeControls({ paused: true });
      for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    }, target);
    const saved = await save({ paused: true });
    assert(saved.simulationTime >= target && saved.simulationTime < target + .6,
      `Phase ${target}: actual ${saved.simulationTime}, expected [${target}, ${target + .6})`);
    return saved;
  };
  await patch(controls);
  const source = await reset();
  assert.equal(source.quality, quality); assert.equal(source.simulationTime, 0);
  assert.equal((await health()).adapter.isFallback, false);
  return { page, profile, ready, controls, patch, document, health, save, reset, pauseAt, source };
}
