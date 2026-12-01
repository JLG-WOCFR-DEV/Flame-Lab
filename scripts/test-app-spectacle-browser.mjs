import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './refonte/flame-server-guard.mjs';
import { waitForCampaignLock } from './refonte/render-budget-analysis.mjs';

// Portly serves the worktree. This campaign owns the GPU only while it runs.
const url = new URL(process.env.APP_URL ?? 'http://127.0.0.1:5531/');
const output = resolve(process.env.APP_ARTIFACT_DIR ?? 'artifacts/refonte/C124');
await mkdir(output, { recursive: true });
const release = await waitForCampaignLock(() => acquireCampaignLock('C124 Spectacle'), { timeoutMs: 900_000, log: console.log });
const images = [];
const reports = [];
let browser;

const cues = [
  ['Feu établi', 2, '01-etabli'],
  ['Brise', 7, '02-brise'],
  ['Rafales', 10.85, '03-rafales'],
  ['Tempête', 17.1, '04-tempete'],
  ['Accalmie', 23, null],
  ['Arrosage et vapeur', 26.1, '05-arrosage'],
  ['Braises sous la cendre', 28.1, '06-braises'],
  ['Soufflet', 29.8, '07-soufflet'],
  ['Retour au feu établi', 35, '08-reprise'],
];

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const version = browser.version();
  console.log(`Chrome ${version} headless`);
  for (const [engine, width] of [['tsl', 1280], ['approx', 390]]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(() => {
      const test = window.spectacleTest = { writes: [], states: {}, started: null };
      Object.defineProperty(navigator.clipboard, 'writeText', { value: async (value) => { test.shared = value; } });
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('flame-studio:scene:v1:')) test.writes.push([key, value]);
        return setItem.call(this, key, value);
      };
      const inspect = test.inspect = () => {
        const core = window.__FLAME_CORE__;
        const time = core.solver?.simulationTime ?? core.simulationTime;
        const wet = core.wetFuel;
        const bed = 8 * 16 + 3;
        return {
          time, wind: [...core.flow.wind], gust: core.solver?.gust ?? core.gust ?? null, effectiveWind: [...core.effectiveWind],
          steam: wet?.steam.filter(puff => time - puff.born < 1.35).length ?? 0,
          wet: wet?.bed.filter(value => value === 0).length ?? 0,
          fuel: (wet?.bed[bed] ?? 255) / 255, heat: wet?.heatAt(bed, time) ?? 1,
          drySideFuel: (wet?.bed[8 * 16 + 15] ?? 255) / 255,
          brushes: core.toolBrushes.map(brush => brush.id),
        };
      };
      function sample() {
        const cue = document.querySelector('.spectacle-status')?.textContent;
        if (cue && !cue.startsWith('En pause') && window.__FLAME_CORE__) {
          const state = inspect();
          test.started ??= state.time;
          test.states[cue] ??= { first: state.time, peak: 0, steam: 0 };
          const entry = test.states[cue];
          entry.peak = Math.max(entry.peak, Math.hypot(...state.effectiveWind));
          entry.steam = Math.max(entry.steam, state.steam);
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    url.search = new URLSearchParams({ preset: 'brasier', tier: 'M', engine });
    await page.goto(url.href);
    const ready = page.locator('.studio[data-phase="ready"]');
    await ready.waitFor({ timeout: 90000 });
    const show = page.getByRole('button', { name: 'Spectacle', exact: true });
    const status = page.locator('.spectacle-status');
    const inspect = () => page.evaluate(() => window.spectacleTest.inspect());
    const waitCue = (label) => page.waitForFunction(label => document.querySelector('.spectacle-status')?.textContent === label, label, { timeout: 120000 });
    const waitElapsed = (seconds) => page.waitForFunction(seconds => {
      const test = window.spectacleTest;
      return test.started !== null && test.inspect().time - test.started >= seconds;
    }, seconds, { timeout: 120000 });
    const getLayout = () => page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      const bottom = document.querySelector('.studio-bottom').getBoundingClientRect();
      const bar = document.querySelector('.action-bar').getBoundingClientRect();
      const controls = [...document.querySelector('.action-bar').children].map(node => node.getBoundingClientRect());
      return { top: bottom.top, view: core.camera.view, pose: core.getCameraPose(), width: document.documentElement.scrollWidth,
        fits: controls.every(box => box.left >= 0 && box.right <= innerWidth && box.right <= bar.right && box.height >= 44
          && Math.abs(box.top + box.height / 2 - (bar.top + bar.height / 2)) < 1) };
    });
    const snapshot = async () => {
      await page.locator('.export-menu summary').click();
      await page.getByRole('button', { name: 'Partager', exact: true }).click();
      await page.locator('.export-menu summary').click();
      return page.evaluate(() => ({ shared: window.spectacleTest.shared,
        writes: window.spectacleTest.writes,
        history: [...document.querySelectorAll('.history-button')].map(button => [button.getAttribute('aria-label'), button.getAttribute('aria-disabled')]),
        saves: Object.entries(localStorage).filter(([key]) => key.startsWith('flame-studio:scene:v1:')),
      }));
    };
    const cookedWind = page.getByRole('button', { name: 'Réglages du vent' });
    await cookedWind.click();
    await page.getByRole('group', { name: 'Préréglages de vent' }).getByRole('button', { name: 'Rafales', exact: true }).click();
    await cookedWind.click();
    const authored = await inspect();
    assert.ok(authored.gust);
    const before = await snapshot();
    assert.ok(before.shared?.includes('#'));
    assert.equal(before.writes.length, 1);
    const initialLayout = await getLayout();
    assert.ok(initialLayout.fits && initialLayout.width === width, JSON.stringify(initialLayout));
    assert.equal(await status.getAttribute('role'), 'status');

    // Real playback starter, pause through the Studio's command, then stop in Brise.
    await show.click();
    await waitCue('Brise');
    await page.getByRole('button', { name: 'Mettre en pause' }).click();
    await waitCue('En pause · Brise');
    const pausedAt = (await inspect()).time;
    await page.waitForTimeout(700);
    assert.equal((await inspect()).time, pausedAt);
    assert.equal(await show.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Reprendre l’animation' }).click();
    await waitCue('Brise');
    assert.equal((await getLayout()).top, initialLayout.top);
    assert.deepEqual((await getLayout()).view, initialLayout.view);
    assert.deepEqual((await getLayout()).pose, initialLayout.pose);
    await show.click();
    assert.equal(await status.textContent(), '');
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual((await inspect()).wind, authored.wind);
    assert.deepEqual((await inspect()).gust, authored.gust);

    // Restart the score and let all nine cues play at live simulated speed.
    await page.evaluate(() => Object.assign(window.spectacleTest, { started: null, states: {} }));
    await show.click();
    const observed = {};
    for (const [cue, seconds, file] of cues) {
      await waitElapsed(seconds);
      assert.equal(await status.textContent(), cue);
      observed[cue] = await inspect();
      if (engine === 'tsl' && file) {
        const path = resolve(output, `${file}.png`);
        await page.screenshot({ path });
        images.push([cue, path]);
      }
    }
    await waitCue('');
    assert.equal(await show.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual((await inspect()).wind, authored.wind);
    assert.deepEqual((await inspect()).gust, authored.gust);
    const maxima = await page.evaluate(() => window.spectacleTest.states);
    assert.deepEqual(Object.keys(maxima), cues.map(([cue]) => cue));
    assert.equal(Math.hypot(...observed.Brise.effectiveWind), 0.5);
    assert.ok(maxima.Rafales.peak > 0.8 && maxima.Tempête.peak > 3.25);
    assert.deepEqual(observed.Accalmie.effectiveWind, [0, 0, 0]);
    assert.ok(observed['Arrosage et vapeur'].steam > 0 && observed['Arrosage et vapeur'].brushes.includes('outil-eau'));
    assert.equal(observed['Braises sous la cendre'].fuel, 0);
    assert.equal(observed['Braises sous la cendre'].drySideFuel, 1);
    assert.ok(observed['Braises sous la cendre'].heat > 0.3);
    assert.ok(observed.Soufflet.brushes.includes('outil-souffle') && observed.Soufflet.fuel > 0);
    assert.equal(observed['Retour au feu établi'].fuel, 1);

    await show.focus();
    await page.keyboard.press('Space');
    await waitCue('Feu établi');
    await page.keyboard.press('Escape');
    assert.equal(await status.textContent(), '');
    await show.click();
    await page.keyboard.press('3');
    assert.equal(await status.textContent(), '');
    await show.click();
    await cookedWind.click();
    assert.equal(await status.textContent(), '');
    await cookedWind.click();
    if (engine === 'tsl') {
      await page.setViewportSize({ width: 390, height: 840 });
      await page.waitForFunction(() => window.__FLAME_CORE__?.camera.view?.fullWidth === 390);
      assert.equal((await getLayout()).fits, true, 'parcours TSL à 390 px');
      await page.setViewportSize({ width, height: 840 });
    }

    // A settings change reaches the engine with playback detached first.
    const renderSettings = page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' });
    await renderSettings.click();
    const grid = page.getByLabel('Qualité de la grille');
    // Keep the inspector open so the change itself can interrupt playback.
    await show.evaluate(button => button.click());
    await waitCue('Feu établi');
    await grid.selectOption('S');
    await ready.waitFor({ timeout: 90000 });
    assert.equal(await status.textContent(), '');
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'S');
    assert.deepEqual((await inspect()).wind, authored.wind);
    assert.deepEqual((await inspect()).gust, authored.gust);

    if (engine === 'tsl') {
      if (await renderSettings.getAttribute('aria-expanded') === 'false') await renderSettings.click();
      await show.evaluate(button => button.click());
      await waitCue('Feu établi');
      await page.getByLabel('Profil de rendu').selectOption('fluid');
      assert.equal(await status.textContent(), '');
      assert.equal(await page.evaluate(() => window.__FLAME_CORE__.renderProfile), 'fluid');
      assert.deepEqual((await inspect()).wind, authored.wind);

      // Exercise device loss through the renderer's notification, as in C84.
      await show.click();
      await waitCue('Brise');
      const lost = await page.evaluate(() => {
        const core = window.__FLAME_CORE__;
        core.renderer.onDeviceLost({ message: 'Perte simulée C124' });
        return { wind: core.flow.wind, gust: core.solver.gust, playing: Boolean(core.playback) };
      });
      await page.locator('.studio[data-phase="error"]').waitFor();
      assert.deepEqual(lost, { wind: authored.wind, gust: authored.gust, playing: false });
      await page.getByRole('button', { name: 'Réessayer' }).click();
      await ready.waitFor({ timeout: 90000 });
      assert.equal(await status.textContent(), '');
      await show.click();
      const paddle = page.locator('[data-paddle-toggle]:visible');
      if (!await paddle.count()) await page.getByRole('button', { name: 'Autres outils', exact: true }).click();
      await paddle.click();
      await ready.waitFor({ timeout: 90000 });
      assert.equal(await status.textContent(), '');
      assert.equal(await page.evaluate(() => Boolean(window.__FLAME_CORE__.paddle)), true);
      assert.deepEqual((await inspect()).wind, authored.wind);
    }

    await show.click();
    await page.locator('.recipes-trigger').click();
    await page.locator('#recipes-catalogue').getByRole('button', { name: /Feu de bois/ }).click();
    await ready.waitFor({ timeout: 90000 });
    assert.equal(await status.textContent(), '');
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.presetId), 'bois');

    assert.deepEqual(errors, [], errors.join('\n'));
    const report = { engine, width, version, initialLayout, observed, maxima };
    reports.push(report);
    const ash = observed['Braises sous la cendre'];
    console.log(`${engine}  · ${width}px · 9 étapes · pics ${maxima.Rafales.peak.toFixed(2)}/${maxima.Tempête.peak.toFixed(2)} · vapeur ${maxima['Arrosage et vapeur'].steam} · ${ash.wet} cellules éteintes · braise ${ash.heat.toFixed(3)} · débit ${ash.fuel} → ${observed['Retour au feu établi'].fuel} · document, sauvegarde et historique identiques · zéro erreur`);
    await page.close();
  }
  const sheet = await browser.newPage({ viewport: { width: 1440, height: 990 }, deviceScaleFactor: 1 });
  const tiles = await Promise.all(images.map(async ([name, path]) => `<figure><img alt="" src="data:image/png;base64,${(await readFile(path)).toString('base64')}"><figcaption>${name}</figcaption></figure>`));
  await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 28px; color: #ece5dc; background: #101013; font: 16px system-ui; }
    h1 { font-size: 24px; font-weight: 600; margin: 0 0 18px; }
    main { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px 12px; }
    figure { margin: 0; }
    img { display: block; width: 100%; aspect-ratio: 1280 / 840; border: 1px solid #343037; }
    figcaption { margin-top: 6px; }
    </style><h1>Spectacle · Brasier M</h1><main>${tiles.join('')}</main>`);
  await sheet.locator('body').screenshot({ path: resolve(output, 'planche.png') });
  await writeFile(resolve(output, 'resultats.json'), JSON.stringify(reports, null, 2) + '\n');
} finally {
  try { await browser?.close(); } finally { release(); }
}
