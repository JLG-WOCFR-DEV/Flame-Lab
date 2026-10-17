import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STUDIO_SCENES, admitStudioScene, getStudioScene, studioSceneUrl } from '../src/app/scenes/catalogue.ts';
import { assembleDecor, disposeDecor } from '../src/app/scenes/decor.ts';
import { createSceneSession } from '../src/app/scenes/session.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { voxelizeObstacles } from '../src/core/obstacles/voxelize.ts';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';

const base = 'http://localhost:5213/next.html';
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const model = () => { const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())); return root; };
const releaseCount = (root) => {
  const count = { geometry: 0, material: 0 };
  root.traverse((mesh) => {
    mesh.geometry?.addEventListener('dispose', () => count.geometry++);
    mesh.material?.addEventListener('dispose', () => count.material++);
  });
  return count;
};
function fakeCore() {
  const floor = new THREE.Group(); floor.name = 'core/floor';
  const scene = new THREE.Scene(); scene.add(floor);
  return { presetId: 'bois', solverForTools: { grid: createGridSpec('M', 1.8) }, scene, props: [], mask: null, events: [],
    setExtraProps(objects) { this.props = [...objects]; this.events.push(['props', objects.length]); },
    setObstacleMask(mask) { this.mask = mask; this.events.push(['mask', mask]); } };
}
function snapshots(meshes) {
  return meshes.map((mesh) => {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    const triangles = new Float64Array((index?.count ?? pos.count) * 3);
    for (let i = 0; i < triangles.length / 3; i++) {
      const v = index ? index.getX(i) : i;
      triangles.set([pos.getX(v), pos.getY(v), pos.getZ(v)], i * 3);
    }
    return { triangles, matrixWorld: [...mesh.matrixWorld.elements] };
  });
}
function sample(mask, grid, point) {
  const c = point.map((v, i) => Math.floor((v + (i === 1 ? 0 : grid.worldSize[i] / 2)) / grid.cellSize));
  return mask[c[0] + grid.dims[0] * (c[1] + grid.dims[1] * c[2])];
}

