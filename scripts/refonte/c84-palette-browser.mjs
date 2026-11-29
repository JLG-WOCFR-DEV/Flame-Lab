/** Studio Chrome: physical input, one device, stationary blade against an uncoupled control. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { PRESETS } from '../../src/core/presets.ts';
import { STUDIO_SCENES } from '../../src/app/scenes/catalogue.ts';
import { movingCoverage, movingVelocity } from '../../src/core/sim/movingObstacle.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';

const port = Number(process.argv[2]), out = process.argv[3];
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535 && out,
  'Usage : c84-palette-browser.mjs <port Portly> <dossier> [--persistence | --persistence-grid | --performance | --framing | --framing-reference]');
const persistenceGrid = process.argv.includes('--persistence-grid');
const persistenceOnly = persistenceGrid || process.argv.includes('--persistence');
const performanceOnly = process.argv.includes('--performance');
const framingReference = process.argv.includes('--framing-reference');
const framingOnly = framingReference || process.argv.includes('--framing');
await mkdir(out, { recursive: true });
const report = { revision: execFileSync('git', ['rev-parse', framingReference ? 'eb71060' : 'HEAD'], { encoding: 'utf8' }).trim(),
  host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30,
  errors: [], checks: [], fields: [], runs: [] };
const unlock = framingReference ? null : await acquireCampaignLock('C84 palette du studio');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: framingReference ? ['--disable-gpu'] : ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
      '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();

  const openStudio = async (preset = 'bois', query = '', tier = 'M') => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    await context.addInitScript(() => {
      window.studioDevices = { created: 0, live: 0, peak: 0 };
      if (!('GPUAdapter' in window)) return;
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await request.apply(this, args);
        const counts = window.studioDevices;
        counts.created++;
        counts.live++;
        counts.peak = Math.max(counts.peak, counts.live);
        const destroy = device.destroy.bind(device);
        let destroyed = false;
        device.destroy = () => { if (!destroyed) { counts.live--; destroyed = true; } destroy(); };
        // Inject a loss notification through the real Three backend. Explicit destroy is ignored by Three.
        Object.defineProperty(device, 'lost', { value: Promise.race([device.lost, new Promise((resolve) => {
          window.loseStudioDevice = () => resolve({ reason: 'unknown', message: 'Perte simulée C84' });
        })]) });
        return device;
      };
    });
    const page = await context.newPage();
    page.on('pageerror', (err) => report.errors.push(err.message));
    page.on('console', (msg) => { if (msg.type() === 'error') report.errors.push(msg.text()); });
    const base = 'http://127.0.0.1:' + port;
    await page.goto(`${base}/?tier=${tier}&preset=${preset}${query}`);
    await page.bringToFront();
    await ready(page, preset, false);
    return { page, context };
  };

  if (persistenceOnly) {
    await checkSharedSaves(browser, port, report, persistenceGrid ? ['camera-grid'] : ['a', 'a-warmup', 'c', 'camera-grid']);
  } else if (framingOnly) {
    await checkParkedFraming(openStudio, report, framingReference);
  } else if (performanceOnly) {
    // Two orders on fresh contexts, the normal governor, same C82 cadence sampler.
    for (const [preset, arms] of [['bois', [false, true]], ['brasier', [true, false]]]) for (const active of arms) {
      const { page, context } = await openStudio(preset, '&measure=1');
      try {
        if (active) { await toggle(page).click(); await ready(page, preset, true); }
        const conditions = await page.evaluate(() => {
          const core = window.__FLAME_CORE__;
          return { profile: core.renderProfile, tier: core.gridTier, dims: core.solverForTools.grid.dims,
            backend: core.renderer.backend.isWebGPUBackend, viewport: [innerWidth, innerHeight], dpr: devicePixelRatio };
        });
        assert.deepEqual(conditions, { profile: 'balanced', tier: 'M', dims: [64, 128, 64],
          backend: true, viewport: [1280, 900], dpr: 1 });
        assert.ok(await page.evaluate(installStudioSampler));
        const loadBefore = os.loadavg();
        const raw = await page.evaluate(() => {
          window.__C21_MEASURE__.begin({ warmupMs: 5000, measureMs: 15000 });
          return window.__C21_MEASURE__.result();
        });
        const summary = summarizeStudio(raw);
        assert.ok(summary.valid, summary.invalidReasons.join(', '));
        const run = { preset, active, ...conditions, loadBefore, loadAfter: os.loadavg(), ...summary };
        report.runs.push(run);
        await writeFile(join(out, `${preset}-${active ? 'palette' : 'temoin'}.json`), JSON.stringify(raw));
        console.log(preset, active ? 'palette' : 'témoin', summary.statistics, summary.finalSettings);
      } finally { await context.close(); }
    }
  } else {
    await checkParkedFraming(openStudio, report, false);
    const { page, context } = await openStudio();
    const canvas = page.locator('#flame-viewport');
    const sameHardware = () => page.evaluate(() => {
      const c = window.__FLAME_CORE__;
      return c === window.originalCore && c.renderer.backend.device === window.originalDevice;
    });
    await page.evaluate(() => {
      const c = window.__FLAME_CORE__;
      window.originalCore = c;
      window.originalDevice = c.renderer.backend.device;
    });

    await holdWarmup(page);
    await toggle(page).click();
    await page.getByRole('button', { name: 'Annuler l’ajout de la palette' }).click();
    await page.evaluate(() => window.releaseC84Warmup());
    await ready(page, 'bois', false);
    assert.ok(await sameHardware());
    report.checks.push('annulation pendant le préchauffage, même renderer et même device');

    const saved = () => page.evaluate(() => ({ url: location.href, storage: Object.entries(localStorage).sort() }));
    const before = await saved();
    await toggle(page).click();
    await ready(page, 'bois', true);
    assert.deepEqual(await saved(), before, 'palette activation leaves scene persistence unchanged');
    const blade = () => page.evaluate(() => {
      const c = window.__FLAME_CORE__, p = c.paddle.mesh.position.clone().project(c.camera);
      return { xy: [(p.x + 1) * innerWidth / 2, (1 - p.y) * innerHeight / 2], center: c.paddle.mesh.position.toArray(),
        camera: c.camera.position.toArray() };
    });
    const start = await blade();
    await page.mouse.move(...start.xy);
    await page.mouse.down();
    assert.equal(await canvas.getAttribute('data-paddle-grab'), 'held');
    await page.mouse.move(start.xy[0] - 100, start.xy[1] + 20, { steps: 12 });
    await page.waitForFunction((p) => window.__FLAME_CORE__.paddle.mesh.position.distanceTo(
      window.__FLAME_CORE__.paddle.mesh.position.clone().fromArray(p)) > 0.07, start.center);
    assert.deepEqual((await blade()).camera, start.camera);
    await page.mouse.up();
    assert.ok(await page.evaluate(() => window.__FLAME_CORE__.controls.enabled));
    const again = await blade();
    await page.mouse.move(...again.xy);
    await page.mouse.down();
    assert.equal(await canvas.getAttribute('data-paddle-grab'), 'held');
    await page.keyboard.press('Escape');
    assert.equal(await canvas.getAttribute('data-paddle-grab'), null);
    await page.mouse.up();
    assert.ok(await page.evaluate(() => window.__FLAME_CORE__.controls.enabled));
    const orbitBefore = (await blade()).camera;
    await page.mouse.move(230, 390);
    await page.mouse.down();
    await page.mouse.move(330, 395, { steps: 8 });
    await page.mouse.up();
    assert.notDeepEqual((await blade()).camera, orbitBefore);
    report.checks.push('saisie native, glisser, appareil immobile, relâchement, Échap, orbite hors palette');

    await page.getByLabel('Inclinaison').fill('30');
    await page.getByLabel('Profondeur').fill('35');
    await page.waitForFunction(() => {
      const p = window.__FLAME_CORE__.paddle;
      return Math.abs(p.mesh.rotation.z - Math.PI / 6) < 1e-6 && Math.abs(p.mesh.position.z - 0.35 * p.depthLimit) < 1e-6;
    });
    await canvas.focus();
    const shifted = await page.evaluate(() => {
      const { paddle, camera } = window.__FLAME_CORE__;
      return { target: [...paddle.target], camera: camera.position.toArray() };
    });
    await page.keyboard.press('Shift+ArrowRight');
    await page.waitForFunction((before) => window.__FLAME_CORE__.camera.position.toArray().some((value, axis) =>
      Math.abs(value - before[axis]) > 1e-5), shifted.camera);
    assert.deepEqual(await page.evaluate(() => window.__FLAME_CORE__.paddle.target), shifted.target);
    await page.getByRole('button', { name: 'Aide clavier' }).click();
    const help = page.getByRole('dialog', { name: 'Utiliser le studio au clavier' });
    assert.match(await help.getByText('Palette active,', { exact: false }).innerText(), /profondeur.*Maj \+ flèches/s);
    await page.keyboard.press('Escape');
    await canvas.focus();
    const keyboardBefore = await page.evaluate(() => window.__FLAME_CORE__.paddle.target);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('q');
    assert.equal(await page.getByLabel('Inclinaison').inputValue(), '35');
    const keyboardAfter = await page.evaluate(() => window.__FLAME_CORE__.paddle.target);
    assert.ok(keyboardAfter[1] > keyboardBefore[1] && keyboardAfter[2] < keyboardBefore[2]);
    await page.getByRole('button', { name: 'Mettre en pause' }).click();
    assert.ok(await page.getByLabel('Inclinaison').isDisabled());
    await page.getByRole('button', { name: 'Reprendre l’animation' }).click();
    report.checks.push('profondeur, inclinaison, clavier et pause');

    await page.getByLabel('Inclinaison').fill('30');
    await page.waitForFunction(() => Math.abs(window.__FLAME_CORE__.paddle.mesh.rotation.z - Math.PI / 6) < 1e-6);
    await page.getByRole('button', { name: 'Mettre en pause' }).click();
    const poseBefore = await page.evaluate(() => window.__FLAME_CORE__.paddle.pose);
    await holdWarmup(page);
    await page.setViewportSize({ width: 650, height: 900 });
    const more = page.getByRole('button', { name: 'Autres outils', exact: true });
    await more.click();
    await toggle(page).click();
    await page.getByRole('button', { name: 'Annuler le retrait de la palette' }).click();
    await page.evaluate(() => window.releaseC84Warmup());
    await ready(page, 'bois', true);
    assert.deepEqual(await page.evaluate(() => window.__FLAME_CORE__.paddle.pose), poseBefore);
    assert.equal(await page.getByLabel('Inclinaison').inputValue(), '30');
    assert.ok(await sameHardware());
    await page.getByRole('button', { name: 'Reprendre l’animation' }).click();
    report.checks.push('annulation du retrait depuis Plus à 650 px : position, angle à 30°, cible, pause et device conservés');

    await page.setViewportSize({ width: 390, height: 844 });
    const bounds = await page.locator('.tool-dock, #paddle-panel, .recipes-trigger').evaluateAll((nodes) =>
      nodes.map((node) => [node.getBoundingClientRect().left, node.getBoundingClientRect().right]));
    assert.ok(bounds.every(([left, right]) => left >= 0 && right <= 390), JSON.stringify(bounds));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: join(out, 'mobile.png') });
    await page.setViewportSize({ width: 1280, height: 900 });
    report.checks.push('mise en page à 390 px');

    const choose = async (label) => {
      await page.locator('.recipes-trigger').click();
      await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: label, exact: true }).click();
    };
    const exposure = async (value) => {
      await page.getByRole('button', { name: 'Inspecteur', exact: true }).click();
      await page.getByRole('button', { name: 'Expert', exact: true }).click();
      await page.getByLabel('Rechercher un paramètre').fill('Luminosité');
      const slider = page.getByRole('slider', { name: 'Luminosité', exact: true });
      if (value !== undefined) await slider.fill(String(value));
      const current = Number(await slider.inputValue());
      await page.getByRole('button', { name: 'Fermer les réglages Expert' }).click();
      await page.locator('.recipes-trigger').focus(); // Close the settings popover if still open.
      return current;
    };
    for (const [label, id] of [['Cabane', 'cabane'], ['Couloir', 'couloir']]) {
      await choose(label);
      await ready(page, id, false);
      if (id === 'cabane') assert.match(await page.locator('.action-notice').innerText(), /Palette rangée pour ouvrir Cabane/);
      assert.equal(await exposure(2.5), 2.5);
      await toggle(page).click();
      await ready(page, 'brasier', true);
      assert.match(await page.locator('.action-notice').innerText(), new RegExp(`Brasier remplace ${label}.*réglages de ${label} sont gardés`));
      await choose(label);
      await ready(page, id, false);
      assert.equal(await exposure(), 2.5);
    }
    await choose('Feu de bois');
    await ready(page, 'bois', false);
    await toggle(page).click();
    await ready(page, 'bois', true);
    assert.ok(await sameHardware());
    report.checks.push('réglages Expert de Cabane et Couloir restaurés après passage à Brasier');

    // Same pose and fixed simulated time in both arms. With the wall disabled,
    // keep its mesh as an identical occlusion control, as in C74.
    let valuesBefore, position;
    for (const active of [true, false]) {
      if (!active) { await toggle(page).click(); await ready(page, 'bois', false); }
      position ??= await page.evaluate(async () => {
        const c = window.__FLAME_CORE__;
        c.stop();
        c.paddle.setTarget([0, 0.44, 0], 0);
        for (let i = 0; i < 50; i++) c.stepSimulation();
        await c.renderer.backend.device.queue.onSubmittedWorkDone();
        return structuredClone(c.scenePaddle.body);
      });
      await page.evaluate(async ({ active, position }) => {
        const c = window.__FLAME_CORE__;
        c.stop();
        c.solver.pressureCycles = 2;
        c.resetSimulation();
        if (!active) {
          const { createPaddleMesh } = await import('/src/core/ScenePaddle.ts');
          const mesh = createPaddleMesh(position.halfSize);
          mesh.position.fromArray(position.center);
          c.setExtraProps([mesh]);
          window.c84ControlMesh = mesh;
        }
      }, { active, position });
      for (let batch = 0; batch < 6; batch++) await page.evaluate(async () => {
        const c = window.__FLAME_CORE__;
        for (let i = 0; i < 30; i++) c.stepSimulation();
        await c.renderer.backend.device.queue.onSubmittedWorkDone();
      });
      const sample = await page.evaluate(readSlice);
      await page.evaluate(() => {
        const c = window.__FLAME_CORE__;
        c.volume.resetSequence();
        c.renderFrame();
      });
      assert.ok(sample.heat.every(Number.isFinite) && sample.velocity.every((v) => v.every(Number.isFinite)));
      let inside = 0, maxHeat = 0, maxSpeed = 0;
      for (let y = 0; y < sample.ny; y++) for (let x = 0; x < sample.nx; x++) {
        const cell = cellCenter(sample, x, y);
        if (!movingCoverage(position, cell, sample.h, true)) continue;
        inside++;
        const index = y * sample.nx + x;
        maxHeat = Math.max(maxHeat, sample.heat[index]);
        maxSpeed = Math.max(maxSpeed, Math.hypot(...sample.velocity[index]));
      }
      report.fields.push({ active, inside, maxHeat, maxSpeed, time: sample.time });
      assert.ok(inside > 20);
      if (active) {
        assert.equal(maxHeat, 0);
        assert.equal(maxSpeed, 0);
        valuesBefore = sample.heat;
      } else {
        assert.ok(maxHeat > 0.01, 'témoin : le feu traverse la lame décorative');
        report.fieldDifference = sample.heat.reduce((sum, v, i) => sum + Math.abs(v - valuesBefore[i]), 0);
        assert.ok(report.fieldDifference > 1);
      }
      await page.screenshot({ path: join(out, active ? 'obstacle.png' : 'temoin.png') });
      if (active) {
        const body = await page.evaluate(() => {
          const c = window.__FLAME_CORE__, p = c.paddle;
          p.setTarget([p.target[0] + 0.1, p.target[1], p.target[2]], 0.3);
          c.stepSimulation();
          return structuredClone(c.scenePaddle.body);
        });
        const moving = await page.evaluate(readSlice);
        let matched = 0, maxError = 0;
        assert.ok(body.velocity[0] > 0 && body.angularVelocity > 0, 'vitesse et rotation de la lame non nulles');
        for (let y = 0; y < moving.ny; y++) for (let x = 0; x < moving.nx; x++) {
          const cell = cellCenter(moving, x, y);
          if (!movingCoverage(body, cell, moving.h, true)) continue;
          const expected = movingVelocity(body, cell);
          const actual = moving.velocity[x + moving.nx * y];
          for (let axis = 0; axis < 3; axis++) maxError = Math.max(maxError, Math.abs(actual[axis] - expected[axis]));
          matched++;
        }
        assert.ok(matched > 20 && maxError < 0.001, JSON.stringify({ matched, maxError }));
        report.movingWall = { matched, maxError };
      }
      await page.evaluate(() => {
        const c = window.__FLAME_CORE__, mesh = window.c84ControlMesh;
        if (mesh) {
          c.setExtraProps([]);
          for (const piece of mesh.children) { piece.geometry.dispose(); piece.material.dispose(); }
          delete window.c84ControlMesh;
        }
        c.start();
      });
    }
    report.checks.push('champ scalaire et vitesse, témoin avec mesh identique, vitesse de paroi mobile comparée au miroir CPU');
    assert.ok(await sameHardware());
    await toggle(page).click();
    await ready(page, 'bois', true);
    await page.mouse.move(...(await blade()).xy);
    await page.mouse.down();
    assert.equal(await canvas.getAttribute('data-paddle-grab'), 'held');
    await page.evaluate(() => window.loseStudioDevice());
    await page.getByRole('alert').getByText('Perte simulée C84').waitFor();
    await page.mouse.up();
    assert.equal(await canvas.getAttribute('data-paddle-grab'), null);
    assert.deepEqual(await page.evaluate(() => window.studioDevices), { created: 1, live: 0, peak: 1 });
    await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
    await ready(page, 'bois', false);
    await page.evaluate(() => { const c = window.__FLAME_CORE__; c.dispose(); c.dispose(); });
    report.devices = await page.evaluate(() => window.studioDevices);
    assert.deepEqual(report.devices, { created: 2, live: 0, peak: 1 });
    await context.close();
    report.checks.push('perte de device simulée pendant une prise, relâchement, relance, double dispose');

    const room = await openStudio('bois', '&scene=piece');
    try {
      let reloads = 0, workers = 0;
      room.page.on('worker', () => workers++);
      await room.page.route('**/scene-library/piece-v2.gltf', (route) => {
        reloads++;
        return route.abort();
      });
      await room.page.evaluate(() => {
        const core = window.__FLAME_CORE__, setMask = core.setObstacleMask.bind(core);
        window.c84Decor = { model: core.scene.getObjectByName('studio-scene/piece'), masks: [], core, device: core.renderer.backend.device };
        core.setObstacleMask = (mask) => { window.c84Decor.masks.push(mask); setMask(mask); };
      });
      for (const active of [true, false]) {
        await pressToggle(room.page);
        await ready(room.page, 'bois', active);
        assert.deepEqual(await room.page.evaluate(() => {
          const core = window.__FLAME_CORE__, saved = window.c84Decor;
          return { model: core.scene.getObjectByName('studio-scene/piece') === saved.model,
            floor: core.scene.getObjectByName('core/floor').visible,
            device: core === saved.core && core.renderer.backend.device === saved.device };
        }), { model: true, floor: false, device: true });
      }
      assert.deepEqual(await room.page.evaluate(() => {
        const { masks } = window.c84Decor;
        return { count: masks.length, same: masks.every((mask) => mask === masks[0]), nonempty: masks[0]?.some(Boolean) };
      }), { count: 2, same: true, nonempty: true });
      assert.equal(reloads, 0);
      assert.equal(workers, 0);
      report.checks.push('Pièce avec cheminée : deux bascules, même glTF, même masque, aucun nouveau Worker ni device');
    } finally { await room.context.close(); }

    const basic = await openStudio('bois', '&engine=approx');
    assert.equal(await toggle(basic.page).count(), 0);
    assert.deepEqual(await basic.page.evaluate(() => window.studioDevices), { created: 0, live: 0, peak: 0 });
    await basic.context.close();
    report.checks.push('Basique sans palette et sans device GPU');
  }
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  throw error;
} finally {
  await browser?.close();
  unlock?.();
  await writeFile(join(out, performanceOnly ? 'cadence.json' : 'report.json'), JSON.stringify(report, null, 2) + '\n');
}

