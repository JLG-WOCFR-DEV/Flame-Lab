import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { AUTOSAVE_KEY, createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';
import { sceneSlotKey } from '../src/app/sceneSaves.ts';

const base = process.env.APP_URL ?? 'http://127.0.0.1:5662/';
const cabin = { ...createSceneDocument('cabane', 'S'), emitters: { allumage: [-0.3, 0.1, 0.52] } };
const ready = (page) => page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 30000 });

async function inStudio(run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await run(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

async function selectRecipe(page, label) {
  await page.locator('.recipes-trigger').click();
  await page.getByRole('button', { name: 'Recettes', exact: true }).click();
  await page.getByRole('button', { name: label, exact: true }).click();
}

async function openApprox(page) {
  await page.goto(new URL('?preset=bougie&tier=S&engine=approx', base).href);
  await ready(page);
  await page.evaluate(({ key, document }) => {
    localStorage.setItem(key, JSON.stringify({ version: 1, revision: { time: 1, tab: '0'.repeat(32) }, document }));
    window.previousCore = window.__FLAME_CORE__;
  }, { key: sceneSlotKey('cabane'), document: cabin });
  assert.equal(await page.evaluate(() => window.previousCore.engineId), 'approx');
}

test('C84 restaure la Cabane déplacée depuis le profil approximatif', () => inStudio(async (page) => {
  await openApprox(page);
  await selectRecipe(page, 'Cabane');
  await page.waitForFunction(() => document.querySelector('.studio').dataset.phase === 'error'
    || (window.__FLAME_CORE__?.presetId === 'cabane' && document.querySelector('.studio').dataset.phase === 'ready'));
  assert.deepEqual(await page.evaluate(() => ({
    positioned: typeof window.__FLAME_CORE__?.configurePlacedRecipe === 'function',
    position: window.__FLAME_CORE__?.preset?.brushes.find(brush => brush.id === 'allumage')?.a,
  })), { positioned: true, position: cabin.emitters.allumage });
  assert.equal(await page.getByLabel('Profil de rendu').inputValue(), 'balanced');
}));

test('C84 garde la scène et son moteur si la préparation échoue', () => inStudio(async (page) => {
  await openApprox(page);
  const withSolid = { ...cabin, obstacles: { 'solide-0': [0.1, 0.1, 0] } };
  await page.evaluate(({ key, document }) => {
    localStorage.setItem(key, JSON.stringify({ version: 1, revision: { time: 2, tab: '0'.repeat(32) }, document }));
    window.Worker = class {
      constructor() { throw new Error('Préparation Cabane interrompue (témoin).'); }
    };
  }, { key: sceneSlotKey('cabane'), document: withSolid });
  await selectRecipe(page, 'Cabane');
  await page.waitForFunction(() => document.querySelector('.studio').dataset.phase === 'error'
    || document.body.textContent.includes('Préparation Cabane interrompue (témoin).'));
  assert.equal(await page.locator(".studio").getAttribute("data-phase"), "ready");
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__ === window.previousCore), true);
  await page.getByRole('button', { name: /pause/i }).first().click();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.isPaused), true);
}));

const movedPiece = { ...createSceneDocument('bois', 'S'), obstacles: { 'decor-piece': [0.21, 0.17, -0.15], 'solide-0': [0.25, 0.12, 0] } };

test('le studio recharge la luminosité éditée dans le slot du décor résolu', () => inStudio(async (page) => {
  const document = { ...movedPiece, render: { ...movedPiece.render, exposure: 2 } };
  await page.addInitScript(({ key, document }) => localStorage.setItem(key, JSON.stringify(document)), { key: AUTOSAVE_KEY, document });
  await page.goto(new URL('?preset=bois', base).href);
  await ready(page);
  assert.equal(new URL(page.url()).searchParams.get('scene'), 'piece');
  await page.reload();
  await ready(page);
  await page.locator('button[aria-controls="expert-drawer"]').evaluate(button => button.click());
  await page.getByRole('searchbox').fill('Luminosité');
  const brightness = page.getByRole('slider', { name: 'Luminosité' });
  assert.equal(await brightness.inputValue(), '2');
  await brightness.fill('3');
  await page.reload();
  await ready(page);
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.renderParams.exposure), 3);
}));

test('quitter le décor via Bois garde toutes les poses sauf son ancre', () => inStudio(async (page) => {
  await page.goto(createShareUrl(movedPiece, base));
  await ready(page);
  assert.equal(await page.evaluate(() => Boolean(window.__FLAME_CORE__.scene.getObjectByName('studio-scene/piece'))), true);
  await selectRecipe(page, 'Feu de bois');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => ({
    decor: Boolean(window.__FLAME_CORE__.scene.getObjectByName('studio-scene/piece')),
    solid: window.__FLAME_CORE__.preset.solids[0].a,
    scene: new URL(location.href).searchParams.get('scene'),
  })), { decor: false, solid: movedPiece.obstacles["solide-0"], scene: null });
}));

test('le redimensionnement refusé garde la caméra annulable', () => inStudio(async (page) => {
  const candle = { ...createSceneDocument('bougie', 'S'), domainScale: 2, emitters: { meche: [0.07, 0.07, 0] } };
  await page.goto(createShareUrl(candle, base));
  await ready(page);
  const scale = page.getByLabel('Taille du domaine');
  await scale.evaluate(select => {
    const core = window.__FLAME_CORE__;
    core.controls.dispatchEvent({ type: 'start' });
    core.setCameraPose({ ...core.getCameraPose(), fov: 57 });
    core.controls.dispatchEvent({ type: 'change' });
    core.controls.dispatchEvent({ type: 'end' });
    select.value = '1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.getByText(/emitters\.meche/).waitFor();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.document.camera.fov === 57, sceneSlotKey('bougie'), { timeout: 3000 });
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.domainScale), 2);
  await page.getByRole('button', { name: /Annuler.*Caméra/ }).click();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.getCameraPose().fov), candle.camera.fov);
}));

test('une Cabane déplacée reçoit le stock et les supports du Worker avant WebGPU', () => inStudio(async (page) => {
  await page.addInitScript(() => {
    window.preparation = [];
    const requestAdapter = navigator.gpu.requestAdapter.bind(navigator.gpu);
    navigator.gpu.requestAdapter = (...args) => { window.preparation.push('adapter'); return requestAdapter(...args); };
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (String(url).includes('obstacle.worker')) this.addEventListener('message', ({ data }) => {
          const support = data.fuel?.collapse?.initialSupport;
          window.preparation.push(support?.some(value => value > 0) ? 'collapse' : 'mask');
          if (support) support[0] = 123;
        });
      }
    };
  });
  const shiftedCabin = { ...cabin, obstacles: { 'solide-0': [0.1, 0.1, 0] } };
  await page.goto(createShareUrl(shiftedCabin, base));
  await ready(page);
  assert.deepEqual(await page.evaluate(() => window.preparation.slice(0, 2)), ['collapse', 'adapter']);
  assert.equal(await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return core.solver.collapseData.limitValues[0] === 123 * core.preset.collapse[0].threshold;
  }), true, 'le solveur consomme le support transféré par le Worker');
}));