if (process.argv.includes('--browser')) {
  await browserChecks();
} else {
  test('catalogue: URL-only ids, explicit scene over autosave, compatible C6 sharing', () => {
    const fallback = createSceneDocument('torche', 'S');
    for (const scene of STUDIO_SCENES) {
      const url = studioSceneUrl(`${base}?unrelated=keep#old`, scene, 'torche', 'M');
      const admitted = admitStudioScene(url, fallback);
      assert.equal(admitted.scene, scene);
      assert.equal(admitted.document.preset, scene.preset);
      assert.equal(admitted.document.tier, 'M');
      assert.deepEqual(admitted.document.camera, scene.camera);
      assert.equal(Object.hasOwn(admitted.document, 'scene'), false);
      assert.equal(new URL(url).hash, '');
      assert.equal(new URL(url).searchParams.get('unrelated'), 'keep');
      const shared = { ...admitted.document, flow: { buoyancy: 2 } };
      assert.deepEqual(admitStudioScene(createShareUrl(shared, url), shared).document, shared);
      assert.equal(new URL(studioSceneUrl(url, null, scene.preset, 'S')).searchParams.has('scene'), false);
    }
    assert.equal(admitStudioScene(`${base}?scene=unknown`, fallback).scene, null);
    assert.match(admitStudioScene(`${base}?scene=unknown`, fallback).message, /inconnue/);
    assert.equal(getStudioScene('../piece'), null);
  });

  test('real glTF assets: open hood/flue through the ceiling at every tier, bounded geometry (CPU occupancy only)', async () => {
    globalThis.ProgressEvent ??= class ProgressEvent extends Event { constructor(type, init) { super(type); Object.assign(this, init); } };
    for (const scene of STUDIO_SCENES) {
      const gltf = await new GLTFLoader().parseAsync(await readFile(new URL(`../public${scene.asset}`, import.meta.url), 'utf8'), '');
      let replacedCeilingDisposals = 0;
      gltf.scene.getObjectByName('Plafond_coupe')?.geometry.addEventListener('dispose', () => replacedCeilingDisposals++);
      const { root, meshes } = assembleDecor(gltf.scene, scene);
      const releases = new Map([...new Set(meshes.map((mesh) => mesh.geometry))].map((geometry) => [geometry, 0]));
      for (const geometry of releases.keys()) geometry.addEventListener('dispose', () => releases.set(geometry, releases.get(geometry) + 1));
      try {
        assert.ok(meshes.length > 4);
        assert.ok(root.getObjectByName(scene.id === 'piece' ? 'Cheminee/linteau/avant' : 'Table/plateau'));
        assert.ok(meshes.length <= 40, 'decor mesh budget');
        assert.ok(meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0) <= 512,
          'decor triangle budget, no resolution-dependent tessellation');
        const ceiling = root.getObjectByName('Plafond_coupe');
        if (ceiling) {
          assert.equal(replacedCeilingDisposals, 1, 'replaced ceiling geometry released immediately');
          assert.equal(ceiling.visible, true, 'ceiling visible from below and included in collision meshes');
          assert.equal(ceiling.material.opacity, 1);
          assert.equal(root.getObjectByName('Facade_coupe_gauche').visible, false);
        }
        for (const tier of ['S', 'M', 'L', 'XL']) {
          const grid = createGridSpec(tier, scene.id === 'piece' ? 1.8 : 0.16);
          const mask = voxelizeObstacles({ grid, floorCenter: [0, 0, 0], meshes: snapshots(meshes) });
          assert.equal(mask.length, grid.cellCount);
          if (scene.id === 'piece') {
            assert.equal(sample(mask, grid, [0.32, 1.38, 0]), 255, `${tier}: ceiling outside flue`);
            assert.equal(sample(mask, grid, [0.32, 1.3, 0]), 0, `${tier}: room air below ceiling`);
            assert.equal(sample(mask, grid, [0.205, 1.2, -0.03]), 255, `${tier}: conduit wall`);
            assert.equal(sample(mask, grid, [0.31, 0.84, -0.03]), 255, `${tier}: sloping hood wall`);
            assert.equal(sample(mask, grid, [0, 0.595, 0.40]), 255, `${tier}: front lintel`);
            assert.equal(sample(mask, grid, [0.43, 0.3, 0.34]), 255, `${tier}: deeper jamb`);
            assert.equal(sample(mask, grid, [0, 0.3, 0]), 0, `${tier}: fireplace opening`);
            // A finite-width passage, including the old solid lintel and ceiling,
            // reaches the open top. Catches accidental caps and filled frusta.
            for (let y = Math.ceil(0.3 / grid.cellSize); y < grid.dims[1]; y++) {
              for (const x of [-0.1, 0, 0.1]) for (const z of [-0.12, -0.03, 0.06]) {
                assert.equal(sample(mask, grid, [x, (y + 0.5) * grid.cellSize, z]), 0, `${tier}: continuous throat y=${y}`);
              }
            }
          } else {
            assert.equal(sample(mask, grid, [0.015, 0.04, 0]), 255, `${tier}: wax`);
            assert.equal(sample(mask, grid, [0, 0.075, 0]), 0, `${tier}: air above wick`);
          }
        }
      } finally {
        disposeDecor(root); disposeDecor(root);
        assert.ok([...releases.values()].every((count) => count === 1), 'all decor geometries released exactly once, including ceiling panels');
      }
    }
  });

  test('scene lifetime: cancellation, stale load and stale mask never attach', async () => {
    const core = fakeCore(), a = deferred(), b = deferred();
    const roots = [model(), model()];
    const releases = roots.map(releaseCount);
    let loads = 0;
    const signals = [];
    const session = createSceneSession(core, {
      load: (_asset, signal) => { signals.push(signal); return [a, b][loads++].promise; },
      mask: async (grid) => new Uint8Array(grid.cellCount).fill(255),
    });
    const old = session.load(STUDIO_SCENES[0]);
    const current = session.load(STUDIO_SCENES[0]);
    assert.equal(signals[0].aborted, true);
    b.resolve(roots[1]); assert.equal(await current, true);
    const applied = core.props[0];
    a.resolve(roots[0]); assert.equal(await old, false);
    assert.equal(core.props[0], applied);
    assert.deepEqual(releases[0], { geometry: 1, material: 1 });
    assert.equal(core.scene.getObjectByName('core/floor').visible, false);
    session.clear();
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    assert.equal(core.scene.getObjectByName('core/floor').visible, true);
    session.dispose(); session.dispose();
    assert.deepEqual(releases[1], { geometry: 1, material: 1 });

    for (const replacement of ['grid', 'recipe', 'dispose', 'parent-abort']) {
      const target = fakeCore(), pending = deferred(), root = model(), count = releaseCount(root);
      let maskSignal;
      const owner = new AbortController();
      const session = createSceneSession(target, { load: async () => root,
        mask: (_grid, _floor, _meshes, signal) => { maskSignal = signal; return pending.promise; } });
      const result = session.load(STUDIO_SCENES[0], owner.signal);
      await tick();
      if (replacement === 'grid') target.solverForTools = { grid: createGridSpec('S', 1.8) };
      if (replacement === 'recipe') target.presetId = 'torche';
      if (replacement === 'dispose') session.dispose();
      if (replacement === 'parent-abort') owner.abort();
      pending.resolve(new Uint8Array(1));
      assert.equal(await result, false, replacement);
      assert.equal(target.props.length, 0); assert.equal(target.mask, null);
      if (replacement === 'dispose' || replacement === 'parent-abort') assert.equal(maskSignal.aborted, true);
      assert.deepEqual(count, { geometry: 1, material: 1 });
      session.dispose();
    }
  });

  test('load/Worker errors clear stale masks, and retry is possible', async () => {
    const core = fakeCore();
    let fail = true;
    const root = model(), count = releaseCount(root);
    const session = createSceneSession(core, { load: async () => fail ? root : model(),
      mask: async (grid) => { if (fail) throw new Error('Worker interrompu'); return new Uint8Array(grid.cellCount); } });
    await assert.rejects(session.load(STUDIO_SCENES[0]), /Worker interrompu/);
    assert.deepEqual(count, { geometry: 1, material: 1 });
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    fail = false;
    assert.equal(await session.load(STUDIO_SCENES[0]), true);
    assert.equal(await session.load(null), true);
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    session.dispose();
  });

  test('shared geometries, materials and textures are disposed once', () => {
    const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture });
    let geometries = 0, materials = 0, textures = 0;
    geometry.addEventListener('dispose', () => geometries++);
    material.addEventListener('dispose', () => materials++);
    texture.addEventListener('dispose', () => textures++);
    root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, [material, material]));
    disposeDecor(root); disposeDecor(root);
    assert.deepEqual({ geometries, materials, textures }, { geometries: 1, materials: 1, textures: 1 });
  });
}

