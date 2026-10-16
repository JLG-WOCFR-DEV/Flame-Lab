#!/usr/bin/env node
/**
 * UI interaction campaign for the cold liquid lab. Requires an existing server.
 * Uses real Chrome and native rAF; GPU readback occurs only at named checkpoints.
 *
 * node scripts/liquids/run-liquid-interaction-campaign.mjs --url http://127.0.0.1:5199
 * node scripts/liquids/run-liquid-interaction-campaign.mjs --url http://127.0.0.1:5199 --headless
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const outputDirectory = resolve(argument('out', `validation-artifacts/liquid-interactions-${stamp}`));
const urlText = argument('url');
const headless = process.argv.includes('--headless');
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sourceFiles = [
  'src/liquids/LiquidGpuSolver.ts','src/liquids/LiquidVisualRenderer.ts','src/liquids/shaders/LiquidVisualShaders.ts',
  'src/liquids/shaders/LiquidKernels.ts',
  'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts',
  'src/liquids/scene.ts',
  'src/liquids/commands.ts',
  'src/components/LiquidViewport.tsx',
  'src/components/LiquidLab.tsx',
  'src/liquid-lab.css',
  'src/liquids/liquidBrowserApi.d.ts',
  'scripts/liquids/run-liquid-interaction-campaign.mjs',
];
const config = { grid: [64, 48], heldFrames: 24, stableFrames: 16, radius: [0.005, 0.25], headless };
const report = {
  schema: 'flame-lab-liquid-interaction-campaign-v1',
  startedAt: new Date().toISOString(), url: urlText ?? null, config,
  browser: null, sourceSha256Before: null, sourceSha256After: null,
  checkpoints: [], checks: [], screenshots: [], console: [], pageErrors: [],
  marker: null, resetCancellation: null, ok: false, error: null,
};

function ensure(condition, label, details) {
  report.checks.push({ label, ok: Boolean(condition), details });
  if (!condition) throw new Error(`${label}${details === undefined ? '' : `: ${JSON.stringify(details)}`}`);
}

async function sourceHashes(archive = false) {
  const files = {};
  const combined = createHash('sha256');
  for (const relativePath of sourceFiles) {
    const content = await readFile(join(sourceRoot, relativePath));
    if (archive) {
      const target = join(outputDirectory, 'source-before', relativePath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    const sha256 = createHash('sha256').update(content).digest('hex');
    files[relativePath] = sha256;
    combined.update(relativePath).update('\0').update(content).update('\0');
  }
  return { combined: combined.digest('hex'), files };
}

async function waitNativeFrames(page, count) {
  await page.evaluate(frames => new Promise((resolveFrames, rejectFrames) => {
    if (typeof requestAnimationFrame !== 'function') return rejectFrames(new Error('rAF natif indisponible.'));
    let remaining = frames;
    const next = () => {
      remaining -= 1;
      if (remaining <= 0) resolveFrames();
      else requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }), count);
}

async function waitLiquidReady(page) {
  await page.waitForFunction(() => {
    const api = window.__FLAME_LAB_LIQUID_TEST_API__;
    return api?.getState().ready === true;
  }, null, { timeout: 90_000 });
  await page.evaluate(async () => window.__FLAME_LAB_LIQUID_TEST_API__.waitUntilReady());
}

/** The only GPU readback path in this script. */
async function checkpoint(page, label) {
  const sample = await page.evaluate(async name => {
    const api = window.__FLAME_LAB_LIQUID_TEST_API__;
    if (!api) throw new Error('API liquide absente au checkpoint.');
    const snapshot = await api.diagnostic();
    if (!snapshot) throw new Error('Diagnostic liquide absent.');
    const { width, height, alphaW, alphaF, solid, u, v } = snapshot;
    if (alphaW.length !== width * height || alphaF.length !== width * height || solid.length !== width * height) {
      throw new Error('Dimensions de snapshot incohérentes.');
    }
    let nonFinite = 0;
    let minFraction = Infinity;
    let maxMixture = -Infinity;
    let maxSolidLiquid = 0;
    let solidCells = 0;
    for (let i = 0; i < width * height; i += 1) {
      const water = alphaW[i];
      const fuel = alphaF[i];
      if (!Number.isFinite(water) || !Number.isFinite(fuel)) nonFinite += 1;
      minFraction = Math.min(minFraction, water, fuel);
      maxMixture = Math.max(maxMixture, water + fuel);
      if (solid[i]) { solidCells += 1; maxSolidLiquid = Math.max(maxSolidLiquid, Math.abs(water), Math.abs(fuel)); }
    }
    for (const field of [u, v]) for (const value of field) if (!Number.isFinite(value)) nonFinite += 1;
    const fields = [alphaW, alphaF, u, v];
    const bytes = new Uint8Array(fields.reduce((sum, field) => sum + field.byteLength, 0));
    let offset = 0;
    for (const field of fields) {
      bytes.set(new Uint8Array(field.buffer, field.byteOffset, field.byteLength), offset);
      offset += field.byteLength;
    }
    const fieldSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    return {
      label: name, capturedAt: new Date().toISOString(), width, height,
      time: snapshot.time, steps: snapshot.steps, ledger: snapshot.ledger,
      diagnostics: snapshot.diagnostics, fieldSha256,
      fields: { nonFinite, minFraction, maxMixture, maxSolidLiquid, solidCells },
    };
  }, label);
  report.checkpoints.push(sample);
  ensure(sample.width === 64 && sample.height === 48, `${label}: grille 64 × 48`, [sample.width, sample.height]);
  ensure(Number.isFinite(sample.time) && Number.isInteger(sample.steps) && sample.steps >= 0,
    `${label}: temps et pas finis`, { time: sample.time, steps: sample.steps });
  ensure(sample.fields.nonFinite === 0 && sample.fields.solidCells > 0
    && sample.fields.minFraction >= -1e-6 && sample.fields.maxMixture <= 1 + 1e-6
    && sample.fields.maxSolidLiquid <= 1e-6,
  `${label}: champs bornés et solides secs`, sample.fields);
  ensure(sample.diagnostics.flag === 0 && sample.diagnostics.halt === false,
    `${label}: solveur actif`, sample.diagnostics);
  return sample;
}

