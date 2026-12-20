import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';

// No server spawned here: start C20 with Portly and its own Vite cache.
const base = process.env.APP_URL ?? 'http://localhost:5240/';
const out = resolve(process.env.APP_ARTIFACT_DIR ?? 'artifacts/refonte/C20');
await mkdir(out, { recursive: true });
const report = { startedAt: new Date().toISOString(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  limits: 'Chromium mobile emulation on a Mac; neither phone GPU performance nor iOS Safari is qualified.', checks: [], captures: [], errors: [] };
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
report.browser = browser.version();
const context = await browser.newContext({ viewport: report.viewport, screen: report.viewport,
  isMobile: true, hasTouch: true, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(120_000);
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
await context.addInitScript(() => {
  window.c20 = { created: 0, live: 0, peak: 0, inputs: [], metrics: [], pointers: [] };
  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await requestDevice.apply(this, args);
    const state = window.c20;
    state.created++; state.live++; state.peak = Math.max(state.peak, state.live);
    const destroy = device.destroy.bind(device);
    let disposed = false;
    device.destroy = () => { if (!disposed) { disposed = true; state.live--; } destroy(); };
    return device;
  };
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    document.addEventListener(name, (event) => {
      if (event.target instanceof HTMLCanvasElement) window.c20.pointers.push({ name, type: event.pointerType, trusted: event.isTrusted });
    }, true);
  }
});
const cdp = await context.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type,
  touchPoints: points.map(([id, x, y]) => ({ id, x, y, radiusX: 4, radiusY: 4, force: 1 })) });
const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
const pose = () => page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
const distance = (p) => Math.hypot(...p.position.map((v, i) => v - p.target[i]));
const capture = async (file) => { await page.screenshot({ path: resolve(out, file), fullPage: true }); report.captures.push(file); };
const pageGeometry = () => page.evaluate(() => ({ width: innerWidth, height: innerHeight,
  scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight,
  x: scrollX, y: scrollY, scale: visualViewport.scale, touchAction: getComputedStyle(document.querySelector('canvas')).touchAction }));
const noOverflow = async () => {
  const geometry = await pageGeometry();
  assert.equal(geometry.width, 390); assert.equal(geometry.height, 844);
  assert.ok(geometry.scrollWidth <= 390 && geometry.scrollHeight <= 844, JSON.stringify(geometry));
  assert.equal(geometry.x, 0); assert.equal(geometry.y, 0); assert.equal(geometry.scale, 1);
  return geometry;
};
const targets = async (selector) => {
  // Controls hidden at this width (display: none) are not targets.
  const boxes = await page.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).map((node) => {
    const r = node.getBoundingClientRect(); return { label: node.textContent.trim(), width: r.width, height: r.height };
  }));
  assert.ok(boxes.length > 0);
  for (const box of boxes) assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
  return boxes;
};

