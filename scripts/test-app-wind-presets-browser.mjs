import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Start the worktree server with Portly. This script never starts a server.
const base = process.env.APP_URL ?? 'http://127.0.0.1:5494/';
const browser = await chromium.launch({
  channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
});
const windValues = (strength, intensity, frequency = 12, spread = 0, variation = 0, durationVariation = 0, gapVariation = 0) =>
  ({ strength, intensity, frequency, spread, variation, durationVariation, gapVariation });
const profiles = [
  ['Calme', windValues(0, 0), windValues(0, 0)],
  ['Brise', windValues(0.5, 0), windValues(0.05, 0)],
  ['Rafales', windValues(0.8, 2.4, 18, 20, 35, 25, 35), windValues(0.1, 0.3, 18, 20, 35, 25, 35)],
  ['Tempête', windValues(3.25, 4.9, 38, 40, 45, 55, 60), windValues(0.35, 0.5, 38, 40, 45, 55, 60)],
];
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
const angles = ([x, y, z]) => [Math.atan2(z, x), Math.atan2(y, Math.hypot(x, z))].map(radian => radian * 180 / Math.PI);

try {
  console.log(`Chrome ${browser.version()} headless`);
  for (const [engine, width, recipe] of [['tsl', 1280, 'brasier'], ['tsl', 390, 'bougie'], ['approx', 1280, 'bougie'], ['approx', 390, 'brasier']]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(() => {
      window.windWrites = [];
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('flame-studio:scene:v1:')) window.windWrites.push(JSON.parse(value).document);
        return setItem.call(this, key, value);
      };
    });
    const url = new URL(base);
    url.search = new URLSearchParams({ preset: recipe, tier: 'S', engine });
    const ready = page.locator('.studio[data-phase="ready"]');
    const menu = page.getByRole('button', { name: 'Réglages du vent' });
    const group = page.getByRole('group', { name: 'Préréglages de vent' });
    const button = name => group.getByRole('button', { name, exact: true });
    const pressed = () => group.getByRole('button', { pressed: true }).allTextContents();
    const input = name => page.locator(`#wind-${name}`);
    const read = () => page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      const wind = [...core.flow.wind];
      const effectiveWind = [...core.effectiveWind];
      const live = document.querySelector('.wind-live');
      const canvas = document.querySelector('#flame-viewport');
      return { engine: core.engineId ?? (core.setDebugField ? 'tsl' : null), wind, effectiveWind, pose: core.getCameraPose(), view: core.camera.view,
        canvas: [canvas.width, canvas.height], writes: window.windWrites, live: live ? !live.hidden : false };
    });
    async function checkValues(expected) {
      for (const [key, value] of Object.entries(expected)) assert.equal(Number(await input(key).inputValue()), value, key);
    }
    async function checkRow() {
      const bounds = await group.evaluate(element => {
        const box = element.getBoundingClientRect();
        const buttons = [...element.querySelectorAll('button')].map(entry => entry.getBoundingClientRect());
        return { width: document.documentElement.scrollWidth, left: box.left, right: box.right,
          fits: buttons.every(entry => entry.left >= box.left && entry.right <= box.right && entry.top === buttons[0].top && entry.height >= 44) };
      });
      assert.deepEqual(bounds.width, width);
      assert.ok(bounds.left >= 0 && bounds.right <= width && bounds.fits, JSON.stringify(bounds));
    }
    await page.goto(url.href);
    await ready.waitFor({ timeout: 90000 });
    assert.equal((await read()).engine, engine);
    await page.getByRole('button', { name: 'Mettre en pause' }).click();
    await menu.click();
    await checkRow();
    await input('strength').fill('0.25');
    await input('bearing').fill('37');
    await input('elevation').fill('19');
    await page.getByLabel('Direction et force du vent').check();
    const initial = await read();
    let writeCount = initial.writes.length;
    let saved;
    for (const [name, brasier, bougie] of [profiles[2], profiles[0], profiles[1], profiles[3]]) {
      const values = recipe === 'brasier' ? brasier : bougie;
      await button(name).click();
      assert.deepEqual(await pressed(), [name]);
      await checkValues({ ...values, bearing: 37, elevation: 19 });
      const state = await read();
      assert.equal(state.writes.length, ++writeCount, `${name}: une écriture`);
      saved = state.writes.at(-1);
      assert.equal(saved.version, 1);
      assert.deepEqual(state.wind, saved.flow.wind);
      assert.deepEqual(state.pose, initial.pose);
      assert.deepEqual(state.view, initial.view);
      assert.deepEqual(state.canvas, initial.canvas);
      closeTo(Math.hypot(...state.wind), values.strength);
      if (values.strength) angles(state.wind).forEach((actual, index) => closeTo(actual, [37, 19][index]));
      if (values.intensity) {
        const { peak, ...timing } = saved.gust;
        const { strength, intensity, ...expectedTiming } = values;
        assert.deepEqual(timing, expectedTiming);
        closeTo(Math.hypot(...peak), intensity);
        angles(peak).forEach((actual, index) => closeTo(actual, [37, 19][index]));
        assert.equal(state.live, true);
      } else {
        assert.equal(saved.gust, undefined);
        assert.equal(state.live, false);
        assert.deepEqual(state.effectiveWind, state.wind);
      }
    }
    await button('Tempête').click();
    assert.equal((await read()).writes.length, writeCount, 'préréglage déjà actif');
    await page.reload();
    await ready.waitFor({ timeout: 90000 });
    await menu.click();
    assert.deepEqual(await pressed(), ['Tempête']);
    await checkValues({ ...profiles[3][recipe === 'brasier' ? 1 : 2], bearing: 37, elevation: 19 });
    assert.deepEqual((await read()).wind, saved.flow.wind);
    assert.equal((await read()).writes.length, 0);
    await page.waitForFunction(() => {
      const { flow, effectiveWind } = window.__FLAME_CORE__;
      return Math.hypot(...effectiveWind.map((component, axis) => component - flow.wind[axis])) > 0.05;
    });
    await input('bearing').press('ArrowRight');
    assert.deepEqual(await pressed(), ['Tempête'], 'direction retouchée au clavier');
    await input('elevation').press('ArrowUp');
    assert.deepEqual(await pressed(), ['Tempête'], 'inclinaison retouchée au clavier');
    await button('Calme').focus();
    await page.keyboard.press('Tab');
    assert.ok(await button('Brise').evaluate(element => element === document.activeElement && element.matches(':focus-visible')));
    await page.keyboard.press('Space');
    assert.deepEqual(await pressed(), ['Brise']);
    assert.equal(Number(await input('bearing').inputValue()), 38);
    assert.equal(Number(await input('elevation').inputValue()), 20);
    await input('strength').press('ArrowRight');
    assert.deepEqual(await pressed(), [], 'force retouchée au clavier');
    await input('strength').press('ArrowLeft');
    assert.deepEqual(await pressed(), ['Brise'], 'force ramenée à celle du profil');

    if (engine === 'approx' && recipe === 'brasier') {
      const bearing = 135;
      const elevation = 30;
      await input('bearing').fill(String(bearing));
      await input('elevation').fill(String(elevation));
      async function checkStillReload(stop) {
        const writesBefore = (await read()).writes.length;
        await stop();
        const still = await read();
        assert.deepEqual(still.effectiveWind, [0, 0, 0]);
        assert.deepEqual(still.wind, [0, 0, 0]);
        assert.equal(still.writes.length, writesBefore + 1);
        await page.reload();
        await ready.waitFor({ timeout: 90000 });
        await page.getByRole('button', { name: 'Mettre en pause' }).click();
        await menu.click();
        await checkValues({ bearing, elevation, strength: 0 });
        assert.deepEqual((await read()).effectiveWind, [0, 0, 0]);
        await button('Brise').click();
        await checkValues({ bearing, elevation, strength: 0.5 });
        angles((await read()).wind).forEach((actual, index) => closeTo(actual, [bearing, elevation][index]));
        const savedOrientation = still.writes.at(-1).windOrientation;
        closeTo(savedOrientation.bearing, bearing);
        closeTo(savedOrientation.elevation, elevation);
        assert.equal((await read()).writes.at(-1).windOrientation, undefined);
      }

      await button('Tempête').click();
      await checkStillReload(() => button('Calme').click());
      await checkStillReload(() => input('strength').fill('0'));

      await button('Tempête').click();
      const storm = (await read()).writes.at(-1);
      await page.getByRole('tab', { name: 'Rendu' }).click();
      await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption('M');
      await ready.waitFor({ timeout: 90000 });
      await menu.click();
      assert.deepEqual(await pressed(), ['Tempête'], 'profil conservé après changement de grille');
      await checkValues({ ...profiles[3][1], bearing, elevation });
      const regridded = (await read()).writes.at(-1);
      assert.equal(regridded.tier, 'M');
      assert.deepEqual(regridded.flow.wind, storm.flow.wind);
      assert.deepEqual(regridded.gust, storm.gust);

      async function changeRecipe(label) {
        await menu.click();
        await page.locator('.recipes-trigger').click();
        await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: label, exact: true }).click();
        await ready.waitFor({ timeout: 90000 });
        assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), label);
        await menu.click();
      }
      await changeRecipe('Bougie');
      await checkValues({ bearing: 0, elevation: 0 });
      await button('Tempête').click();
      await checkValues({ ...profiles[3][2], bearing: 0, elevation: 0 });
      assert.deepEqual(await pressed(), ['Tempête']);
      await changeRecipe('Brasier');
      await checkValues({ ...profiles[3][1], bearing, elevation });
      assert.deepEqual(await pressed(), ['Tempête']);

      const custom = { ...storm, flow: { ...storm.flow, wind: [3.25, 0, 0] }, gust: { ...storm.gust, peak: [0, 0, 4.9] } };
      const shared = new URL(url.href);
      shared.hash = '#flame-core-v1=' + Buffer.from(JSON.stringify(custom)).toString('base64url');
      await page.goto(shared.href);
      await ready.waitFor({ timeout: 90000 });
      await menu.click();
      assert.deepEqual(await pressed(), [], 'pics importés hors de l’axe du vent de fond');
      await button('Tempête').click();
      assert.deepEqual(await pressed(), ['Tempête']);
      const { writes } = await read();
      assert.equal(writes.length, 1, 'application de Tempête sur la scène importée');
      const [repaired] = writes;
      assert.deepEqual(repaired.flow.wind, custom.flow.wind);
      assert.deepEqual(repaired.gust.peak, [4.9, 0, 0]);
      console.log('Brasier · Calme et curseur après rechargement, grille, recettes et réalignement d’une scène importée');
    }
    assert.deepEqual(errors, [], 'erreurs de page et console');
    console.log(`${engine} ${width}px ${recipe} · 4/4 préréglages, 1 écriture/clic, cadrage, clavier, rechargement, 0 erreur`);
    await page.close();
  }
} finally {
  await browser.close();
}