function demand(sample) {
  return sample.ledger.requestedWaterM3 + sample.ledger.requestedFuelM3;
}

function samePausedState(before, after, label) {
  ensure(after.steps === before.steps && Math.abs(after.time - before.time) <= 1e-6,
    `${label}: aucun pas en pause`, { before: [before.steps, before.time], after: [after.steps, after.time] });
  ensure(demand(after) === demand(before) && after.fieldSha256 === before.fieldSha256,
    `${label}: aucune dose ni mutation de champ`, { before: demand(before), after: demand(after) });
}

async function screenshot(page, name) {
  const path = join(outputDirectory, name);
  await page.screenshot({ path });
  report.screenshots.push(path);
}

async function worldPoint(page, x, y) {
  return page.locator('canvas.liquid-canvas').evaluate((canvas, point) => {
    const rect = canvas.getBoundingClientRect();
    const aspect = 2 / 1.5;
    const fittedWidth = Math.min(rect.width, rect.height * aspect);
    const fittedHeight = Math.min(rect.height, rect.width / aspect);
    return {
      x: rect.left + (rect.width - fittedWidth) / 2 + point.x / 2 * fittedWidth,
      y: rect.top + (rect.height - fittedHeight) / 2 + (1 - point.y / 1.5) * fittedHeight,
    };
  }, { x, y });
}

