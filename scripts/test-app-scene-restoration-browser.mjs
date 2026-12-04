import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';

const base = process.env.APP_URL ?? 'http://127.0.0.1:5662/';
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

const movedPiece = { ...createSceneDocument('bois', 'S'), obstacles: { 'decor-piece': [0.21, 0.17, -0.15], 'solide-0': [0.25, 0.12, 0] } };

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
