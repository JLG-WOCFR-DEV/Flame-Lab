/** Visible Chrome smoke + deterministic fields. Readbacks ONLY while stopped. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { movingCoverage, movingDistance, movingVelocity } from '../../src/core/sim/movingObstacle.ts';

const out = process.env.PALETTE_OUT ?? 'output/playwright/C74';
await mkdir(out, { recursive: true });
const release = await acquireCampaignLock('C74 palette');
const report = { errors: [], checks: [], browser: '', fields: [] };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    window.paletteDevices = { created: 0, live: 0 };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args); window.paletteDevices.created++; window.paletteDevices.live++;
      const destroy = device.destroy.bind(device); let destroyed = false;
      device.destroy = () => { if (!destroyed) { destroyed = true; window.paletteDevices.live--; } destroy(); };
      return device;
    };
  });
  const page = await context.newPage();
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(process.env.PALETTE_URL ?? 'http://127.0.0.1:5394/palette.html');
  await page.bringToFront();
  await page.waitForFunction(() => window.__FLAME_CORE__?.ready || !document.querySelector('#status')?.textContent?.includes('Préparation'), null, { timeout: 120000 });
  assert.equal(await page.evaluate(() => !!window.__FLAME_CORE__?.ready), true, await page.locator('#status').innerText());
  report.checks.push('initialisation WebGPU');
  if (process.env.PALETTE_QUALITY === '1') {
    report.quality = [];
    // Reverse the second order to expose shared-machine drift; no FPS gate.
    for (const [run, profiles] of [['forward', ['fluid', 'balanced', 'detailed']], ['reverse', ['detailed', 'balanced', 'fluid']]]) {
      for (const profile of profiles) {
        await page.evaluate(() => {
          const b = window.__FLAME_CORE__; b.stop(); b.reset();
          window.qualityBefore = { solver: b.solver, device: b.renderer.backend.device, time: b.solver.simulationTime, pose: [...b.motion.center] };
        });
        await page.getByLabel('Qualité du rendu').selectOption(profile);
        const state = await page.evaluate(() => {
          const b = window.__FLAME_CORE__, old = window.qualityBefore;
          return { quality: b.quality, solverSame: old.solver === b.solver, deviceSame: old.device === b.renderer.backend.device,
            timeSame: old.time === b.solver.simulationTime, poseSame: JSON.stringify(old.pose) === JSON.stringify(b.motion.center),
            renderScale: b.volume.params.renderScale, raySteps: b.volume.params.raySteps, pixelRatio: b.renderer.getPixelRatio() };
        });
        assert.equal(state.quality, profile);
        assert.ok(state.solverSame && state.deviceSame && state.timeSame && state.poseSame);
        for (let i = 0; i < 4; i++) await page.evaluate(() => window.__FLAME_CORE__.step(30));
        await page.evaluate(() => { const b = window.__FLAME_CORE__; b.volume.resetSequence(); b.render(); });
        if (run === 'forward') await page.screenshot({ path: `${out}/quality-${profile}.png` });
        await page.evaluate(() => window.__FLAME_CORE__.start());
        await page.waitForTimeout(3000);
        const timing = await page.evaluate(() => new Promise(resolve => {
          const times = []; let last = performance.now(); const start = last;
          function tick(now) {
            times.push(now - last); last = now;
            if (now - start < 5000) requestAnimationFrame(tick);
            else {
              times.shift(); times.sort((a, b) => a - b);
              resolve({ frames: times.length, medianMs: times[Math.floor(times.length / 2)], p95Ms: times[Math.floor(times.length * 0.95)] });
            }
          }
          requestAnimationFrame(tick);
        }));
        report.quality.push({ run, profile, ...state, ...timing });
        console.log('quality', run, profile, timing);
      }
    }
    // Switching while paused must not resume or reset the simulation.
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const pausedTime = await page.evaluate(() => window.__FLAME_CORE__.solver.simulationTime);
    await page.getByLabel('Qualité du rendu').selectOption('balanced');
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.solver.simulationTime), pausedTime);
    await page.getByRole('button', { name: 'Reprendre', exact: true }).click();
    await page.evaluate(() => window.__FLAME_CORE__.reset());
    report.checks.push('trois qualités, aller-retour sans reset/device/pose modifiés, changement en pause');
  }
  // Observed cadence on this shared machine only, after startup. Not a GPU timing.
  await page.waitForTimeout(3000);
  report.cadence = await page.evaluate(() => new Promise(resolve => {
    const intervals = []; let previous = performance.now(); const start = previous;
    const tick = now => { intervals.push(now - previous); previous = now;
      if (now - start < 5000) requestAnimationFrame(tick);
      else { intervals.shift(); intervals.sort((a, b) => a - b); resolve({ frames: intervals.length, medianMs: intervals[Math.floor(intervals.length / 2)], p95Ms: intervals[Math.floor(intervals.length * 0.95)] }); }
    }; requestAnimationFrame(tick);
  }));
  await page.evaluate(() => { window.__FLAME_CORE__.stop(); });
  // Seed a settled fire in small batches, preserving browser responsiveness.
  for (let i = 0; i < 12; i++) await page.evaluate(() => { const b = window.__FLAME_CORE__; b.step(30); b.render(); });
  await page.screenshot({ path: `${out}/brasero.png` });
  console.log('ready, screenshot');
  // Native pointer capture on the projected blade; no synthetic dispatchEvent.
  const start = await page.evaluate(() => {
    const b = window.__FLAME_CORE__, p = b.paddle.position.clone().project(b.camera);
    return { x: (p.x + 1) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2, center: [...b.motion.center] };
  });
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.dragging), true, 'pick paddle');
  await page.mouse.move(start.x - 120, start.y - 25, { steps: 12 });
  await page.evaluate(() => { const b = window.__FLAME_CORE__; b.step(60); b.render(); });
  const dragged = await page.evaluate(() => [...window.__FLAME_CORE__.motion.center]);
  assert.ok(Math.hypot(...dragged.map((v, i) => v - start.center[i])) > 0.1);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.controls.enabled), true);
  const again = await page.evaluate(() => { const b = window.__FLAME_CORE__, p = b.paddle.position.clone().project(b.camera); return [(p.x + 1) * innerWidth / 2, (1 - p.y) * innerHeight / 2]; });
  await page.mouse.move(...again); await page.mouse.down(); await page.keyboard.press('Escape'); await page.mouse.up();
  assert.equal(await page.evaluate(() => !window.__FLAME_CORE__.dragging && window.__FLAME_CORE__.controls.enabled), true);
  report.checks.push('glisser réel de la palette, capture et relâchement');
  await page.screenshot({ path: `${out}/palette-drag.png` });
  await page.locator('#angle').fill('30');
  await page.locator('#depth').fill('0.2');
  await page.evaluate(() => { const b = window.__FLAME_CORE__; b.step(90); b.render(); });
  const pose = await page.evaluate(() => ({ angle: window.__FLAME_CORE__.motion.angle, z: window.__FLAME_CORE__.motion.center[2] }));
  assert.ok(Math.abs(pose.angle - Math.PI / 6) < 1e-5 && Math.abs(pose.z - 0.2) < 1e-5);
  report.checks.push('inclinaison et profondeur');
  await page.locator('#stage').focus(); await page.keyboard.press('ArrowLeft');
  const keyboard = await page.evaluate(() => window.__FLAME_CORE__.motion.target[0] < window.__FLAME_CORE__.motion.center[0]);
  assert.equal(keyboard, true); report.checks.push('clavier');

  // Paused clock, reset and real orbit.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const time = await page.evaluate(() => { const b = window.__FLAME_CORE__; b.start(); return b.solver.simulationTime; });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.solver.simulationTime), time);
  await page.getByRole('button', { name: 'Recommencer', exact: true }).click();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.solver.simulationTime), 0);
  const cameraBefore = await page.evaluate(() => window.__FLAME_CORE__.camera.position.toArray());
  await page.mouse.move(200, 350); await page.mouse.down(); await page.mouse.move(300, 370, { steps: 10 }); await page.mouse.up();
  const cameraAfter = await page.evaluate(() => window.__FLAME_CORE__.camera.position.toArray());
  assert.notDeepEqual(cameraBefore, cameraAfter);
  await page.evaluate(() => window.__FLAME_CORE__.stop());
  report.checks.push('pause, reset en pause, orbite');

  // Exact same pose, seed and time with/without wall. Cross-section through the blade.
  const snapshots = [];
  for (const coupled of [true, false]) {
    await page.locator('#coupled').setChecked(coupled);
    await page.evaluate(() => {
      const b = window.__FLAME_CORE__; b.reset(); b.motion.center = [0, 0.72, 0]; b.motion.target = [0, 0.72, 0];
    });
    for (let i = 0; i < 12; i++) await page.evaluate(() => { const b = window.__FLAME_CORE__; b.step(30); b.render(); });
    const sample = await page.evaluate(async () => {
      const b = window.__FLAME_CORE__, s = b.solver, [nx, ny, nz] = s.grid.dims;
      const z = Math.floor(nz / 2), row = Math.ceil(nx * 8 / 256) * 256 / 2;
      const raw = await b.renderer.backend.copyTextureToBuffer(s.scalars, 0, 0, nx, ny, z);
      const velocity = await b.renderer.backend.copyTextureToBuffer(s.velocity, 0, 0, nx, ny, z);
      const { DataUtils } = await import('/node_modules/three/build/three.webgpu.js');
      const scalars = [], speeds = [];
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        for (let c = 0; c < 4; c++) scalars.push(DataUtils.fromHalfFloat(raw[y * row + x * 4 + c]));
        speeds.push(Math.hypot(...[0, 1, 2].map(c => DataUtils.fromHalfFloat(velocity[y * row + x * 4 + c]))));
      }
      return { scalars, speeds, grid: s.grid, origin: s.bounds.min.toArray(), z, body: b.motion };
    });
    assert.ok(sample.scalars.every(Number.isFinite) && sample.speeds.every(Number.isFinite));
    const [nx, ny] = sample.grid.dims, h = sample.grid.cellSize;
    let inside = 0, heatInside = 0, speedInside = 0, heat = 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = x + nx * y;
      heat += sample.scalars[i * 4 + 1];
      const p = [sample.origin[0] + (x + 0.5) * h, sample.origin[1] + (y + 0.5) * h, sample.origin[2] + (sample.z + 0.5) * h];
      if (movingCoverage(sample.body, p, h, true)) {
        inside++; heatInside = Math.max(heatInside, sample.scalars[i * 4 + 1]); speedInside = Math.max(speedInside, sample.speeds[i]);
      }
    }
    assert.ok(inside > 20 && heat > 1, 'blade and actual flame present');
    if (coupled) { assert.equal(heatInside, 0); assert.equal(speedInside, 0); }
    snapshots.push(sample.scalars);
    report.fields.push({ coupled, inside, heatInside, speedInside, heat, peakSpeed: Math.max(...sample.speeds) });
    await page.screenshot({ path: `${out}/${coupled ? 'obstacle' : 'temoin'}.png` });
  }
  assert.ok(report.fields[1].heatInside > 0.01, 'control fire crosses the visual-only blade');
  report.fieldDifference = snapshots[0].reduce((sum, v, i) => sum + Math.abs(v - snapshots[1][i]), 0);
  assert.ok(report.fieldDifference > 1);
  report.checks.push('champs finis, obstacle opaque au fluide, témoin désactivé différent');
  // One moving/rotating boundary step, matched against the independent CPU formulas.
  const wall = await page.evaluate(async () => {
    const b = window.__FLAME_CORE__, s = b.solver, [nx, ny, nz] = s.grid.dims;
    const body = { center: [0, 0.85, 0], halfSize: [0.32, 0.045, 0.22], angle: Math.PI / 6, velocity: [0.4, 0.1, 0.2], angularVelocity: 0.75 };
    s.setMovingObstacle(body); s.step(1 / 60);
    const z = Math.floor(nz / 2), stride = Math.ceil(nx * 8 / 256) * 256 / 2;
    const raw = await b.renderer.backend.copyTextureToBuffer(s.velocity, 0, 0, nx, ny, z);
    const { DataUtils } = await import('/node_modules/three/build/three.webgpu.js');
    const values = [];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) for (let c = 0; c < 3; c++) values.push(DataUtils.fromHalfFloat(raw[y * stride + x * 4 + c]));
    const pressure = s.pressure[0].a;
    const q = await b.renderer.backend.copyTextureToBuffer(pressure, 0, 0, nx, ny, z);
    return { body, values, pressureFinite: Array.from(q).every(Number.isFinite), dims: [nx, ny, nz], h: s.grid.cellSize, origin: s.bounds.min.toArray(), z };
  });
  assert.ok(wall.pressureFinite && wall.values.every(Number.isFinite));
  let matched = 0, maxError = 0;
  for (let y = 0; y < wall.dims[1]; y++) for (let x = 0; x < wall.dims[0]; x++) {
    const p = [wall.origin[0] + (x + 0.5) * wall.h, wall.origin[1] + (y + 0.5) * wall.h, wall.origin[2] + (wall.z + 0.5) * wall.h];
    if (movingDistance(wall.body, p) > -0.005) continue;
    const expected = movingVelocity(wall.body, p), i = (x + wall.dims[0] * y) * 3;
    for (let c = 0; c < 3; c++) maxError = Math.max(maxError, Math.abs(expected[c] - wall.values[i + c]));
    matched++;
  }
  assert.ok(matched > 20 && maxError < 0.001);
  report.movingWall = { matched, maxError, pressureFinite: wall.pressureFinite };
  report.checks.push('vitesse de translation/rotation GPU conforme au miroir CPU');
  await page.evaluate(() => { const b = window.__FLAME_CORE__; b.setCoupled(false); b.step(); b.render(); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__FLAME_CORE__.render());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: `${out}/mobile.png` });
  report.checks.push('mise en page 390 px');
  await page.evaluate(() => { window.__FLAME_CORE__.dispose(); window.__FLAME_CORE__.dispose(); });
  report.devices = await page.evaluate(() => window.paletteDevices);
  assert.deepEqual(report.devices, { created: 1, live: 0 });
  report.checks.push('dispose idempotent');
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  throw error;
} finally {
  await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n');
  await browser?.close(); release();
}
console.log(JSON.stringify(report, null, 2));
