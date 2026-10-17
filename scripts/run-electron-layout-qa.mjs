#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = resolve(rootDir, 'validation-artifacts', 'electron-macos-layout');

async function runtimeReady(window) {
  await window.waitForFunction(() => Boolean(window.__FLAME_LAB_TEST_API__), null, {
    timeout: 15_000,
  });
  await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.waitUntilReady(40_000));
  await window.waitForTimeout(600);
}

async function layoutSnapshot(window) {
  return window.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!(node instanceof HTMLElement)) return null;
      const bounds = node.getBoundingClientRect();
      return {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
        bottom: Math.round(bounds.bottom),
      };
    };
    const root = document.documentElement;
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: root.scrollWidth,
      scrollHeight: root.scrollHeight,
      canScrollX: root.scrollWidth > root.clientWidth,
      canScrollY: root.scrollHeight > root.clientHeight,
      appBar: rect('.workbench-app-bar'),
      qualityMenu: rect('.workbench-app-bar__quality-select'),
      realismMenu: rect('.workbench-app-bar__realism-select'),
      viewport: rect('.viewport-shell'),
      controlPanel: rect('.control-panel'),
      statusStrip: rect('.workbench-status-strip'),
    };
  });
}

await mkdir(artifactDir, { recursive: true });
const validationUserDataDirectory = await mkdtemp(resolve(tmpdir(), 'flame-lab-layout-'));
let electronApp;
try {
  electronApp = await electron.launch({
    args: ['.', '--entry=legacy.html'],
    cwd: rootDir,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: validationUserDataDirectory },
    timeout: 30_000,
  });
  const window = await electronApp.firstWindow({ timeout: 30_000 });
  const unexpectedErrors = [];
  window.on('console', (message) => {
    if (message.type() !== 'error') return;
    unexpectedErrors.push(`console: ${message.text()}`);
    console.error(`[electron:console] ${message.text()}`);
  });
  window.on('pageerror', (error) => {
    unexpectedErrors.push(`pageerror: ${error.message}`);
    console.error(`[electron:pageerror] ${error.message}`);
  });
  await window.waitForURL((url) => url.protocol === 'flame-lab:', { timeout: 15_000 });
  await window.waitForLoadState('domcontentloaded', { timeout: 15_000 });
  console.log(`[electron:layout:qa] ${await window.title()} · ${window.url()}`);
  await window.locator('.app-shell').waitFor({ state: 'visible', timeout: 15_000 });
  await runtimeReady(window);
  const skipTour = window.getByRole('button', { name: 'Passer', exact: true });
  if (await skipTour.isVisible()) await skipTour.click();

  const wide = await layoutSnapshot(window);
  assert.equal(wide.canScrollX, false, 'Wide Electron layout must not scroll horizontally');
  assert.equal(wide.canScrollY, false, 'Wide Electron layout must remain a fixed workbench');
  assert.ok(wide.viewport?.height > 500, 'Wide viewport must remain the dominant surface');
  assert.ok(wide.controlPanel?.width >= 340, 'Wide control panel must remain usable');
  assert.ok(
    (wide.realismMenu?.bottom ?? Number.MAX_SAFE_INTEGER) <= (wide.appBar?.bottom ?? 0),
    'Wide realism menu must remain inside the app bar',
  );
  await window.screenshot({
    path: resolve(artifactDir, 'wide.png'),
    type: 'png',
  });

  const sceneOverlay = window.getByRole('complementary', { name: 'Scène — objets et émetteurs' });
  await sceneOverlay.waitFor({ state: 'visible' });
  await sceneOverlay.getByRole('heading', { name: 'Effets', level: 2 }).waitFor({ state: 'visible' });
  assert.match(await sceneOverlay.innerText(), /1\/8/);
  const objectMenu = sceneOverlay.locator('.volume-layers__object-menu');
  const objectMenuTrigger = objectMenu.getByText('+ Objet', { exact: true });
  await objectMenuTrigger.click();
  assert.equal(await objectMenu.getAttribute('open'), '');
  await objectMenu.getByRole('button', { name: 'Importer GLB / GLTF…' }).waitFor({ state: 'visible' });
  await objectMenu.getByRole('button', { name: 'Cube', exact: true }).waitFor({ state: 'visible' });
  await window.screenshot({
    path: resolve(artifactDir, 'scene-object-menu.png'),
    type: 'png',
  });
  await window.keyboard.press('Escape');
  assert.equal(await objectMenu.getAttribute('open'), null);
  assert.equal(
    await window.evaluate(() => document.activeElement?.textContent?.trim() ?? ''),
    '+ Objet⌄',
  );

  const realismSelect = window.getByRole('combobox', { name: 'Degré de réalisme physique' });
  const realismMenu = window.locator('.workbench-app-bar__realism-select');
  await realismSelect.selectOption('surface-causal-v1');
  assert.equal(await realismSelect.inputValue(), 'surface-causal-v1');
  assert.equal(await realismMenu.getAttribute('data-fallback'), 'true');
  await window.getByText('actif · fallback', { exact: true }).waitFor({ state: 'visible' });
  await window.screenshot({
    path: resolve(artifactDir, 'realism-fallback.png'),
    type: 'png',
  });
  await realismSelect.selectOption('visual-vfx-v1');
  assert.equal(await realismMenu.getAttribute('data-fallback'), 'false');

  const interactionPalette = window.locator('.viewport-interaction-palette');
  await interactionPalette.waitFor({ state: 'visible' });
  const interactionToolbarAria = await interactionPalette
    .locator('.viewport-interaction-palette__tools')
    .ariaSnapshot();
  assert.match(interactionToolbarAria, /toolbar "Interactions avec les objets"/);
  assert.match(interactionToolbarAria, /button "Sélection et caméra"/);
  assert.match(interactionToolbarAria, /button "Eau — Étouffe visuellement — pas une extinction physique"/);
  const waterTool = interactionPalette.locator('[data-tool="water"]');
  await waterTool.click();
  assert.equal(await waterTool.getAttribute('aria-pressed'), 'true');
  await window.locator('.viewport-interaction-palette[data-preparing="false"]').waitFor({
    state: 'visible',
    timeout: 5_000,
  });
  const interactionSurface = window.locator('.viewport-interaction-surface[data-tool="water"]');
  await interactionSurface.waitFor({ state: 'visible' });
  await window.keyboard.down('Alt');
  assert.equal(await interactionSurface.getAttribute('data-camera-override'), 'true');
  assert.equal(await interactionSurface.evaluate((node) => getComputedStyle(node).pointerEvents), 'none');
  await window.keyboard.up('Alt');
  assert.equal(await interactionSurface.getAttribute('data-camera-override'), 'false');
  const interactionBounds = await interactionSurface.boundingBox();
  assert.ok(interactionBounds, 'Interaction surface must expose bounds');
  const cameraBeforeSecondaryDrag = await window.evaluate(
    () => window.__FLAME_LAB_TEST_API__?.getVolumeCameraPose() ?? null,
  );
  assert.ok(cameraBeforeSecondaryDrag, 'Volume camera pose must be observable for secondary-drag QA');
  const secondaryDragStart = {
    x: interactionBounds.x + interactionBounds.width * 0.4,
    y: interactionBounds.y + interactionBounds.height * 0.28,
  };
  assert.equal(await window.evaluate(({ x, y }) => (
    Boolean(document.elementFromPoint(x, y)?.closest('.viewport-interaction-surface'))
  ), secondaryDragStart), true, 'camera gesture must start on the viewport, outside scene overlays');
  await window.mouse.move(
    secondaryDragStart.x,
    secondaryDragStart.y,
  );
  await window.mouse.down({ button: 'right' });
  assert.equal(await interactionSurface.getAttribute('data-camera-override'), 'secondary');
  await window.mouse.move(
    interactionBounds.x + interactionBounds.width * 0.44,
    interactionBounds.y + interactionBounds.height * 0.31,
    { steps: 4 },
  );
  await window.mouse.up({ button: 'right' });
  assert.equal(await interactionSurface.getAttribute('data-camera-override'), 'false');
  const cameraAfterSecondaryDrag = await window.evaluate(
    () => window.__FLAME_LAB_TEST_API__?.getVolumeCameraPose() ?? null,
  );
  assert.ok(cameraAfterSecondaryDrag);
  assert.notDeepEqual(
    cameraAfterSecondaryDrag.target,
    cameraBeforeSecondaryDrag.target,
    'secondary drag must reach the camera controls',
  );
  await window.getByRole('button', { name: 'Cadrage par défaut' }).click();
  await window.waitForTimeout(100);
  await interactionSurface.click({
    position: {
      x: interactionBounds.width * 0.5,
      y: interactionBounds.height * 0.535,
    },
  });
  await interactionPalette.getByText(/L’eau abaisse aussi le carburant local/i).waitFor({
    state: 'visible',
    timeout: 5_000,
  });
  const waterState = await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.getInteractionState());
  assert.ok(waterState?.activeParticles > 0, 'local water gesture must produce droplets');
  await window.waitForTimeout(250);
  await window.screenshot({
    path: resolve(artifactDir, 'interactions-water-particles.png'),
    type: 'png',
  });
  await window.waitForTimeout(650);
  await window.screenshot({
    path: resolve(artifactDir, 'interactions-water.png'),
    type: 'png',
  });
  await window.keyboard.press('Escape');
  assert.equal(
    await interactionPalette.locator('[data-tool="select"]').getAttribute('aria-pressed'),
    'true',
  );
  await window.keyboard.press('i');
  assert.match(
    await window.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
    /Sélection et caméra/,
  );
  await window.keyboard.press('ArrowRight');
  assert.equal(await window.evaluate(() => document.activeElement?.getAttribute('data-tool')), 'ignition');
  await window.keyboard.press('Enter');
  assert.equal(
    await interactionPalette.locator('[data-tool="ignition"]').getAttribute('aria-pressed'),
    'true',
  );
  await window.locator('.viewport-interaction-palette[data-preparing="false"]').waitFor({
    state: 'visible',
    timeout: 5_000,
  });
  assert.equal(await interactionPalette.getByRole('status').count(), 1);
  await window.keyboard.press('Escape');
  await interactionPalette.getByRole('button', { name: 'Régler le rayon et l’intensité' }).click();
  const interactionSettings = interactionPalette.getByRole('group', { name: 'Réglages du geste' });
  await interactionSettings.waitFor({ state: 'visible' });
  const interactionSettingsAria = await interactionSettings.ariaSnapshot();
  assert.match(interactionSettingsAria, /slider "Rayon"/);
  assert.match(interactionSettingsAria, /slider "Intensité"/);
  assert.equal(await interactionSettings.getByRole('slider', { name: /Rayon/ }).count(), 1);
  assert.equal(await interactionSettings.getByRole('slider', { name: /Intensité/ }).count(), 1);
  await window.keyboard.press('Escape');
  await interactionSettings.waitFor({ state: 'detached' });
  assert.equal(
    await window.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
    'Régler le rayon et l’intensité',
  );
  await interactionPalette.locator('[data-tool="liquid-fuel"]').click();
  await interactionPalette.getByRole('button', { name: /Appliquer à Flamme au sol/i }).click();
  await interactionPalette.getByText(/carburant déposé/i).waitFor({ state: 'visible' });
  await window.keyboard.press('Escape');

  await interactionPalette.locator('[data-tool="flamethrower"]').click();
  await window.locator('.viewport-interaction-palette[data-preparing="false"]').waitFor({ state: 'visible' });
  const jetSurface = window.locator('.viewport-interaction-surface[data-tool="flamethrower"]');
  const jetBefore = await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0);
  await interactionPalette.getByText(/maintenez vers le sol/i).waitFor({ state: 'visible' });
  await window.mouse.move(interactionBounds.x + interactionBounds.width * 0.5,
    interactionBounds.y + interactionBounds.height * 0.535);
  await window.mouse.down();
  await window.waitForFunction((before) => (
    (window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0) > before
  ), jetBefore);
  await window.evaluate(() => window.dispatchEvent(new Event('blur')));
  await window.mouse.up();
  await window.evaluate(() => window.dispatchEvent(new Event('focus')));
  await window.waitForTimeout(200);
  const afterCancelledHold = await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0);
  assert.ok(afterCancelledHold > jetBefore, 'a live jet applies on press and keeps already-applied points after blur');
  await jetSurface.click({ position: { x: interactionBounds.width * 0.5, y: interactionBounds.height * 0.535 } });
  await window.waitForFunction((before) => (
    (window.__FLAME_LAB_TEST_API__?.getInteractionState()?.appliedPointCount ?? 0) > before
  ), jetBefore);
  await interactionPalette.getByText(/jet collimaté jusqu’à l’impact/i).waitFor({ state: 'visible' });
  await window.screenshot({ path: resolve(artifactDir, 'interactions-flamethrower.png'), type: 'png' });
  await window.keyboard.press('Escape');

  await interactionPalette.locator('[data-tool="select"]').focus();
  const focusBeforeCommandPalette = await window.evaluate(
    () => document.activeElement?.getAttribute('aria-label') ?? '',
  );
  await window.keyboard.press('Meta+K');
  await window.locator('.command-palette[open]').waitFor({ state: 'visible' });
  await window.keyboard.press('Escape');
  await window.locator('.command-palette').waitFor({ state: 'detached' });
  await window.waitForFunction(
    (expected) => document.activeElement?.getAttribute('aria-label') === expected,
    focusBeforeCommandPalette,
  );

  const helpTrigger = window.getByRole('button', { name: 'Comprendre Flame Lab' });
  await helpTrigger.click();
  const helpDialog = window.getByRole('dialog', { name: 'Comprendre Flame Lab' });
  await helpDialog.waitFor({ state: 'visible' });
  const helpAria = await helpDialog.ariaSnapshot();
  assert.match(helpAria, /heading "Comprendre Flame Lab" \[level=2\]/);
  assert.match(helpAria, /heading "Prendre en main" \[level=3\]/);
  assert.match(helpAria, /heading "Interagir avec les objets" \[level=3\]/);
  assert.match(helpAria, /heading "Pourquoi une vraie flamme bouge" \[level=3\]/);
  await helpDialog.screenshot({
    path: resolve(artifactDir, 'guide-interactions-physics.png'),
    type: 'png',
  });
  await helpDialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await helpDialog.waitFor({ state: 'detached' });
  await window.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Guide — Comprendre Flame Lab',
  );

  const qualitySelect = window.getByRole('combobox', { name: 'Qualité du volume 3D' });
  await qualitySelect.waitFor({ state: 'visible' });
  await qualitySelect.selectOption('balanced');
  assert.equal(await qualitySelect.inputValue(), 'balanced');
  await qualitySelect.selectOption('safe');
  assert.equal(await qualitySelect.inputValue(), 'safe');

  await window.getByRole('tab', { name: 'Qualité. Profil 3D · fichiers' }).click();
  const qualityPolicy = window.locator('.quality-policy-toggle');
  await qualityPolicy.click();
  assert.equal(await qualityPolicy.getAttribute('aria-pressed'), 'true');
  await qualityPolicy.click();
  assert.equal(await qualityPolicy.getAttribute('aria-pressed'), 'false');

  await window.getByRole('tab', { name: 'Sélection. Matière · domaine · collision' }).click();
  const materialInspector = window.locator('.selection-inspector__material');
  const sourceInspector = window.locator('.selection-inspector__source');
  await materialInspector.locator('summary').first().click();
  assert.equal(await materialInspector.getAttribute('open'), '', 'author material is explicitly expandable in Creation');
  await sourceInspector.getByRole('heading', { name: 'Source VFX', level: 3 }).waitFor({ state: 'visible' });
  await window.getByRole('region', { name: 'Inspecteur domaine' }).waitFor({ state: 'visible' });
  await window.getByRole('region', { name: 'Inspecteur collision' }).waitFor({ state: 'visible' });
  await window.getByRole('button', { name: 'Ajuster à l’émetteur sélectionné' }).waitFor({ state: 'visible' });
  const materialPreset = materialInspector.getByRole('combobox', { name: 'Preset' });
  await materialPreset.selectOption('fabric-v1');
  await materialInspector.getByText('Charge 78 % · humidité 8 %', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(await materialInspector.getByRole('slider', { name: 'Charge initiale' }).count(), 1);
  assert.equal(await materialInspector.getByRole('slider', { name: 'Humidité initiale' }).count(), 1);
  assert.equal(await sourceInspector.getByRole('slider', { name: 'Débit' }).count(), 1);
  assert.equal(await sourceInspector.getByRole('slider', { name: 'Température' }).count(), 1);
  assert.equal(await materialInspector.locator('.selection-inspector__advanced').count(), 0);
  const materialState = await window.evaluate(() => {
    const state = window.__FLAME_LAB_TEST_API__?.getState();
    return state?.emitterScene?.emitters?.find(
      (emitter) => emitter.id === state.emitterScene.selectedEmitterId,
    )?.material ?? null;
  });
  assert.equal(materialState?.presetId, 'fabric-v1');
  assert.equal(materialState?.initialFuelLoad, 0.78);
  assert.equal(materialState?.initialMoisture, 0.08);

  await window.getByRole('button', { name: 'Mode Création (L)' }).click();
  await window.locator('.perf-hud').first().waitFor({ state: 'visible' });
  const advancedMaterial = materialInspector.locator('.selection-inspector__advanced');
  await advancedMaterial.waitFor({ state: 'visible' });
  await advancedMaterial.locator('summary').click();
  await materialInspector.getByRole('slider', { name: 'Effet de l’eau' }).waitFor({ state: 'visible' });
  await window.screenshot({
    path: resolve(artifactDir, 'selection-material-inspector.png'),
    type: 'png',
  });
  await window.getByRole('tab', { name: 'Labo. Diagnostics' }).click();
  await window.getByText('Baseline navigateur', { exact: true }).waitFor({ state: 'visible' });
  await window.getByRole('button', { name: 'Mode Labo (L)' }).click();

  const profilerToggle = window.locator(
    'button.workbench-app-bar__action[aria-keyshortcuts="P"]:visible',
  );
  if (await profilerToggle.getAttribute('data-active') === 'true') {
    await profilerToggle.click();
    await window.locator('.workbench-drawer[data-open="true"]').waitFor({ state: 'detached' });
  }
  await profilerToggle.click();
  await window.locator('.workbench-drawer[data-open="true"] .perf-hud').waitFor({ state: 'visible' });
  await profilerToggle.click();

  await electronApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(860, 720, false);
  });
  await window.waitForTimeout(500);
  const splitView = await layoutSnapshot(window);
  assert.equal(splitView.innerWidth, 860, 'Split View QA width must be applied');
  assert.equal(splitView.canScrollX, false, 'Split View layout must not scroll horizontally');
  assert.equal(splitView.canScrollY, true, 'Split View layout must expose the stacked panel by scrolling');
  assert.ok(splitView.viewport?.height >= 360, 'Split View must preserve a usable viewport');
  assert.ok((splitView.qualityMenu?.width ?? 0) > 70, 'Split View must keep Quality visible');
  assert.ok((splitView.realismMenu?.width ?? 0) > 100, 'Split View must keep Realism visible');
  assert.ok(
    (splitView.qualityMenu?.bottom ?? Number.MAX_SAFE_INTEGER) <= (splitView.appBar?.bottom ?? 0),
    'Split View Quality menu must remain inside the app bar',
  );
  assert.ok(
    (splitView.realismMenu?.bottom ?? Number.MAX_SAFE_INTEGER) <= (splitView.appBar?.bottom ?? 0),
    `Split View Realism menu must remain inside the app bar (${splitView.realismMenu?.bottom} > ${splitView.appBar?.bottom})`,
  );
  assert.ok(
    (splitView.controlPanel?.y ?? 0) >= (splitView.viewport?.bottom ?? Number.MAX_SAFE_INTEGER),
    'Split View control panel must stack below the viewport without overlap',
  );
  await window.screenshot({
    path: resolve(artifactDir, 'split-view-top.png'),
    type: 'png',
  });
  await window.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
  await window.waitForTimeout(250);
  await window.screenshot({
    path: resolve(artifactDir, 'split-view-panel.png'),
    type: 'png',
  });

  const health = await window.evaluate(() => window.__FLAME_LAB_TEST_API__?.getRuntimeHealth());
  assert.equal(health?.ready, true, 'Electron runtime must stay ready after resize and dialogs');
  assert.equal(health?.deviceLost, false, 'Electron QA must not lose the GPU device');
  assert.ok(Number(health?.fps ?? 0) > 0, 'Electron QA must keep publishing FPS');
  assert.deepEqual(unexpectedErrors, [], 'Electron QA must not emit renderer errors');

  console.log(JSON.stringify({
    ok: true,
    wide,
    splitView,
    runtime: {
      backend: health?.backend,
      quality: health?.quality,
      fps: health?.fps,
      frameCpuP95Ms: health?.frameCpuP95Ms,
      gpuComputeP95Ms: health?.gpuComputeP95Ms,
      gpuRenderP95Ms: health?.gpuRenderP95Ms,
      bottleneck: health?.bottleneck,
      deviceLost: health?.deviceLost,
    },
    accessibility: {
      interactionToolbar: true,
      namedInteractionSliders: true,
      toolbarKeyboardNavigation: true,
      coalescedStatusRegion: true,
      commandPaletteFocusReturn: true,
      helpHeadingStructure: true,
      helpFocusReturn: true,
      sceneObjectMenuKeyboardClose: true,
      separatedMaterialAndVfxSource: true,
      namedMaterialControls: true,
      flamethrowerGpuGesture: true,
    },
    artifacts: [
      'validation-artifacts/electron-macos-layout/wide.png',
      'validation-artifacts/electron-macos-layout/scene-object-menu.png',
      'validation-artifacts/electron-macos-layout/realism-fallback.png',
      'validation-artifacts/electron-macos-layout/interactions-water-particles.png',
      'validation-artifacts/electron-macos-layout/interactions-water.png',
      'validation-artifacts/electron-macos-layout/interactions-flamethrower.png',
      'validation-artifacts/electron-macos-layout/guide-interactions-physics.png',
      'validation-artifacts/electron-macos-layout/selection-material-inspector.png',
      'validation-artifacts/electron-macos-layout/split-view-top.png',
      'validation-artifacts/electron-macos-layout/split-view-panel.png',
    ],
  }, null, 2));
} finally {
  await electronApp?.close().catch(() => {});
  await rm(validationUserDataDirectory, { recursive: true, force: true });
}
