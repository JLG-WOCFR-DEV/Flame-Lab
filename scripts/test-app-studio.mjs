import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createSceneDocument, readSceneFromUrl, AUTOSAVE_KEY } from '../src/core/persistence/index.ts';

// Native WebGPU check. Start the worktree server through Portly beforehand.
const base = process.env.APP_URL ?? 'http://localhost:5209/';
const out = resolve(process.env.APP_ARTIFACT_DIR ?? 'artifacts/refonte/C9');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
  reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
const report = { browser: browser.version(), checks: [], errors: [], captures: [], photo: null, performanceMeasured: false };
const page = await context.newPage();
page.setDefaultTimeout(120_000);
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
const selectRecipe = async (label) => {
  await page.locator('button[aria-controls="recipes-catalogue"]').click();
  await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: label, exact: true }).click();
  await ready();
};
// C84: one revisioned save slot per recipe or decor ({ version, revision, document }).
const slotKey = (id) => `flame-studio:scene:v1:${id.startsWith('scene:') ? id : `preset:${id}`}`;
// Share and Photo live in the export menu of the action bar.
const exportAction = async (name) => {
  const menu = page.locator('details.export-menu');
  if (!await menu.evaluate((details) => details.open)) await menu.locator('summary').click();
  await page.locator('.export-items').getByRole('button', { name, exact: true }).click();
};
const scene = (id = 'torche') => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.document ?? null, slotKey(id));
const closeCamera = (actual, expected, tolerance = 1e-8) => {
  assert.equal(actual.fov, expected.fov);
  for (const key of ['position', 'target']) actual[key].forEach((v, i) => assert.ok(Math.abs(v - expected[key][i]) < tolerance, `${key}[${i}]`));
};
const initial = createSceneDocument('torche', 'S');
initial.flow.buoyancy = 6.5;
initial.combustion.burnRate = 19;
initial.render = { exposure: 2.75, raySteps: 112, renderScale: 0.9, lightSteps: 8 };
initial.camera = { position: [1.3, 0.8, 1.8], target: [0, 0.5, 0], fov: 43 };
await context.addInitScript(({ key, initial }) => {
  if (!sessionStorage.getItem('c9-seeded')) {
    localStorage.setItem(key, JSON.stringify(initial));
    sessionStorage.setItem('c9-seeded', 'yes');
  }
  window.c9Writes = 0;
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (name, value) {
    if (this === localStorage && name.startsWith('flame-studio:scene:v1:')) window.c9Writes++;
    return setItem.call(this, name, value);
  };
  window.c9Devices = { live: 0, peak: 0 };
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await request.apply(this, args);
    window.c9Devices.live++;
    window.c9Devices.peak = Math.max(window.c9Devices.peak, window.c9Devices.live);
    const destroy = device.destroy.bind(device);
    let disposed = false;
    device.destroy = () => { if (!disposed) { disposed = true; window.c9Devices.live--; } destroy(); };
    return device;
  };
}, { key: AUTOSAVE_KEY, initial });

