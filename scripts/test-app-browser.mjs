import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// Start the dedicated worktree server with Portly first. No server is spawned here.
const base = process.env.APP_URL ?? 'http://localhost:5203/';
const out = resolve(process.env.APP_ARTIFACT_DIR ?? 'artifacts/refonte/C3');
await mkdir(out, { recursive: true });
const report = { browser: '', checks: [], errors: [], devices: null, performanceMeasured: false };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
report.browser = browser.version();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', deviceScaleFactor: 1 });
const page = await context.newPage();
page.setDefaultTimeout(120000);
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
await page.addInitScript(() => {
  window.appDeviceCounts = { created: 0, live: 0, peak: 0 };
  window.appSceneWrites = 0;
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (key.startsWith('flame-studio:scene:v1:')) window.appSceneWrites++;
    return write.call(this, key, value);
  };
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await request.apply(this, args);
    const counts = window.appDeviceCounts;
    counts.created += 1;
    counts.live += 1;
    counts.peak = Math.max(counts.peak, counts.live);
    const destroy = device.destroy.bind(device);
    let disposed = false;
    device.destroy = () => { if (!disposed) { disposed = true; counts.live -= 1; } destroy(); };
    return device;
  };
});
const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
const recipeTrigger = page.locator('button[aria-controls="recipes-catalogue"]');
const selectRecipe = async (label) => {
  await recipeTrigger.click();
  await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: label, exact: true }).click();
  await ready();
};
const settings = page.getByRole('button', { name: 'Inspecteur', exact: true });
const expert = page.getByRole('button', { name: 'Expert', exact: true });
const openExpert = async () => { await settings.click(); await expert.click(); };
try {
  await page.goto(`${base}?preset=bois&tier=M`);
  await page.bringToFront();
  await ready();
  assert.equal(await page.locator('canvas').count(), 1);
  report.devices = await page.evaluate(() => window.appDeviceCounts);
  assert.equal(report.devices.peak, 1);
  report.checks.push('StrictMode: one live device and one canvas');
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    window.appEvents = [];
    for (const name of ['stop', 'setPreset', 'setTier', 'start']) {
      const original = core[name].bind(core);
      core[name] = (...args) => { window.appEvents.push(name); return original(...args); };
    }
    const warmup = core.warmup.bind(core);
    core.warmup = async () => { window.appEvents.push('warmup'); await warmup(); window.appEvents.push('warmed'); };
    const setInput = core.setToolInput.bind(core);
    window.appInputs = [];
    core.setToolInput = (input) => { window.appInputs.push(input ? structuredClone(input) : null); return setInput(input); };
  });
  for (const label of ['Bougie', 'Torche', 'Brasier', 'Lance-flammes', 'Fumée', 'Feu de bois']) {
    await page.evaluate(() => { window.appEvents = []; });
    await selectRecipe(label);
    assert.deepEqual(await page.evaluate(() => window.appEvents), ['stop', 'setPreset', 'warmup', 'warmed', 'start']);
    await recipeTrigger.click();
    const pressed = page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { pressed: true });
    assert.equal(await pressed.count(), 1);
    assert.equal(await pressed.and(page.getByRole('button', { name: label, exact: true })).count(), 1);
    await page.keyboard.press('Escape');
  }
  report.checks.push('Six recipes: stop → setPreset → warmup → decor → start once before ready');
  for (const tier of ['S', 'M']) {
    await page.evaluate(() => { window.appEvents = []; });
    if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
    await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption(tier);
    await ready();
    assert.deepEqual(await page.evaluate(() => window.appEvents), ['stop', 'setTier', 'warmup', 'warmed', 'start']);
  }
  report.checks.push('Tiers S/M: stop → setTier → warmup → decor → start once before ready');
  // C170: the watering can only pours on a drawn surface, so it aims at the front log's middle.
  const frontLog = () => page.evaluate(() => {
    const core = window.__FLAME_CORE__, rect = core.renderer.domElement.getBoundingClientRect();
    const solid = core.preset.solids[0];
    const v = core.camera.position.clone().set(...solid.a.map((a, i) => (a + solid.b[i]) / 2)).project(core.camera);
    return { ndc: [v.x, v.y], x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
  });
  const tools = ['none', 'lance', 'souffle', 'eau', 'etincelle', 'explosion', 'gaz'];
  for (let index = 0; index < tools.length; index += 1) {
    await page.locator('canvas').focus();
    await page.keyboard.press(String(index + 1));
    const at = tools[index] === 'eau' ? await frontLog() : { x: 640, y: 390 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + (tools[index] === 'eau' ? 3 : 15), at.y - (tools[index] === 'eau' ? 1 : 10));
    await page.mouse.up();
    const last = await page.evaluate(() => window.appInputs.at(-1));
    if (index === 0) assert.equal(last, null);
    else {
      assert.equal(last.tool, tools[index]);
      assert.equal(last.active, false);
      assert.ok(last.point.every(Number.isFinite) && last.cameraForward.every(Number.isFinite));
    }
  }
  await page.locator('canvas').focus();
  await page.keyboard.press('4');
  {
    // The keyboard aim starts at the centre and moves by 0.05 in NDC: walk it onto the front log.
    const { ndc } = await frontLog();
    for (let i = 0; i < Math.round(Math.abs(ndc[0]) / 0.05); i += 1) await page.keyboard.press(ndc[0] < 0 ? 'ArrowLeft' : 'ArrowRight');
    for (let i = 0; i < Math.round(Math.abs(ndc[1]) / 0.05); i += 1) await page.keyboard.press(ndc[1] < 0 ? 'ArrowDown' : 'ArrowUp');
  }
  await page.keyboard.down('Space');
  assert.equal(await page.evaluate(() => window.appInputs.at(-1).active), true);
  await page.keyboard.up('Space');
  assert.equal(await page.evaluate(() => window.appInputs.at(-1).active), false);
  await page.mouse.move(640, 390);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await page.evaluate(() => window.appInputs.at(-1).active), false);
  await page.mouse.up();
  report.checks.push('Seven shortcuts, world picking, held pointer, release aim, keyboard aiming and Space');
  // Recipe defaults come from the live core, so retuned recipes do not break the reset check.
  const recipeDefaults = await page.evaluate(() => ({ buoyancy: window.__FLAME_CORE__.flow.buoyancy, burnRate: window.__FLAME_CORE__.combustion.burnRate }));
  await openExpert();
  // The C32 drawer chunk loads on demand, including with a fresh worktree cache.
  await page.getByRole('group', { name: 'Groupes de paramètres', exact: true }).waitFor({ state: 'visible' });
  assert.equal(await page.locator('#expert-drawer').evaluate((dialog) => dialog.open), true);
  await page.locator('.expert-performance').filter({ hasText: /\d+ fps · Grille \d+ × \d+ × \d+/ }).waitFor();
  assert.equal(await page.locator('.expert-performance').isVisible(), true);
  await page.getByRole('button', { name: 'Flux', exact: true }).click();
  const buoyancy = page.getByRole('slider', { name: 'Élévation', exact: true });
  await buoyancy.fill('7');
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.flow.buoyancy), 7);
  await page.getByRole('button', { name: 'Rendu', exact: true }).click();
  await page.getByRole('slider', { name: 'Luminosité', exact: true }).fill('3');
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.renderParams.exposure), 3);
  await page.getByRole('button', { name: 'Combustion', exact: true }).click();
  const editedBurnRate = recipeDefaults.burnRate === 30 ? 31 : 30; // Always differs from the default.
  await page.getByRole('slider', { name: 'Vitesse de réaction visuelle', exact: true }).fill(String(editedBurnRate));
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.combustion.burnRate), editedBurnRate);
  await page.screenshot({ path: resolve(out, 'desktop-expert-1280x900.png') });
  await page.getByRole('button', { name: 'Réinitialiser la recette' }).click();
  await ready();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.flow.buoyancy), recipeDefaults.buoyancy);
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.combustion.burnRate), recipeDefaults.burnRate);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#expert-drawer').evaluate((dialog) => dialog.open), false);
  assert.equal(await expert.evaluate((button) => button === document.activeElement), true);
  await page.keyboard.press('Escape');
  report.checks.push('All Expert setters, reset, modal Escape and restored focus');
  await openExpert();
  await page.getByRole('button', { name: 'Combustion', exact: true }).click();
  await page.getByRole('slider', { name: 'Chaleur visuelle', exact: true }).fill('0.55');
  await page.keyboard.press('Escape');
  // C169: choosing a tool prepares the inspector on its Outil tab; Taille lives under Flamme.
  const flamme = async () => {
    const tab = page.getByRole('tab', { name: 'Flamme', exact: true });
    if (await tab.isVisible()) await tab.click();
  };
  await flamme();
  const size = page.getByRole('slider', { name: 'Taille', exact: true });
  assert.equal(await size.getAttribute('aria-valuetext'), 'personnalisé');
  const sizeRect = await size.boundingBox();
  const sizeY = sizeRect.y + sizeRect.height / 2;
  const sceneWrites = () => page.evaluate(() => window.appSceneWrites);
  const beforePreview = await sceneWrites();
  const dragSize = async () => {
    await page.mouse.move(sizeRect.x + sizeRect.width / 2, sizeY);
    await page.mouse.down();
    await page.mouse.move(sizeRect.x + sizeRect.width * 0.9, sizeY, { steps: 9 });
    await page.waitForFunction(() => window.__FLAME_CORE__.combustion.heatRelease > 2);
  };
  await dragSize();
  assert.equal(await sceneWrites(), beforePreview, 'preview does not autosave');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__FLAME_CORE__.combustion.heatRelease), 0.55);
  assert.equal(await sceneWrites(), beforePreview, 'cancel restores the Expert edit without an autosave');
  await settings.click();
  await flamme();
  assert.equal(await size.getAttribute('aria-valuetext'), 'personnalisé');
  await dragSize();
  assert.equal(await sceneWrites(), beforePreview);
  await page.mouse.up();
  assert.equal(await sceneWrites(), beforePreview + 1);
  await size.press('ArrowLeft');
  assert.equal(await sceneWrites(), beforePreview + 2);
  await page.keyboard.press('Escape');
  report.checks.push('Range drag reaches the renderer before release; Escape restores the exact override, release saves once, and the keyboard saves once per step');
  await page.keyboard.press('1');
  await page.screenshot({ path: resolve(out, 'desktop-1280x900.png') });
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const more = page.getByRole('button', { name: 'Autres outils', exact: true });
  await more.click();
  await page.locator('#extra-tools').getByRole('button', { name: /^Gaz/ }).click(); // the digit is hidden on a phone
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('.tool-dock [aria-pressed="true"]').innerText().then((text) => text.includes('Gaz')), true);
  await selectRecipe('Fumée');
  await selectRecipe('Feu de bois');
  await page.keyboard.press('1');
  await page.screenshot({ path: resolve(out, 'mobile-375x812.png') });
  await openExpert();
  const rect = await page.locator('#expert-drawer').boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 375 && rect.y + rect.height <= 812);
  await page.screenshot({ path: resolve(out, 'mobile-expert-375x812.png') });
  report.checks.push('375 px: no page overflow, scrollable recipes, extra tools, Expert within viewport');
  assert.equal(await page.locator('#expert-drawer').evaluate((dialog) => getComputedStyle(dialog).animationName), 'none');
  report.checks.push('Reduced motion: interface animations disabled');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await page.evaluate(() => window.appDeviceCounts.live), 0);
  assert.equal(await page.evaluate(() => Boolean(window.__FLAME_CORE__)), false);
  report.checks.push('pagehide: device disposed and debug reference removed');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  // A stale ready render can survive until React starts the asynchronous restore.
  await page.waitForFunction(() => window.__FLAME_CORE__ && document.querySelector('.studio')?.dataset.phase === 'ready');
  assert.equal(await page.evaluate(() => window.appDeviceCounts.live), 1);
  assert.equal(await page.evaluate(() => window.appDeviceCounts.peak), 1);
  report.checks.push('BFCache pageshow: a single new device, no overlapping lifetime');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  report.devices = await page.evaluate(() => window.appDeviceCounts);
  const unsupportedContext = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    await unsupportedContext.addInitScript(() => { delete Navigator.prototype.gpu; });
    const unsupported = await unsupportedContext.newPage();
    await unsupported.goto(base);
    await unsupported.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'error');
    assert.ok(await unsupported.getByText('WebGPU indisponible dans ce navigateur.', { exact: true }).isVisible());
    await unsupported.getByRole('button', { name: 'Réessayer', exact: true }).click();
    await unsupported.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'error');
    assert.equal(await unsupported.evaluate(() => Boolean(window.__FLAME_CORE__)), false);
    report.checks.push('Missing WebGPU: actionable error and retry without leaking a core');
  } finally { await unsupportedContext.close(); }
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
  await writeFile(resolve(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