async function checkSharedSaves(browser, port, report, scenarios) {
  const failures = [];
  for (const scenario of scenarios) {
    let step = 'ouverture';
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const open = async () => {
        const page = await context.newPage();
        page.on('pageerror', (error) => report.errors.push(error.message));
        await page.goto(`http://127.0.0.1:${port}/?preset=bois&tier=S`);
        await foregroundReady(page, 'bois');
        await page.getByRole('button', { name: 'Mettre en pause' }).click();
        return page;
      };
      const foregroundReady = async (page, preset, active = false) => {
        await page.bringToFront();
        await ready(page, preset, active);
      };
      const chooseCabin = async (page, wait = true) => {
        await page.bringToFront();
        await page.locator('.recipes-trigger').click();
        await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: 'Cabane', exact: true }).click();
        if (wait) await ready(page, 'cabane', false);
      };
      const palette = async (page) => {
        await page.bringToFront();
        await toggle(page).click();
        await ready(page, 'brasier', true);
      };
      const exposure = async (page, value) => {
        await page.bringToFront();
        await page.getByRole('button', { name: 'Inspecteur', exact: true }).click();
        await page.getByRole('button', { name: 'Expert', exact: true }).click();
        await page.getByLabel('Rechercher un paramètre').fill('Luminosité');
        const slider = page.getByRole('slider', { name: 'Luminosité', exact: true });
        if (value !== undefined) await slider.fill(String(value));
        const current = Number(await slider.inputValue());
        await page.getByRole('button', { name: 'Fermer les réglages Expert' }).click();
        await page.locator('.recipes-trigger').focus();
        return current;
      };
      const savedCabin = (page) => page.evaluate(() => localStorage.getItem('flame-studio:scene:v1:preset:cabane'));
      const expectStored = async (page, value) => {
        const stored = await savedCabin(page);
        assert.equal(JSON.parse(stored)?.document.render.exposure, value);
        return stored;
      };
      const a = await open(), b = await open();
      step = 'A règle Cabane';
      await chooseCabin(a);
      assert.equal(await exposure(a, 2.5), 2.5);
      if (scenario === 'a') {
        step = 'B règle et garde Cabane ouverte';
        await palette(a);
        await chooseCabin(b);
        assert.equal(await exposure(b, 3.5), 3.5);
        const stored = await expectStored(b, 3.5);
        step = 'A retrouve Cabane';
        await chooseCabin(a);
        assert.equal(await exposure(a), 3.5);
        assert.equal(await savedCabin(a), stored);
      } else if (scenario === 'a-warmup') {
        await palette(a);
        step = 'A ouvre Cabane avec préchauffage suspendu';
        await holdWarmup(a);
        await chooseCabin(a, false);
        await a.waitForFunction(() => typeof window.releaseC84Warmup === 'function');
        step = 'B règle Cabane pendant le préchauffage de A';
        await chooseCabin(b);
        assert.equal(await exposure(b, 3.5), 3.5);
        const stored = await expectStored(b, 3.5);
        step = 'A termine le préchauffage';
        await a.bringToFront();
        await a.evaluate(() => window.releaseC84Warmup());
        await ready(a, 'cabane', false);
        assert.equal(await exposure(a), 3.5);
        assert.equal(await savedCabin(a), stored);
      } else if (scenario === 'c') {
        step = 'B règle Cabane puis passe à Brasier';
        await chooseCabin(b);
        assert.equal(await exposure(b, 4.5), 4.5);
        await palette(b);
        const stored = await expectStored(b, 4.5);
        step = 'Palette dans A puis retour à Cabane';
        await palette(a);
        await chooseCabin(a);
        assert.equal(await exposure(a), 4.5);
        assert.equal(await savedCabin(a), stored);
      } else {
        step = 'B enregistre une exposition plus récente';
        await a.evaluate(() => {
          addEventListener('storage', (event) => {
            if (event.key === 'flame-studio:scene:v1:preset:cabane') window.c84CabinStorageEvent = event.newValue;
          });
        });
        await chooseCabin(b);
        assert.equal(await exposure(b, 4.5), 4.5);
        const storedRaw = await expectStored(b, 4.5);
        const stored = JSON.parse(storedRaw);
        await a.bringToFront();
        await a.waitForFunction((expected) => window.c84CabinStorageEvent === expected, storedRaw);
        step = 'A zoome puis change S en M avant la sauvegarde de la caméra';
        const zoom = await a.evaluate(() => {
          const core = window.__FLAME_CORE__;
          const canvas = document.querySelector('#flame-viewport');
          const grid = document.querySelector('[aria-label="Qualité de la grille"]');
          canvas.focus();
          const before = core.getCameraPose().position;
          canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }));
          const after = core.getCameraPose().position;
          // Dispatch both in the same task to stay below the camera debounce.
          grid.value = 'M';
          grid.dispatchEvent(new Event('change', { bubbles: true }));
          return { before, after };
        });
        assert.notDeepEqual(zoom.after, zoom.before);
        await a.waitForFunction(() => window.__FLAME_CORE__?.gridTier === 'M', null, { timeout: 90000 });
        await ready(a, 'cabane', false);
        assert.equal(await exposure(a), 4.5);
        const after = JSON.parse(await expectStored(a, 4.5));
        assert.deepEqual(after.document, { ...stored.document, tier: 'M' });
        assert.match(await a.locator('.action-notice').innerText(), /Caméra non enregistrée/);
        report.cameraGrid = { exposure: after.document.render.exposure, tier: after.document.tier, revision: after.revision };
        console.log(`[C84 caméra/grille] OK · exposition ${report.cameraGrid.exposure}, grille ${report.cameraGrid.tier}`);
      }
      report.checks.push(`sauvegarde ${scenario} : deux onglets Chrome sur le même stockage`);
    } catch (error) {
      failures.push(`${scenario}, ${step} : ${error.message}`);
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
}

