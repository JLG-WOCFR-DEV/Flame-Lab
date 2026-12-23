#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({ options: {
  port: { type: 'string', default: '5285' },
  out: { type: 'string', default: 'artifacts/refonte/C85/studio-apres' },
  'baseline-port': { type: 'string' },
  'baseline-fixture': { type: 'string', default: 'artifacts/refonte/C85/preparation-atlases-avant.json' },
  'baseline-out': { type: 'string', default: 'artifacts/refonte/C85/studio-avant' },
  evidence: { type: 'boolean' },
} });
const sizes = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];
const builds = [{ port: Number(values.port), out: values.out, fixturePath: 'scripts/fixtures/preparation-atlases.json', baseline: false }];
if (values['baseline-port']) builds.unshift({
  port: Number(values['baseline-port']), out: values['baseline-out'], fixturePath: values['baseline-fixture'], baseline: true,
});
for (const { port } of builds) assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535, 'Portly : port dédié ≥ 5200 requis.');

async function verify(page, viewport, entry, { port, out, fixture, baseline }) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    window.previewSeen = null;
    new MutationObserver(() => {
      const preview = document.querySelector('[data-flame-preview][data-state="visible"]');
      if (!preview || window.previewSeen) return;
      const image = preview.querySelector('img');
      const rect = image.parentElement.getBoundingClientRect();
      window.previewSeen = {
        path: new URL(image.src).pathname,
        dimensions: [image.naturalWidth, image.naturalHeight],
        animated: image.getAnimations().some(({ playState }) => playState === 'running'),
        onScreen: rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
      };
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
  });
  const url = new URL('http://127.0.0.1:' + port);
  url.search = new URLSearchParams({ tier: 'M', engine: 'tsl' });
  if (entry.scene) url.searchParams.set('scene', entry.scene);
  // C172 : l'adresse nue ouvre les bûches ; la recette historique se nomme.
  else if (!entry.foyer) url.searchParams.set('preset', entry.preset);
  await page.goto(url.href);
  await page.waitForFunction(() => window.previewSeen || document.querySelector('[role="alert"]'), null, { timeout: 120_000 });
  assert.deepEqual(await page.evaluate(() => window.previewSeen), {
    path: entry.src, dimensions: [3072, 2304], animated: true, onScreen: true,
  });
  if (values.evidence && !baseline && viewport.width === 390 && !entry.scene) {
    await page.screenshot({ path: join(out, 'preparation-390.png') });
  }
  await page.waitForFunction(() => {
    const trigger = document.querySelector('.recipes-trigger:not([disabled]) .recipe-art');
    if (!trigger || !window.__FLAME_CORE__ || document.querySelector('[data-flame-preview]')?.dataset.state !== 'hidden') return false;
    const path = getComputedStyle(trigger).backgroundImage.match(/effect-library\/[^"'()]+/)?.[0];
    return path && performance.getEntriesByType('resource').some((resource) => resource.name.endsWith(path));
  }, null, { timeout: 120_000 });
  const startup = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const resources = performance.getEntriesByType('resource');
    const artwork = resources.filter(({ name }) => new URL(name).pathname.startsWith('/effect-library/'))
      .map(({ name, encodedBodySize, transferSize }) => ({ path: new URL(name).pathname, encodedBodySize, transferSize }));
    const navigation = performance.getEntriesByType('navigation')[0];
    return {
      engine: core.engineId ?? (core.renderer?.backend?.isWebGPUBackend ? 'tsl' : null),
      bodyBytes: resources.reduce((total, resource) => total + resource.encodedBodySize, navigation.encodedBodySize),
      transferBytes: resources.reduce((total, resource) => total + resource.transferSize, navigation.transferSize),
      artwork,
    };
  });
  assert.equal(startup.engine, 'tsl');
  const triggerCard = entry.scene || entry.foyer ? fixture.entries.find(({ id }) => id === entry.preset).card : entry.card;
  assert.deepEqual(startup.artwork.map(({ path, encodedBodySize }) => [path, encodedBodySize]).sort(),
    [entry, triggerCard].map(({ src, byteLength }) => [src, byteLength]).sort());

  if (!baseline && !entry.scene && !entry.foyer) {
    await page.locator('.recipes-trigger').click();
    const checkCards = async (label, expected) => {
      const cards = await page.getByRole('navigation', { name: label }).locator('.preset').evaluateAll(async (nodes) => {
        const results = [];
        for (const node of nodes) {
          const background = getComputedStyle(node.querySelector('.recipe-art')).backgroundImage;
          const image = new Image();
          image.src = background.slice(5, -2);
          await image.decode();
          const rect = node.getBoundingClientRect();
          results.push({
            label: node.querySelector('.preset-name').textContent,
            path: new URL(image.src).pathname,
            dimensions: [image.naturalWidth, image.naturalHeight],
            fits: rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth,
          });
        }
        return results;
      });
      assert.deepEqual(cards, expected.map(({ label, card }) => ({ label, path: card.src, dimensions: [480, 160], fits: true })));
      return cards.length;
    };
    startup.recipeCards = await checkCards('Choisir une recette', fixture.entries.filter(({ scene, foyer }) => !scene && !foyer));
    if (values.evidence && viewport.width === 390) await page.screenshot({ path: join(out, 'recettes-390.png') });
    await page.getByRole('button', { name: 'Scènes', exact: true }).click();
    startup.sceneCards = await checkCards('Choisir une scène', fixture.entries.filter(({ scene }) => scene));
    if (values.evidence && viewport.width === 390) await page.screenshot({ path: join(out, 'scenes-390.png') });
    if (viewport.width === 390) {
      await page.getByRole('button', { name: 'Recettes', exact: true }).click();
      await page.evaluate(() => { window.previewSeen = null; });
      await page.getByRole('button', { name: 'Cabane', exact: true }).click();
      await page.waitForFunction(() => window.previewSeen?.path === '/effect-library/cabane-atlas.webp', null, { timeout: 120_000 });
      await page.locator('.recipes-trigger:not([disabled])').waitFor({ timeout: 120_000 });
      startup.recipeChange = 'cabane';
    }
  }
  if (!baseline && entry.scene) {
    if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
    const grid = page.getByRole('combobox', { name: 'Qualité de la grille' });
    const recipe = fixture.entries.find(({ id }) => id === entry.preset);
    const verifyRebuild = async (action, expected) => {
      await page.evaluate(() => { window.previewSeen = null; });
      await action();
      await page.waitForFunction(() => window.previewSeen !== null, null, { timeout: 120_000 });
      const path = await page.evaluate(() => window.previewSeen.path);
      assert.equal(path, expected.src, `Aperçu de préparation : ${expected.id}`);
      await page.waitForFunction(() => document.querySelector('[data-flame-preview]')?.dataset.state === 'hidden'
        && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120_000 });
      assert.equal(new URL(page.url()).searchParams.get('scene'), expected.scene);
      // The graphics menu closes on the next outside press: read the tier from the engine.
      assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'S');
      assert.equal(await page.evaluate(() => window.__FLAME_CORE__.presetId), entry.preset);
      return path;
    };
    const retained = await verifyRebuild(() => grid.selectOption('S'), entry);
    // On a phone the open graphics menu covers the recipes.
    await page.keyboard.press('Escape');
    await page.locator('.recipes-trigger').click();
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    const exited = await verifyRebuild(() => page.getByRole('button', { name: recipe.label, exact: true }).click(),
      // C172 : en quittant la Pièce, Feu de bois montre les bûches.
      fixture.entries.find(({ foyer, preset }) => foyer && preset === recipe.id) ?? recipe);
    startup.sceneRebuild = { retained, exited };
  }
  assert.deepEqual(errors, []);
  return { viewport, entry: entry.id, ...startup, consoleErrors: errors.length };
}