async function main() {
  ensure(typeof urlText === 'string' && urlText.length > 0, 'URL serveur --url requise');
  const serverUrl = new URL(urlText);
  ensure(['http:', 'https:'].includes(serverUrl.protocol), 'URL HTTP(S) requise', serverUrl.protocol);
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (error) { throw new Error(`Dépendance playwright absente : ${String(error)}`); }
  const browser = await chromium.launch({
    channel: 'chrome', headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
  });
  let page = null;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on('console', message => {
      if (report.console.length < 120) report.console.push(`[${message.type()}] ${message.text().slice(0, 500)}`);
    });
    page.on('pageerror', error => report.pageErrors.push(String(error?.message ?? error).slice(0, 500)));
    page.on('crash', () => report.pageErrors.push('Renderer process crashed.'));
    await page.goto(serverUrl.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    report.browser = await page.evaluate(() => ({ userAgent: navigator.userAgent,
      webgpuAvailable: Boolean(navigator.gpu), secureContext: window.isSecureContext,
      nativeRafAvailable: typeof requestAnimationFrame === 'function' }));
    report.browser.chromeVersion = browser.version();
    ensure(report.browser.webgpuAvailable && report.browser.secureContext && report.browser.nativeRafAvailable,
      'Chrome WebGPU et rAF disponibles', report.browser);

    // Volume3D must be ready before its scene is captured for the backend switch.
    await page.waitForFunction(() => {
      const state = window.__FLAME_LAB_TEST_API__?.getState();
      return state?.status.phase === 'ready' && state.sceneBusy === false;
    }, null, { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Atelier Liquides expérimentaux' }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__?.getState().backend === 'planar2d');
    await waitLiquidReady(page);
    const panel = page.locator('.liquid-lab__panel');
    const advanced = panel.locator('details.liquid-lab__advanced');
    if (!(await advanced.evaluate((element) => element.open))) await advanced.locator('summary').click();
    await panel.getByLabel('Grille', { exact: true }).selectOption('64');
    await panel.locator('.liquid-lab__grid').getByRole('button', { name: 'Appliquer et réinitialiser', exact: true }).click();
    await waitNativeFrames(page, 2);
    await waitLiquidReady(page);
    const scene = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    ensure(scene.domain.nx === 64 && scene.domain.ny === 48, 'Grille 64 × 48 activée', scene.domain);

    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    await waitNativeFrames(page, 2);
    const initial = await checkpoint(page, 'initial-pause');
    const canvas = page.locator('canvas.liquid-canvas');
    await canvas.focus();
    await page.keyboard.down('Space');
    await waitNativeFrames(page, 6);
    await page.keyboard.up('Space');
    const point = await worldPoint(page, 1, 1.15);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await waitNativeFrames(page, 6);
    await page.mouse.up();
    await waitNativeFrames(page, 2);
    const pausedGestures = await checkpoint(page, 'pause-clavier-pointeur');
    samePausedState(initial, pausedGestures, 'Gestes en pause');

    const beforeStep = pausedGestures;
    await panel.getByRole('button', { name: 'Pas', exact: true }).click();
    await waitNativeFrames(page, 2);
    const afterStep = await checkpoint(page, 'pas-unique');
    ensure(afterStep.steps === beforeStep.steps + 1 && afterStep.time > beforeStep.time
      && afterStep.time - beforeStep.time <= 1 / 120 + 1e-6,
    'Bouton Pas : exactement un sous-pas', { before: [beforeStep.steps, beforeStep.time], after: [afterStep.steps, afterStep.time] });
    ensure(demand(afterStep) === demand(beforeStep), 'Pas isolé sans commande tenue');
    await waitNativeFrames(page, 4);
    const afterStepIdle = await checkpoint(page, 'pas-puis-pause');
    samePausedState(afterStep, afterStepIdle, 'Pause après Pas');

    const marker = page.locator('.liquid-keyboard-target');
    const markerBefore = await marker.boundingBox();
    const labelBefore = await page.locator('.liquid-keyboard-target__label').textContent();
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    const markerAfter = await marker.boundingBox();
    const labelAfter = await page.locator('.liquid-keyboard-target__label').textContent();
    report.marker = { before: markerBefore, after: markerAfter, labelBefore, labelAfter };
    ensure(markerBefore && markerAfter && markerAfter.x > markerBefore.x + 3 && markerAfter.y < markerBefore.y - 3
      && labelBefore !== labelAfter, 'Cible clavier visible et déplacée par les flèches', report.marker);
    await screenshot(page, 'liquid-keyboard-target.png');

    const radius = panel.getByRole('slider', { name: /Rayon de versement/ });
    await radius.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowLeft');
    const minRadius = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().radius);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    const maxRadius = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().radius);
    ensure(minRadius === config.radius[0] && maxRadius === config.radius[1],
      'Rayon borné aux deux extrémités', { minRadius, maxRadius });

    await panel.getByRole('button', { name: 'Reprendre', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === false);
    await canvas.focus();
    await page.keyboard.down('Space');
    await waitNativeFrames(page, config.heldFrames);
    await radius.focus();
    await waitNativeFrames(page, 3);
    const focusSettled = await checkpoint(page, 'focus-perdu-stabilise');
    ensure(demand(focusSettled) > demand(afterStepIdle), 'Versement clavier avant perte de focus',
      { before: demand(afterStepIdle), after: demand(focusSettled) });
    await waitNativeFrames(page, config.stableFrames);
    const focusStable = await checkpoint(page, 'focus-perdu-stable');
    ensure(focusStable.steps > focusSettled.steps && demand(focusStable) === demand(focusSettled),
      'Perte de focus : débit demandé arrêté', { before: demand(focusSettled), after: demand(focusStable) });
    await page.keyboard.up('Space');

    // Keep the native mouse button held across a programmatic focus change.
    // A later pointermove must not restart the dose without a fresh down.
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await waitNativeFrames(page, config.heldFrames);
    await radius.focus();
    await waitNativeFrames(page, 3);
    const blurPointerSettled = await checkpoint(page, 'pointeur-flou-stabilise');
    ensure(demand(blurPointerSettled) > demand(focusStable),
      'Versement pointeur avant perte de focus',
      { before: demand(focusStable), after: demand(blurPointerSettled) });
    await page.mouse.move(point.x + 20, point.y + 10);
    await waitNativeFrames(page, config.stableFrames);
    const blurPointerStable = await checkpoint(page, 'pointeur-flou-mouvement-sans-nouveau-down');
    ensure(blurPointerStable.steps > blurPointerSettled.steps
      && demand(blurPointerStable) === demand(blurPointerSettled),
    'Perte de focus : pointermove sans nouveau down ne reprend pas le versement',
    { before: demand(blurPointerSettled), after: demand(blurPointerStable) });
    await page.mouse.up();

    // Playwright has no hardware pointercancel gesture. Start with its native
    // mouse, then dispatch the cancellation event with the captured pointerId.
    await canvas.evaluate(element => element.addEventListener('pointerdown',
      event => { window.__liquidCampaignPointerId = event.pointerId; }, { once: true }));
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await waitNativeFrames(page, config.heldFrames);
    await canvas.evaluate(element => {
      const pointerId = window.__liquidCampaignPointerId;
      if (!Number.isInteger(pointerId)) throw new Error('pointerId natif non capturé.');
      element.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId }));
      delete window.__liquidCampaignPointerId;
    });
    await waitNativeFrames(page, 3);
    const cancelSettled = await checkpoint(page, 'pointercancel-stabilise');
    ensure(demand(cancelSettled) > demand(blurPointerStable), 'Versement pointeur avant pointercancel',
      { before: demand(blurPointerStable), after: demand(cancelSettled) });
    await waitNativeFrames(page, config.stableFrames);
    const cancelStable = await checkpoint(page, 'pointercancel-stable');
    ensure(cancelStable.steps > cancelSettled.steps && demand(cancelStable) === demand(cancelSettled),
      'pointercancel : débit demandé arrêté', { before: demand(cancelSettled), after: demand(cancelStable) });
    await page.mouse.up();
    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);

    const validScene = structuredClone(scene);
    validScene.name = 'Campagne interactions 64';
    validScene.initial = [{ x: 0.75, y: 0.9, width: 0.25, height: 0.125,
      material: 'water', temperature: 293.15 }];
    const fileInput = panel.getByLabel('Fichier de scène liquide');
    await fileInput.setInputFiles({ name: 'liquid-valid.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(validScene)) });
    await panel.locator('.liquid-lab__import').getByRole('button', { name: 'Appliquer et réinitialiser', exact: true }).click();
    await waitNativeFrames(page, 2);
    await waitLiquidReady(page);
    const importedScene = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    ensure(importedScene.name === validScene.name && importedScene.initial.length === 1,
      'Import logique valide appliqué', importedScene);
    const imported = await checkpoint(page, 'import-valide');
    ensure(imported.ledger.initialWaterM3 > 0 && imported.ledger.presentWaterM3 > 0,
      'Import : stock initial d’eau positif', imported.ledger);
    await screenshot(page, 'liquid-imported-scene.png');

    const invalidScene = { ...validScene, schemaVersion: 999, name: 'Import corrompu' };
    await fileInput.setInputFiles({ name: 'liquid-invalid.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(invalidScene)) });
    await panel.getByRole('status').filter({ hasText: /Format ou modèle liquide non pris en charge/ }).waitFor();
    const afterInvalidScene = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    const invalid = await checkpoint(page, 'import-corrompu-refuse');
    ensure(JSON.stringify(afterInvalidScene) === JSON.stringify(importedScene),
      'Import corrompu : document logique inchangé');
    samePausedState(imported, invalid, 'Import corrompu refusé');

    await panel.getByRole('button', { name: 'Reprendre', exact: true }).click();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await waitNativeFrames(page, config.heldFrames);
    await page.mouse.up();
    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    const beforeReset = await checkpoint(page, 'avant-reset');
    ensure(demand(beforeReset) > 0, 'Dose positive avant reset', demand(beforeReset));
    report.resetCancellation = await page.evaluate(async () => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      const pending = api.step().then(() => ({ resolved: true }), error => ({ resolved: false, message: String(error) }));
      api.reset();
      return pending;
    });
    ensure(report.resetCancellation.resolved === false,
      'Reset annule le pas demandé dans le même tour JS', report.resetCancellation);
    await waitNativeFrames(page, 2);
    await waitLiquidReady(page);
    const resetScene = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    const afterReset = await checkpoint(page, 'apres-reset');
    ensure(JSON.stringify(resetScene) === JSON.stringify(importedScene), 'Reset conserve le document logique');
    ensure(afterReset.steps === 0 && Math.abs(afterReset.time) <= 1e-6
      && Math.abs(demand(afterReset)) <= 1e-10
      && Math.abs(afterReset.ledger.acceptedWaterM3) <= 1e-10
      && Math.abs(afterReset.ledger.presentWaterM3 - imported.ledger.initialWaterM3)
        <= Math.max(1e-8, imported.ledger.initialWaterM3 * 1e-4),
    'Reset remet le stock initial et annule dose/temps/pas',
    { beforeReset: beforeReset.ledger, afterReset: afterReset.ledger, steps: afterReset.steps, time: afterReset.time });
    await screenshot(page, 'liquid-after-reset.png');

    await panel.getByRole('button', { name: 'Carburant dans un bac · 5 mL', exact: true }).click();
    await panel.getByRole('group', { name: 'Scène à appliquer', exact: true }).waitFor();
    const previewScene = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    const beforeExampleApply = await checkpoint(page, 'exemple-apercu');
    ensure(JSON.stringify(previewScene) === JSON.stringify(resetScene)
      && beforeExampleApply.fieldSha256 === afterReset.fieldSha256
      && beforeExampleApply.steps === afterReset.steps,
    'Aperçu exemple ne remplace ni scène ni champs');
    await panel.getByRole('group', { name: 'Scène à appliquer', exact: true })
      .getByRole('button', { name: 'Appliquer et réinitialiser', exact: true }).click();
    await waitNativeFrames(page, 2);
    await waitLiquidReady(page);
    const exampleState = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState());
    const example = await checkpoint(page, 'exemple-applique');
    ensure(exampleState.scene.thermalMode === 'reactive-v1' && exampleState.paused
      && example.steps === 0 && example.time === 0 && demand(example) === 0,
    'Exemple thermique chargé en pause sans temps ni dose');
    ensure(Math.abs(example.ledger.initialFuelM3 - 5e-6) <= 1e-10
      && Math.abs(example.ledger.presentFuelM3 - 5e-6) <= 1e-10,
    'Exemple contient 5 mL de carburant', example.ledger);
    await screenshot(page, 'liquid-finite-fuel-example.png');

    // Explicit test driving stays paused; each command is copied and expires
    // at submission. Readbacks remain at these named checkpoints only.
    const queueChecks = await page.evaluate(async () => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      const outcome = promise => promise.then(() => 'resolved', () => 'rejected');
      const command = { pointerId: 901, tool: 'water', x: 1, y: .35,
        radius: .12, litresPerSecond: .1, ignitionWatts: 0 };
      const first = outcome(api.step([command]));
      const concurrent = outcome(api.step([command]));
      api.cancelStep();
      const invalid = outcome(api.step([{ ...command, x: NaN }]));
      const overCapacity = outcome(api.step(Array.from({ length: 33 }, (_, i) => ({ ...command, pointerId: i }))));
      return { first: await first, concurrent: await concurrent, invalid: await invalid, overCapacity: await overCapacity };
    });
    ensure(Object.values(queueChecks).every(v => v === 'rejected'),
      'Pas explicites : annulation, concurrence, commande invalide et capacité refusées', queueChecks);
    await waitNativeFrames(page, 3);
    const cancelled = await checkpoint(page, 'pas-explicites-annules');
    samePausedState(example, cancelled, 'Annulations explicites');
    await page.evaluate(async () => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      const command = { pointerId: 902, tool: 'water', x: 1, y: .35,
        radius: .12, litresPerSecond: .1, ignitionWatts: 0 };
      const pending = api.step([command]);
      command.tool = 'fuel'; command.litresPerSecond = 5;
      await pending;
    });
    const injected = await checkpoint(page, 'pas-explicite-eau');
    ensure(injected.steps === cancelled.steps + 1 && injected.ledger.requestedWaterM3 > 0
      && injected.ledger.requestedFuelM3 === 0 && injected.ledger.acceptedWaterM3 > 0,
      'Commande du pas copiée et appliquée une seule fois', injected.ledger);
    await page.evaluate(async () => window.__FLAME_LAB_LIQUID_TEST_API__.step());
    const noCommand = await checkpoint(page, 'pas-explicite-sans-commande');
    ensure(noCommand.steps === injected.steps + 1 && demand(noCommand) === demand(injected),
      'Pas suivant sans commande : aucune dose persistante');
    await waitNativeFrames(page, 4);
    const idleExplicit = await checkpoint(page, 'pas-explicite-pause-stable');
    samePausedState(noCommand, idleExplicit, 'Pause après pas explicites');
    const commandReset = await page.evaluate(async () => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      const pending = api.step([{ pointerId: 903, tool: 'water', x: 1, y: .35,
        radius: .12, litresPerSecond: .1, ignitionWatts: 0 }]).then(() => false, () => true);
      api.reset();
      return pending;
    });
    ensure(commandReset, 'Reset annule aussi un pas avec commande');
    await waitNativeFrames(page, 2); await waitLiquidReady(page);
    const resetExplicit = await checkpoint(page, 'pas-explicite-reset');
    ensure(resetExplicit.steps === 0 && resetExplicit.time === 0 && demand(resetExplicit) === 0,
      'Reset ne laisse aucune commande explicite résiduelle');

    ensure(report.pageErrors.length === 0, 'Aucune exception navigateur', report.pageErrors);
    ensure(!report.console.some(line => /(?:WGSL|shader|pipeline|WebGPU|GPUValidationError).*(?:error|fail|invalid)|(?:error|fail|invalid).*(?:WGSL|shader|pipeline|WebGPU)/i.test(line)),
      'Aucune erreur WebGPU/shader', report.console.filter(line => /WGSL|shader|WebGPU/i.test(line)));
    report.ok = true;
  } catch (error) {
    if (page) {
      try { await screenshot(page, 'liquid-interaction-failure.png'); }
      catch { /* A crashed renderer may not provide a screenshot. */ }
    }
    throw error;
  } finally {
    await browser.close().catch(() => undefined);
  }
}

await mkdir(outputDirectory, { recursive: true });
try {
  report.sourceSha256Before = await sourceHashes(true);
  await main();
} catch (error) {
  report.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  process.exitCode = 1;
} finally {
  try {
    report.sourceSha256After = await sourceHashes();
    if (report.sourceSha256Before && report.sourceSha256After.combined !== report.sourceSha256Before.combined) {
      report.checks.push({ label: 'Sources inchangées pendant la campagne', ok: false });
      report.ok = false;
      report.error ??= 'Sources modifiées pendant la campagne.';
      process.exitCode = 1;
    } else if (report.sourceSha256Before) {
      report.checks.push({ label: 'Sources inchangées pendant la campagne', ok: true });
    }
  } catch (error) {
    report.ok = false;
    report.error ??= `SHA final indisponible : ${String(error)}`;
    process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  await writeFile(join(outputDirectory, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[liquid-interaction-campaign] ${report.ok ? 'PASS' : 'FAIL'} · ${join(outputDirectory, 'report.json')}`);
  if (report.error) console.error(report.error);
}