// Force pending warmup without changing what the actual GPU builds.
function holdWarmup(page) {
  return page.evaluate(() => {
    const core = window.__FLAME_CORE__, warmup = core.warmup.bind(core);
    core.warmup = async () => {
      const gate = new Promise((resolve) => { window.releaseC84Warmup = resolve; });
      core.warmup = warmup;
      await warmup();
      await gate;
    };
  });
}

async function checkParkedFraming(openStudio, report, reference) {
  const measure = (page) => page.evaluate(async () => {
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    const dock = document.querySelector('.tool-dock').getBoundingClientRect();
    const bottom = document.querySelector('.studio-bottom').getBoundingClientRect();
    const recipes = document.querySelector('.recipes-trigger').getBoundingClientRect();
    return { offset: window.__FLAME_CORE__.framingOffset, bottomTop: bottom.top,
      dock: [dock.left, dock.right], oneRow: recipes.top === dock.top };
  });
  const entries = [
    ...PRESETS.map(({ id, label }) => ({ preset: id, query: '', label })),
    ...STUDIO_SCENES.map(({ id, preset, label }) => ({ preset, query: `&scene=${id}`, label })),
  ];
  const errors = [];
  report.framingEngine = reference ? 'approx' : 'tsl';
  report.framing = [];
  for (const { preset, query, label } of entries) {
    // The eb71060 controls are identical in Basique, and share useStudioFraming.
    // The reference layout can be measured without holding the WebGPU lock.
    const { page, context } = await openStudio(preset, reference ? query + '&engine=approx' : query, 'S');
    try {
      if (reference) assert.equal(await page.evaluate(() => window.__FLAME_CORE__.engineId), 'approx');
      else assert.equal(await page.evaluate(() => window.__FLAME_CORE__.renderer.backend.isWebGPUBackend), true);
      assert.equal(await page.locator('.recipes-current').evaluate((current) => current.lastChild.textContent), label);
      for (const width of [1280, 721, 650, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const current = await measure(page);
        if (reference) {
          assert.equal(await page.locator('[data-paddle-toggle]').count(), 0);
          report.framing.push({ label, width, current });
          continue;
        }

        // The only parked layout addition to eb71060 is the in-flow Palette
        // command. Plus and its absolutely positioned menu keep their sizes.
        const command = page.locator('.tool-dock [data-paddle-toggle]');
        const inDock = await command.isVisible();
        await command.evaluate((button) => { button.style.display = 'none'; });
        const baseline = await measure(page);
        await command.evaluate((button) => { button.style.removeProperty('display'); });
        await measure(page);
        report.framing.push({ label, width, baseline, current, inDock });

        const name = `${label} à ${width} px`;
        for (const property of ['offset', 'bottomTop', 'oneRow']) {
          if (current[property] !== baseline[property]) {
            errors.push(`${name} · ${property} : ${current[property]} au lieu de ${baseline[property]}`);
          }
        }
        assert.ok(current.dock[0] >= 0 && current.dock[1] <= width, `${name} : ${current.dock}`);
        if (label === 'Feu de bois') {
          assert.equal(inDock, width >= 721, `placement de Palette · ${name}`);
          const more = page.getByRole('button', { name: 'Autres outils', exact: true });
          if (width === 1280) {
            // Change the available space without crossing a viewport breakpoint.
            await command.focus();
            const row = page.locator('.bottom-row');
            await row.evaluate((node) => {
              const childrenWidth = [...node.children].reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
              node.style.maxWidth = `${childrenWidth + parseFloat(getComputedStyle(node).columnGap) - 1}px`;
            });
            assert.equal((await measure(page)).offset, baseline.offset);
            assert.equal(await command.isVisible(), false);
            assert.equal(await more.evaluate((button) => document.activeElement === button), true);
            await more.click();
            await page.locator('.extra-tools [data-paddle-toggle]').focus();
            await row.evaluate((node) => { node.style.removeProperty('max-width'); });
            await measure(page);
            assert.equal(await command.isVisible(), true);
            assert.equal(await command.evaluate((button) => document.activeElement === button), true);
            await page.keyboard.press('Escape');
          }
          if (inDock) continue;
          await more.click();
          assert.equal(await toggle(page).count(), 1);
          assert.ok(await page.locator('.extra-tools [data-paddle-toggle]').isVisible());
          await page.keyboard.press('Escape');
          assert.equal(await more.evaluate((button) => document.activeElement === button), true);
        }
      }
    } finally { await context.close(); }
  }
  assert.deepEqual(errors, [], 'cadrage de chaque entrée du sélecteur, palette rangée');
  report.checks.push(`${entries.length} recettes et scènes, cadrage à 320, 390, 650, 721 et 1280 px`);
}

function toggle(page) { return page.locator('[data-paddle-toggle]:visible'); }
// A long recipe label moves Palette into « Autres outils » (C84 framing fix): open it first when needed.
async function pressToggle(page) {
  if (await toggle(page).count() === 0) await page.getByRole('button', { name: 'Autres outils', exact: true }).click();
  await toggle(page).click();
}
function cellCenter(sample, x, y) {
  return [x, y, sample.z].map((q, i) => sample.origin[i] + (q + 0.5) * sample.h);
}
async function readSlice() {
  const c = window.__FLAME_CORE__, s = c.solver, [nx, ny, nz] = s.grid.dims;
  const z = Math.floor(nz / 2), stride = Math.ceil(nx * 8 / 256) * 256 / 2;
  const { DataUtils } = await import('/node_modules/three/build/three.webgpu.js');
  const read = (tex) => c.renderer.backend.copyTextureToBuffer(tex, 0, 0, nx, ny, z);
  const scalars = await read(s.scalars), velocities = await read(s.velocity);
  const heat = [], velocity = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * stride + x * 4;
    heat.push(DataUtils.fromHalfFloat(scalars[i + 1]));
    velocity.push([0, 1, 2].map((axis) => DataUtils.fromHalfFloat(velocities[i + axis])));
  }
  return { heat, velocity, nx, ny, z, h: s.grid.cellSize, origin: s.bounds.min.toArray(), time: s.simulationTime };
}
function ready(page, preset, active) {
  return page.waitForFunction(({ preset, active }) => {
    const core = window.__FLAME_CORE__;
    return core?.isRunning && core.presetId === preset && Boolean(core.paddle) === active
      && document.querySelector('.studio')?.dataset.phase === 'ready';
  }, { preset, active }, { timeout: 90000 });
}