/** Opt-in native WebGPU evidence. Never invoked by app:check; start Portly first. */
async function browserChecks() {
  const { chromium } = await import('playwright');
  const out = new URL('../artifacts/refonte/C13/', import.meta.url);
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const report = { browser: browser.version(), checks: [], errors: [], captures: [], performanceMeasured: false,
    smokeTransport: [] };
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
  await context.addInitScript(() => {
    window.c11Devices = { live: 0, peak: 0 };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args);
      window.c11Devices.live++;
      window.c11Devices.peak = Math.max(window.c11Devices.peak, window.c11Devices.live);
      const destroy = device.destroy.bind(device); let disposed = false;
      device.destroy = () => { if (!disposed) { disposed = true; window.c11Devices.live--; } destroy(); };
      return device;
    };
  });
  const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  const capture = async (name) => { await page.screenshot({ path: new URL(name, out).pathname }); report.captures.push(name); };
  const advanceTo = (time, reset = false) => page.evaluate(({ time, reset }) => {
    const core = window.__FLAME_CORE__;
    core.stop();
    if (reset) core.resetSimulation();
    return new Promise((resolve) => {
      const off = core.onMetrics((metrics) => {
        if (metrics.simulationTime >= time) { core.stop(); off(); resolve(metrics.simulationTime); }
      });
      core.start();
    });
  }, { time, reset });
  // Explicit --browser snapshot, after stopping animation. One XY plane only;
  // no readback or diagnostic hook is added to the product/frame loop.
  const smokeSnapshot = () => page.evaluate(async () => {
    const core = window.__FLAME_CORE__, solver = core.solverForTools;
    core.stop();
    const grid = solver.grid, [nx, ny] = grid.dims, h = grid.cellSize;
    const z = Math.floor((grid.worldSize[2] / 2 - 0.03) / h);
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
      : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
    const stride = Math.ceil(nx * 8 / 256) * 256 / 2;
    const regions = [['hood', 0.68, 0.98], ['flueBelowCeiling', 1.05, 1.30], ['flueAboveCeiling', 1.44, 1.75]];
    return { tier: grid.tier, dims: grid.dims, zMetres: (z + 0.5) * h - grid.worldSize[2] / 2,
      regions: regions.map(([name, y0, y1]) => {
        let cells = 0, smokeCells = 0, sumSoot = 0, maxSoot = 0;
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
          const px = (x + 0.5) * h - grid.worldSize[0] / 2, py = (y + 0.5) * h;
          if (Math.abs(px) > 0.12 || py < y0 || py > y1) continue;
          const soot = half(raw[y * stride + x * 4 + 2]);
          if (!Number.isFinite(soot) || soot < 0) throw new Error('Snapshot fumée non fini ou négatif.');
          cells++; sumSoot += soot; maxSoot = Math.max(maxSoot, soot);
          if (soot > 0.0001) smokeCells++;
        }
        return { name, cells, smokeCells, meanSoot: sumSoot / cells, maxSoot };
      }) };
  });
  const inspect = () => page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return { preset: core.presetId, tier: core.gridTier, camera: core.getCameraPose(),
      decor: core.scene.children.flatMap((group) => group.children.filter((child) => child.name.startsWith('studio-scene/')).map((child) => child.name)),
      floor: core.scene.getObjectByName('core/floor').visible, devices: window.c11Devices };
  });
  try {
    const url = process.env.APP_URL ?? base;
    await page.goto(url);
    await page.evaluate(() => localStorage.setItem('flame-core:scene:v1', JSON.stringify({ version: 1, preset: 'torche', tier: 'S',
      combustion: {}, flow: {}, render: {}, camera: { position: [1.15, 0.7, 1.5], target: [0, 0.55, 0], fov: 40 } })));
    await page.goto(`${url}?scene=piece&tier=M`);
    await page.bringToFront(); await ready();
    const room = await inspect();
    assert.equal(room.preset, 'bois'); assert.equal(room.tier, 'M');
    assert.deepEqual(room.decor, ['studio-scene/piece']); assert.equal(room.devices.peak, 1);
    report.checks.push('piece URL wins over torche autosave; native WebGPU, one live device');
    await advanceTo(6, true);
    await capture('piece-after-6s.png');
    await advanceTo(18);
    await capture('piece-after-18s.png');
    const smoke = await smokeSnapshot(); report.smokeTransport.push(smoke);
    for (const region of smoke.regions) assert.ok(region.smokeCells > 0 && region.maxSoot > 0.0001, `M: smoke enters ${region.name}`);
    report.checks.push('M: explicit paused GPU plane contains smoke in hood and flue below/above ceiling at 18 simulated seconds');
    await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption('S'); await ready();
    const rebuilt = await inspect();
    assert.equal(rebuilt.tier, 'S'); assert.deepEqual(rebuilt.decor, ['studio-scene/piece']);
    assert.equal(rebuilt.devices.peak, 1);
    report.checks.push('tier change rebuilds decorated room without another live device');
    await page.bringToFront(); await advanceTo(18, true);
    await capture('piece-S-after-18s.png');
    const smokeS = await smokeSnapshot(); report.smokeTransport.push(smokeS);
    for (const region of smokeS.regions) assert.ok(region.smokeCells > 0 && region.maxSoot > 0.0001, `S: smoke enters ${region.name}`);
    await page.evaluate(() => window.__FLAME_CORE__.start());
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await page.getByRole('button', { name: 'Torche', exact: true }).click(); await ready();
    const analytic = await inspect();
    assert.equal(analytic.preset, 'torche'); assert.deepEqual(analytic.decor, []); assert.equal(analytic.floor, true);
    assert.equal(new URL(page.url()).searchParams.has('scene'), false);
    report.checks.push('recipe change removes decor and scene query, restores analytic floor');
    await page.getByRole('button', { name: 'Scènes', exact: true }).click();
    await page.getByRole('link', { name: 'Bougie sur table', exact: true }).click(); await ready();
    await page.bringToFront();
    const candle = await inspect();
    assert.equal(candle.preset, 'bougie'); assert.deepEqual(candle.decor, ['studio-scene/bougie']);
    await page.evaluate(() => new Promise((resolve) => {
      const off = window.__FLAME_CORE__.onMetrics((metrics) => { if (metrics.simulationTime >= 3) { off(); resolve(); } });
    }));
    await capture('bougie-S.png');
    await page.reload(); await ready();
    assert.deepEqual((await inspect()).decor, ['studio-scene/bougie']);
    report.checks.push('scene link and reload restore candle and table from query only');
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture('bougie-mobile.png');
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await page.getByRole('button', { name: 'Bougie', exact: true }).click(); await ready();
    assert.deepEqual((await inspect()).decor, []);
    report.checks.push('375px catalogue usable; same-recipe button returns to analytic candle');
    assert.deepEqual(report.errors, []);
  } finally {
    await writeFile(new URL('browser-report.json', out), JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
  console.log('[app:scenes:browser] PASS', JSON.stringify(report));
}