try {
  await page.goto(base); await page.bringToFront(); await ready();
  report.startup = await page.evaluate(() => ({ tier: window.__FLAME_CORE__.gridTier,
    coarse: matchMedia('(pointer: coarse)').matches, screen: { width: screen.width, height: screen.height },
    deviceMemory: navigator.deviceMemory, devices: { created: c20.created, live: c20.live, peak: c20.peak } }));
  assert.equal(report.startup.coarse, true);
  assert.equal(report.startup.tier, 'S');
  if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
  assert.equal(await page.getByRole('combobox', { name: 'Qualité de la grille' }).inputValue(), 'S');
  await page.keyboard.press('Escape');
  assert.equal(report.startup.devices.created, 1); assert.equal(report.startup.devices.peak, 1);
  report.targets = await targets('.tool-dock button, .action-bar button, .recipes-trigger, .settings-trigger, .tier-control select');
  report.geometry = await noOverflow(); assert.equal(report.geometry.touchAction, 'none');
  // The header keeps two rows on a phone, and none of its buttons covers another.
  report.header = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.studio-header a, .studio-header button, .studio-header summary, .recipes-trigger, .cinema-toggle')]
      .filter((node) => node.checkVisibility() && !node.closest('.sound-volume-panel'))
      .map((node) => ({ label: (node.getAttribute('aria-label') ?? node.textContent).trim(), r: node.getBoundingClientRect() }));
    const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1
      && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.label} × ${b.label}`));
    return { count: boxes.length, bottom: Math.max(...boxes.map((b) => b.r.bottom)), overlaps };
  });
  assert.deepEqual(report.header.overlaps, []); assert.ok(report.header.bottom <= 126, JSON.stringify(report.header));
  await capture('mobile-startup-S-390x844.png');
  report.checks.push('Fresh mobile visit starts in S before the sole device is created; targets ≥44×44, no page overflow.');

  // Observe only the public CPU input API and CPU metrics. No GPU fields.
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const setInput = core.setToolInput.bind(core);
    core.setToolInput = (input) => { c20.inputs.push(input ? structuredClone(input) : null); setInput(input); };
    core.onMetrics((m) => {
      c20.metrics.push({ time: m.simulationTime, substeps: m.substeps, fire: m.activity.fire });
      if (c20.metrics.length > 1000) c20.metrics.shift();
    });
  });
  await page.getByRole('button', { name: 'Autres outils', exact: true }).tap();
  await targets('.extra-tools button');
  await page.getByRole('button', { name: /^Explosion/ }).tap();
  await page.evaluate(() => { c20.inputs.length = 0; c20.metrics.length = 0; });
  // No intentional hold; the CPU test covers start/end between simulated steps.
  await touch('touchStart', [[1, 195, 350]]); await touch('touchEnd', []);
  await page.waitForFunction(() => c20.inputs.some((i) => i?.tool === 'explosion' && i.active)
    && c20.inputs.at(-1)?.active === false && c20.metrics.some((m) => m.fire > 1));
  report.explosion = await page.evaluate(() => ({ inputs: c20.inputs, peakActivity: Math.max(...c20.metrics.map((m) => m.fire)) }));
  assert.ok(report.explosion.inputs.filter((i) => i?.active).length === 1, 'one touch press emits one active input');
  await capture('mobile-explosion-touch.png');
  report.checks.push('Trusted short touch tap triggers the visual explosion through public input and simulated CPU activity, then releases.');

  await page.getByRole('button', { name: /^Arrosoir/ }).tap();
  const beforeTool = await pose();
  // C170: water pours only on a drawn surface; the finger lands on the front log, then slides along it.
  const along = (t) => page.evaluate((t) => {
    const core = window.__FLAME_CORE__, rect = core.renderer.domElement.getBoundingClientRect();
    const { a, b } = core.preset.solids[0];
    const v = core.camera.position.clone().set(...a.map((q, i) => q + (b[i] - q) * t)).project(core.camera);
    return [rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height];
  }, t);
  // C170.2: the footprint shows first, the water starts later; a second finger in between cancels.
  // Presses are sent back to back: the delay is timed in the page, not by this script.
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__, setInput = core.setToolInput.bind(core);
    c20.touchPour = { down: 0, ringBefore: false, poured: null, stopped: null };
    addEventListener('pointerdown', (event) => {
      if (!event.isPrimary) return;
      c20.touchPour = { down: performance.now(), ringBefore: false, poured: null, stopped: null };
      setTimeout(() => { c20.touchPour.ringBefore = document.querySelector('.water-aim')?.dataset.state === 'contact' && c20.touchPour.poured === null; });
    }, true);
    core.setToolInput = (input) => {
      const pour = c20.touchPour;
      if (input?.active) pour.poured ??= performance.now() - pour.down;
      else if (pour.poured !== null) pour.stopped ??= performance.now() - pour.down;
      setInput(input);
    };
  });
  const first = await along(0.3), second = await along(0.6);
  await Promise.all([touch('touchStart', [[1, ...first]]), touch('touchStart', [[1, ...first], [2, ...second]])]);
  await page.waitForTimeout(600);
  const cancelled = await page.evaluate(() => c20.touchPour);
  await touch('touchEnd', []);
  assert.equal(cancelled.poured, null, 'a second finger before the water starts cancels the pour');
  await Promise.all([touch('touchStart', [[1, ...first]]), touch('touchEnd', [])]);
  await page.waitForFunction(() => c20.touchPour.stopped !== null);
  const tap = await page.evaluate(() => c20.touchPour);
  assert.ok(tap.stopped - tap.poured >= 200, JSON.stringify(tap));
  await touch('touchStart', [[1, ...first]]);
  await page.waitForFunction(() => c20.inputs.at(-1)?.tool === 'eau' && c20.inputs.at(-1).active);
  const held = await page.evaluate(() => c20.touchPour);
  assert.ok(held.ringBefore && held.poured >= 200, JSON.stringify(held));
  report.touchPour = { cancelled, tap, held };
  report.checks.push('Watering by touch: footprint first, water at least 200 ms later; a second finger cancels, a tap pours briefly and stops.');
  const aim = await page.evaluate(() => c20.inputs.at(-1).point);
  await touch('touchMove', [[1, ...await along(0.7)]]);
  assert.notDeepEqual(await page.evaluate(() => c20.inputs.at(-1).point), aim);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => c20.inputs.at(-1).active), true, 'stationary finger stays held');
  await touch('touchEnd', []);
  assert.equal(await page.evaluate(() => c20.inputs.at(-1).active), false);
  assert.deepEqual(await pose(), beforeTool, 'held tools do not orbit the camera');
  await noOverflow();
  report.checks.push('Held touch tool: down/move/stationary hold/up update world aim without moving the camera.');

  await page.locator('.tool-dock button[aria-controls="extra-tools"]').tap();
  await page.getByRole('button', { name: /^Sans outil/ }).tap();
  const beforeOrbit = await pose();
  await touch('touchStart', [[1, 150, 350]]);
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', [[1, 150 + i * 10, 350 + i * 3]]); await page.waitForTimeout(30);
  }
  await touch('touchEnd', []); await page.waitForTimeout(1000);
  const afterOrbit = await pose();
  assert.ok(Math.hypot(...afterOrbit.position.map((v, i) => v - beforeOrbit.position[i])) > 0.05);
  assert.ok(Math.abs(distance(afterOrbit) / distance(beforeOrbit) - 1) < 0.01);
  await noOverflow();
  await capture('mobile-orbit-one-finger.png');

  const beforePinch = await pose();
  await touch('touchStart', [[1, 150, 360], [2, 240, 360]]);
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', [[1, 150 - i * 7, 360], [2, 240 + i * 7, 360]]); await page.waitForTimeout(30);
  }
  await touch('touchEnd', []); await page.waitForTimeout(500);
  const afterPinch = await pose();
  assert.ok(distance(afterPinch) < distance(beforePinch) * 0.8, 'pinch spreads to dolly toward the scene');
  report.camera = { beforeOrbit, afterOrbit, beforePinch, afterPinch, pinchDistanceRatio: distance(afterPinch) / distance(beforePinch) };
  await noOverflow(); await capture('mobile-pinch-zoom.png');
  report.checks.push('Real OrbitControls: one finger orbits at constant distance, two-finger spread zooms; page scroll and browser scale stay unchanged.');

  const recipes = page.locator('.recipes-trigger');
  const catalogue = page.getByRole('navigation', { name: 'Choisir une recette' });
  await recipes.tap();
  await targets('.preset-bar button, .scene-switch button');
  await catalogue.getByRole('button', { name: 'Torche', exact: true }).tap();
  await ready();
  await recipes.tap();
  const pressed = catalogue.getByRole('button', { pressed: true });
  assert.equal(await pressed.count(), 1);
  assert.equal(await pressed.and(catalogue.getByRole('button', { name: 'Torche', exact: true })).count(), 1);
  await noOverflow();
  await page.getByRole('button', { name: 'Inspecteur', exact: true }).tap();
  await targets('.simple-setting input, .settings-actions button');
  await page.getByRole('button', { name: 'Expert', exact: true }).tap();
  await page.getByRole('group', { name: 'Groupes de paramètres' }).waitFor();
  await targets('.parameter-scroll fieldset:not([hidden]) input, .parameter-groups button, .icon-button, .reset-button');
  await capture('mobile-expert-touch.png');
  await page.getByRole('button', { name: 'Fermer les réglages' }).tap();
  report.checks.push('The touch catalogue selects exactly one recipe; the simple and Expert controls have targets ≥44 px.');
  report.pointers = await page.evaluate(() => c20.pointers);
  assert.ok(report.pointers.some((e) => e.name === 'pointerdown') && report.pointers.some((e) => e.name === 'pointermove')
    && report.pointers.some((e) => e.name === 'pointerup'));
  assert.ok(report.pointers.every((e) => e.type === 'touch' && e.trusted));

  // User tier edit persists. Remove the query so reload tests autosave alone.
  if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
  await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption('M'); await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'M');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(`flame-studio:scene:v1:preset:${window.__FLAME_CORE__.presetId}`)).document.tier), 'M');
  await page.evaluate(() => history.replaceState(null, '', '/'));
  await page.reload(); await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'M');
  // Without any save (C84 keeps one slot per recipe), ?tier=M chooses the starting grid.
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('flame-studio:scene:v1:') || key === 'flame-core:scene:v1') localStorage.removeItem(key); });
  await page.goto(new URL('?tier=M', base).href); await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'M');
  const linked = createSceneDocument('torche', 'M');
  await page.goto(createShareUrl(linked, base)); await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.gridTier), 'M');
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.presetId), 'torche');
  report.checks.push('User-selected M persists and reloads without a tier query; explicit ?tier=M and a shared scene keep M on mobile.');
  report.devices = await page.evaluate(() => ({ created: c20.created, peak: c20.peak, live: c20.live }));
  assert.equal(report.devices.peak, 1);
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.errors.push(error.stack ?? String(error)); process.exitCode = 1;
  await capture('failure.png').catch(() => {});
} finally {
  await touch('touchEnd', []).catch(() => {});
  await context.close(); await browser.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'mobile-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ out, checks: report.checks, errors: report.errors }, null, 2));