try {
  // The legacy autosave is admitted for its own recipe only (C84).
  await page.goto(`${base}?preset=torche&tier=M`);
  await page.bringToFront();
  await ready();
  const restored = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return { preset: core.presetId, tier: core.gridTier, flow: core.flow.buoyancy,
      burnRate: core.combustion.burnRate, exposure: core.renderParams.exposure,
      lightSteps: core.renderParams.lightSteps, camera: core.getCameraPose() };
  });
  assert.equal(restored.preset, 'torche'); assert.equal(restored.tier, 'S');
  assert.equal(restored.flow, 6.5); assert.equal(restored.burnRate, 19);
  assert.equal(restored.exposure, 2.75); assert.equal(restored.lightSteps, 8);
  closeCamera(restored.camera, initial.camera);
  const initialUrl = page.url();
  await page.locator('.skip-link').focus(); await page.keyboard.press('Enter');
  assert.equal(page.url(), initialUrl, 'the skip link must not replace a scene fragment');
  assert.equal(await page.locator('canvas').evaluate((canvas) => canvas === document.activeElement), true);
  await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(() => window.c9Writes), 0, 'metrics never save');
  report.checks.push('Autosave admitted before core creation; recipe, grid, overrides, structural lightSteps and camera restored; zero idle saves');

  await page.getByRole('button', { name: 'Inspecteur', exact: true }).click();
  await page.getByRole('button', { name: 'Expert', exact: true }).click();
  await page.getByRole('button', { name: 'Rendu', exact: true }).click();
  await page.getByRole('slider', { name: 'Luminosité', exact: true }).fill('3.25');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog').open);
  await page.keyboard.press('Escape');
  // Right drag orbits; the left button belongs to the active tool.
  await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' });
  await page.mouse.move(710, 385, { steps: 12 }); await page.mouse.up({ button: 'right' });
  await page.waitForFunction(({ key, position }) => {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')?.document;
    return saved && JSON.stringify(saved.camera.position) !== JSON.stringify(position);
  }, { key: slotKey('torche'), position: initial.camera.position });
  const edited = await scene();
  assert.equal(edited.render.exposure, 3.25);
  assert.equal(edited.render.renderScale, 0.9, 'adaptive quality is not serialized');
  assert.notDeepEqual(edited.camera.position, initial.camera.position);
  closeCamera(edited.camera, await page.evaluate(() => window.__FLAME_CORE__.getCameraPose()), 0.002);
  const writes = await page.evaluate(() => window.c9Writes);
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => window.c9Writes), writes, 'settled camera saves once');
  report.checks.push('Expert edit and real orbit persisted after damping + 500 ms; adaptive quality excluded');

  await exportAction('Partager');
  // C30: the live status region prefixes the simulation state to each message.
  await page.getByRole('status').filter({ hasText: 'Lien de scène copié.' }).waitFor();
  const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(shareUrl.startsWith(base)); assert.ok(shareUrl.includes('#flame-core-v1='));
  const sharedDocument = readSceneFromUrl(shareUrl);
  assert.deepEqual(sharedDocument.render, edited.render);
  closeCamera(sharedDocument.camera, await page.evaluate(() => window.__FLAME_CORE__.getCameraPose()), 0.002);
  await writeFile(resolve(out, 'shared-url.txt'), shareUrl + '\n');
  // Poison the autosave: the valid shared link must still win.
  await page.evaluate((key) => localStorage.setItem(key, '{broken'), slotKey('torche'));
  await page.goto(shareUrl); await page.reload(); await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.presetId), edited.preset);
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.renderParams.exposure), 3.25);
  closeCamera(await page.evaluate(() => window.__FLAME_CORE__.getCameraPose()), sharedDocument.camera);
  if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
  await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption('M'); await ready();
  const tiered = await scene();
  assert.equal(tiered.tier, 'M'); assert.deepEqual(tiered.render, edited.render); closeCamera(tiered.camera, sharedDocument.camera);
  assert.equal(await page.evaluate(() => location.hash), '', 'edits remove the superseded shared document');
  report.checks.push('Clipboard share URL reloaded over corrupt autosave restores recipe/settings/camera; grid rebuild preserves overrides and camera');

  await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('blocked')) }); });
  await exportAction('Partager');
  const field = page.getByRole('textbox', { name: 'Lien de cette scène' }); await field.waitFor();
  assert.ok(await field.evaluate((input) => input === document.activeElement && input.selectionEnd === input.value.length));
  await page.getByRole('button', { name: 'Fermer le lien' }).click();
  report.checks.push('Clipboard refusal: focused selectable share field and explicit close');

  // Photo imports its chunk on first use: a recipe change while it loads cancels the capture.
  let releasePhotoChunk;
  const photoChunkHeld = new Promise((resolve) => {
    page.route(/\/sceneActions(-[\w-]+)?\.(ts|js)(\?|$)/, async (route) => {
      resolve(); await new Promise((release) => { releasePhotoChunk = release; }); await route.continue();
    });
  });
  let raceDownloads = 0; const countDownload = () => { raceDownloads++; }; page.on('download', countDownload);
  await exportAction('Photo');
  await photoChunkHeld;
  await selectRecipe('Feu de bois');
  releasePhotoChunk();
  await page.getByRole('status').filter({ hasText: 'Photo annulée' }).waitFor();
  await page.waitForTimeout(1000);
  assert.equal(raceDownloads, 0, 'no stale photo after a recipe change');
  page.off('download', countDownload); await page.unroute(/\/sceneActions(-[\w-]+)?\.(ts|js)(\?|$)/);
  await selectRecipe('Torche');
  report.checks.push('Photo cancelled when the recipe changes while its chunk loads');

  const downloadEvent = page.waitForEvent('download');
  await exportAction('Photo');
  const download = await downloadEvent;
  assert.match(download.suggestedFilename(), /^flame-lab-torche-.*\.png$/);
  const photoPath = resolve(out, download.suggestedFilename()); await download.saveAs(photoPath);
  const png = await readFile(photoPath);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const pixels = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let lit = 0, min = 255, max = 0;
    for (let i = 0; i < data.length; i += 4) {
      const value = Math.max(data[i], data[i + 1], data[i + 2]);
      min = Math.min(min, value); max = Math.max(max, value); if (value > 35) lit++;
    }
    bitmap.close(); return { width: canvas.width, height: canvas.height, lit, min, max };
  }, png.toString('base64'));
  assert.ok(pixels.lit > 100 && pixels.max - pixels.min > 30);
  report.photo = { file: download.suggestedFilename(), bytes: png.length, ...pixels };
  report.checks.push('User Photo downloads a decodable nonempty PNG from the existing renderer');

  await selectRecipe('Feu de bois');
  // C84: choosing a recipe writes nothing; the first edit creates its own slot.
  assert.equal(await scene('bois'), null, 'selecting a recipe does not save');
  await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 370, { steps: 10 }); await page.mouse.up({ button: 'right' });
  await page.waitForFunction((key) => localStorage.getItem(key) !== null, slotKey('bois'));
  const recipe = await scene('bois');
  assert.deepEqual(recipe.render, createSceneDocument('bois', 'M').render); assert.deepEqual(recipe.flow, {}); assert.equal(recipe.tier, 'M');
  for (const [width, height] of [[1280, 900], [800, 600], [375, 812]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const framing = await page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      // C169: only the stable bar ([data-framing-anchor], not fixed) frames the scene.
      let top = Infinity;
      for (const anchor of document.querySelectorAll('.studio-bottom [data-framing-anchor]')) {
        if (getComputedStyle(anchor).position === 'fixed') continue;
        const rect = anchor.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) top = Math.min(top, rect.top);
      }
      return { offset: core.camera.view?.offsetY / innerHeight, expected: Math.min(0.3, (innerHeight - top) / (2 * innerHeight)), top };
    });
    assert.ok(Math.abs(framing.offset - framing.expected) < 1e-6);
    for (const target of [page.locator('details.export-menu summary'), page.getByRole('button', { name: 'Réinitialiser', exact: true })]) {
      const rect = await target.boundingBox();
      assert.ok(rect.x >= 0 && rect.x + rect.width <= width && rect.height >= 44);
    }
    const file = `studio-${width}x${height}.png`;
    await page.screenshot({ path: resolve(out, file) }); report.captures.push({ file, ...framing });
  }
  report.checks.push('1280×900, 800×600, 375×812: screenshots, measured framing, reachable action bar and no page overflow');

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click();
  assert.deepEqual(await scene('bois'), recipe);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click(); await ready();
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), slotKey('bois')), null);
  assert.equal(await page.evaluate(() => window.c9Devices.peak), 1);
  report.checks.push('Reset cancellation preserves autosave; confirmation restores defaults and clears autosave; one live device throughout');

  for (const kind of ['link', 'autosave']) {
    const bad = await browser.newContext({ viewport: { width: 800, height: 600 } });
    try {
      await bad.addInitScript((keys) => { for (const key of keys) localStorage.setItem(key, '{broken'); }, [AUTOSAVE_KEY, slotKey('bois')]);
      const tab = await bad.newPage();
      await tab.goto(kind === 'link' ? `${base}#flame-core-v1=bad` : base);
      await tab.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', undefined, { timeout: 120_000 });
      // C84: a corrupt recipe slot is named as such; the default recipe document is shown.
      const notice = kind === 'link' ? 'Scène par défaut chargée.' : 'Sauvegarde locale corrompue.';
      assert.ok(await tab.getByRole('status').filter({ hasText: notice }).isVisible());
      assert.equal(await tab.evaluate(() => window.__FLAME_CORE__.presetId), 'bois');
    } finally { await bad.close(); }
  }
  report.checks.push('Corrupt URL/autosave: French notice, default document and working GPU scene');
  for (const [id, preset, label] of [['piece', 'bois', 'Pièce avec cheminée'], ['bougie', 'bougie', 'Bougie sur table']]) {
    const url = new URL(`?scene=${id}&preset=${preset}&tier=S`, base).href;
    const settings = page.getByRole('button', { name: 'Inspecteur', exact: true });
    const size = page.getByRole('slider', { name: 'Taille', exact: true });
    await page.goto(url); await ready();
    await settings.click();
    await size.press('End');
    assert.equal(await size.inputValue(), '100');
    const saved = await scene(`scene:${id}`);
    assert.equal(saved?.preset, preset, 'the decor owns its save slot (C84)');
    assert.equal(page.url(), url);
    await page.reload(); await ready();
    await settings.click();
    assert.equal(await size.inputValue(), '100');
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.combustion.heatRelease), saved.combustion.heatRelease);
    await page.keyboard.press('Escape');
    await page.locator('.recipes-trigger').click();
    await Promise.all([page.waitForEvent('domcontentloaded'), page.getByRole('link', { name: label, exact: true }).click()]);
    await ready();
    await settings.click();
    // C84: each decor keeps its own save; choosing it again in the catalogue reopens it.
    assert.equal(await size.inputValue(), '100', 'the catalogue reopens the decor save');
  }
  report.checks.push('Both decorated scenes resume the saved slider on reload and when chosen again in the catalogue');
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.errors.push(error.stack ?? String(error)); process.exitCode = 1;
  await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
} finally {
  await context.close(); await browser.close();
  await writeFile(resolve(out, 'studio-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
