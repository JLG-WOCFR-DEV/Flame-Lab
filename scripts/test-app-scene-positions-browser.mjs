import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';
import { getPreset } from '../src/core/presets.ts';

const base = process.env.APP_URL ?? 'http://127.0.0.1:5626/';
const reference = createSceneDocument('bougie', 'S');
const source = { ...reference, emitters: { meche: [0.034, 0.075, 0.018] }, obstacles: { 'solide-0': [0.035, 0.025, 0] } };
const input = structuredClone(source);
if (process.env.C156A_WITNESS === 'ignore-obstacles') delete input.obstacles;
if (process.env.C156A_WITNESS === 'ignore-emitters') delete input.emitters;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.admission = [];
    const requestAdapter = navigator.gpu.requestAdapter.bind(navigator.gpu);
    navigator.gpu.requestAdapter = (...args) => {
      window.admission.push('adapter');
      return requestAdapter(...args);
    };
    const WorkerConstructor = Worker;
    window.Worker = class extends WorkerConstructor {
      constructor(url, options) {
        super(url, options);
        if (String(url).includes('obstacle.worker')) this.addEventListener('message', () => window.admission.push('mask'));
      }
    };
  });
  const ready = () => page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 90000 });
  const linked = createShareUrl(input, base);
  await page.goto(linked);
  await ready();
  const state = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const grid = core.solverForTools.grid;
    const mask = core.solver.solidSource.image.data;
    const at = point => {
      const [x, y, z] = point.map((value, i) => Math.floor((value + (i === 1 ? 0 : grid.worldSize[i] / 2)) / grid.cellSize));
      return mask[x + grid.dims[0] * (y + grid.dims[1] * z)];
    };
    return { emitter: core.preset.brushes.find(brush => brush.id === 'meche').a,
      meshX: core.scene.getObjectByName('core/candle').position.x, oldCell: at([0, 0.032, 0]), newCell: at([0.035, 0.032, 0]),
      admission: window.admission };
  });
  assert.deepEqual(state.emitter, source.emitters.meche, 'foyer au point auteur');
  assert.equal(state.meshX, 0.035, 'maillage à la position du solide');
  assert.equal(state.oldCell, 0, 'ancienne cellule dégagée');
  assert.equal(state.newCell, 255, 'nouvelle cellule occupée');
  assert.deepEqual(state.admission.slice(0, 2), ['mask', 'adapter'], 'masque du Worker avant la demande WebGPU');
  console.log('[C156a] Lien v2, foyer et maillage déplacés, masque 0 → 255, Worker avant WebGPU.');

  const decor = { ...createSceneDocument('bois', 'S'), obstacles: { 'decor-piece': [0.21, 0.17, -0.15] } };
  await page.goto(createShareUrl(decor, new URL('?tier=S', base).href));
  await ready();
  const dressed = await page.evaluate(() => ({
    position: window.__FLAME_CORE__.scene.getObjectByName('studio-scene/piece')?.position.toArray(),
    admission: window.admission,
  }));
  assert.deepEqual(dressed.position, decor.obstacles['decor-piece']);
  assert.deepEqual(dressed.admission.slice(0, 2), ['mask', 'adapter']);
  console.log('[C156a] Décor v2 retrouvé sans paramètre scene, maillage et masque déplacés.');

  await page.evaluate((document) => localStorage.setItem('flame-core:scene:v1', JSON.stringify(document)), source);
  await page.goto(new URL('/?preset=bougie&tier=S', base).href);
  await ready();
  assert.deepEqual(await page.evaluate(() => window.__FLAME_CORE__.preset.brushes.find(brush => brush.id === 'meche').a), source.emitters.meche);
  const legacy = new URL(base);
  legacy.hash = '#flame-core-v1=' + Buffer.from(JSON.stringify({ ...reference, version: 1 })).toString('base64url');
  await page.goto(legacy.href);
  await ready();
  assert.deepEqual(await page.evaluate(() => window.__FLAME_CORE__.preset.brushes.find(brush => brush.id === 'meche').a), getPreset('bougie').brushes.find(brush => brush.id === 'meche').a);
  assert.deepEqual(errors, []);
  console.log(`[C156a] Autosave v2 sous l’ancienne clé et lien v1 prioritaires. Chrome ${browser.version()}, headless.`);
} finally {
  await browser.close();
}