const release = await acquireCampaignLock('contrôle des aperçus du studio');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const build of builds) {
    const results = [];
    const fixture = JSON.parse(await readFile(resolve(root, build.fixturePath), 'utf8'));
    const out = resolve(root, build.out);
    await mkdir(out, { recursive: true });
    const entries = fixture.entries.filter(({ id, scene, foyer }) => id === 'bois' || scene || foyer);
    for (const viewport of sizes) for (const entry of entries) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1, isMobile: viewport.width === 390, hasTouch: viewport.width === 390 });
      try {
        const result = await verify(page, viewport, entry, { ...build, out, fixture });
        results.push(result);
        const bytes = result.artwork.reduce((total, asset) => total + asset.encodedBodySize, 0);
        console.log(`[app:preparation:browser] PASS · ${build.baseline ? 'avant' : 'après'} · ${viewport.width}px · ${entry.id} · ${bytes} octets d'images · 0 erreur console`);
        if (result.sceneRebuild) console.log(`  Grille S : ${result.sceneRebuild.retained} · sortie du décor : ${result.sceneRebuild.exited}`);
      } finally {
        await page.close();
      }
    }
    await writeFile(join(out, 'controle.json'), JSON.stringify({ browser: browser.version(), results }, null, 2) + '\n');
  }
} finally {
  try { await browser?.close(); } finally { release(); }
}
