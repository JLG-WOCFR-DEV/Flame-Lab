import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (relative) => readFile(new URL(`../${relative}`, import.meta.url), 'utf8');

const [
  strip,
  types,
  defaults,
  viewport,
  overlay,
  toolbar,
  stage,
  appBar,
  shell,
  build,
  chrome,
  prefs,
  planarPanel,
  planarBridge,
  principal,
  solids,
  onboarding,
] = await Promise.all([
  read('src/components/WorkbenchStatusStrip.tsx'),
  read('src/types.ts'),
  read('src/app-shell/appRuntimeDefaults.ts'),
  read('src/components/FlameViewport.tsx'),
  read('src/components/PlanarViewOverlay.tsx'),
  read('src/components/ViewportToolbar.tsx').then(async (toolbarSource) => [
    toolbarSource,
    await read('src/components/ViewportCaptureWizard.tsx'),
    await read('src/components/ViewportToolbarTools.tsx'),
    await read('src/components/viewportToolbarModel.ts'),
  ].join('\n')),
  read('src/app-shell/AppViewportStage.tsx'),
  read('src/components/WorkbenchAppBar.tsx'),
  read('src/app-shell/AppShell.tsx'),
  read('src/app-shell/buildAppShellProps.ts'),
  read('src/hooks/useWorkbenchChrome.ts'),
  read('src/workbench/workbenchPreferences.ts'),
  read('src/components/PlanarControlPanel.tsx'),
  read('src/components/PlanarDialBridge.tsx'),
  read('src/components/volume-panel/VolumePrincipalCategory.tsx'),
  read('src/components/volume-panel/VolumeSolidsCategory.tsx'),
  read('src/components/WorkbenchOnboarding.tsx'),
]);

// A0 — no hardcoded 768² in the status strip; live MAC from metrics.
assert.doesNotMatch(strip, /'768²'|\"768²\"/);
assert.match(strip, /formatPlanarGrid/);
assert.match(strip, /planar\.gridResolution/);
assert.match(types, /gridResolution\?: number/);
assert.match(types, /viewScale\?: number/);
assert.match(defaults, /gridResolution: 0/);
assert.match(defaults, /viewScale: 1/);
assert.match(viewport, /gridResolution: sim\.resolution/);
assert.match(viewport, /viewScale: viewController\.getZoom\(\)/);

// A1 — 60 Hz in the bar for both backends; speed not in 2D DialKit reset.
assert.match(appBar, /onApplySixtyHzLook && \(/);
assert.doesNotMatch(appBar, /isVolume && onApplySixtyHzLook/);
assert.match(build, /PLANAR_PERFORMANCE_VALUES/);
assert.match(chrome, /look-60hz-planar/);
assert.doesNotMatch(planarPanel, /'simulationSpeed'/);
assert.doesNotMatch(planarBridge, /'simulationSpeed'/);

// Honest 2D copy — densify on by default; rollback strings stay in the off branch.
assert.match(toolbar, /Au focus, MAC 1024/);
assert.match(toolbar, /reset honnête des champs/);
assert.match(toolbar, /crop UV \(grille MAC inchangée\)/);
assert.match(toolbar, /densify est désactivée/);
assert.match(toolbar, /PLANAR_BASE_RESOLUTION/);
assert.doesNotMatch(toolbar, /planarResolutionForRoiScale\(scale\)/);
assert.match(stage, /au focus MAC 1024² \(reset honnête\)/);
assert.match(stage, /crop UV \(grille inchangée\)/);
assert.doesNotMatch(stage, /placement UV densifié/);
void overlay;

// B1 — one viewport toolbar for 2D and 3D.
assert.match(stage, /<ViewportToolbar/);
assert.doesNotMatch(stage, /VolumeCameraOverlay|PlanarViewOverlay/);
assert.match(toolbar, /Capture HQ : seed, pas, PNG/);
assert.match(toolbar, /VOLUME_CAMERA_SHORTCUTS/);

// B4 — 3-click HQ still wizard, user-triggered only.
assert.match(toolbar, /1 \/ 3 · Seed/);
assert.match(toolbar, /2 \/ 3 · Pas/);
assert.match(toolbar, /Exporter PNG/);
assert.match(toolbar, /sanitizeHighQualityCaptureOptions/);
assert.match(toolbar, /captureHighQualityFrame/);
assert.match(viewport, /capturePng/);
assert.doesNotMatch(toolbar, /copyTextureToBuffer|mapAsync|getMappedRange/);

// A2 — 2D Solveur hidden in Création.
assert.match(planarPanel, /audienceMode === 'creation'/);
assert.match(planarPanel, /category\.id !== 'lab'/);
assert.match(planarPanel, /audienceMode === 'lab'/);

// A3 — Création folds domain + file.
assert.match(principal, /audienceMode/);
assert.match(principal, /Domaine et fichier/);

// A4 — Création solids keep fill + slip; lab keeps aperture / CSR copy.
assert.match(solids, /audienceMode: 'creation' \| 'lab'/);
assert.match(solids, /creation \? \(/);
assert.match(solids, /geometric-cutcell/);
assert.match(solids, /Valider ownership CSR/);

// A5 — honesty badges (scale > 1 is cropped; densify on shows reset MAC).
assert.match(strip, /crop UV/);
assert.match(strip, /viewScale > 1.005/);
assert.match(strip, /reset MAC/);
assert.match(strip, /réinitialisés/);
assert.match(strip, /injection/);
assert.match(strip, /cut-cell/);
assert.match(build, /faceApertureRequested: volumeControls\.collisionFaceApertureMode/);

// A6 — one-shot onboarding.
assert.match(prefs, /onboardingDismissed/);
assert.match(onboarding, /Espace = pause/);
assert.match(onboarding, /Créa \/ Labo/);
assert.match(onboarding, /<dialog/);
assert.match(onboarding, /useNativeDialog\(dialogRef, 'modeless'\)/);
assert.doesNotMatch(onboarding, /showModal\s*\(/);
assert.match(shell, /WorkbenchOnboarding/);
assert.match(chrome, /dismissOnboarding/);

// B2 / B5 — emitter home + one-click look A/B.
const camera = await read('src/volume/volumeCamera.ts');
const look = await read('src/components/volume-panel/VolumeLookCategory.tsx');
const engine = await read('src/volume/VolumeFireEngine.ts');
assert.match(camera, /framedOnEmitter/);
assert.match(camera, /setHomeEmitter/);
assert.match(engine, /syncCameraHomeEmitter/);
assert.doesNotMatch(engine, /resetCameraPose[\s\S]{0,400}setFromObject/);
assert.match(look, /look-ab-bar/);
assert.match(look, /lookControlsFromSnapshot/);
assert.match(look, /audienceMode/);
assert.match(look, /Qualité automatique/);
assert.match(look, /sous-pas max/);
assert.match(look, /qualité conservée/);
assert.doesNotMatch(look, /sub≤/);
assert.doesNotMatch(look, /rétention /);

const simulation = await read('src/components/volume-panel/VolumeSimulationCategory.tsx');
const descriptors = await read('src/components/parameterDescriptors.ts');
const volumeBridge = [
  await read('src/components/volumeDialConfig.ts'),
  await read('src/components/VolumeDialBridge.tsx'),
].join('\n');
assert.match(simulation, /audienceMode/);
assert.match(descriptors, /CREATION_HIDES_ADVANCED_PARAMETERS = true/);
assert.match(descriptors, /shouldHideAdvancedForAudience/);
assert.match(volumeBridge, /filterDialTree/);
assert.match(volumeBridge, /shouldHideAdvancedForAudience/);
assert.match(chrome, /look-apply-a/);

const drawer = await read('src/components/WorkbenchProfilerDrawer.tsx');
const journal = await read('src/components/ProfilerJournal.tsx');
const bookmarks = await read('src/workbench/cameraBookmarks.ts');
assert.match(toolbar, /CAMERA_BOOKMARK_IDS/);
assert.match(toolbar, /storeBookmark/);
assert.match(bookmarks, /flame-lab-camera-bookmarks-v1/);
assert.match(engine, /getCameraPose/);
assert.match(engine, /applyCameraPose/);
assert.match(viewport, /setRoi/);
assert.match(drawer, /Journal/);
assert.match(journal, /getRuntimeEvents/);
assert.match(shell, /hideSummary/);
assert.doesNotMatch(stage, /quietChrome \|\| profilerDrawerOpen/);

const legend = await read('src/components/DebugViewLegend.tsx');
const styles = await read('src/styles.css');
assert.match(prefs, /debugLegendVisible/);
assert.match(prefs, /density/);
assert.match(shell, /data-density/);
assert.match(appBar, /onToggleDensity/);
assert.match(appBar, /aria-keyshortcuts="Space"/);
assert.match(appBar, /Réinitialiser la simulation/);
assert.match(legend, /debugViewShortcutHint/);
assert.match(legend, /Légende · /);
assert.match(styles, /data-density='comfortable'/);
assert.match(chrome, /toggle-density/);
assert.match(chrome, /toggle-legend/);

// C2 / C3 — RCAS default Perf + one tone slider (look only).
const quality = await read('src/volume/quality.ts');
const volumeDefaults = await read('src/components/volumeControlConfig.ts');
const workspace = await read('src/hooks/volumeSceneWorkspaceModel.ts');
const tone = await read('src/volume/toneLut.ts');
const renderOps = await read('src/volume/engine/volumeRenderOps.ts');
assert.match(quality, /defaultSharpen: true/);
assert.match(quality, /defaultSharpenAmount: 0.5/);
assert.match(volumeDefaults, /sharpen: true/);
assert.match(volumeDefaults, /toneLut: 0.5/);
assert.match(workspace, /sharpen: profile.defaultSharpen/);
assert.match(look, /Courbe tonale/);
assert.match(look, /Beer–Lambert/);
assert.match(tone, /aces-contrast-lift-v1/);
assert.match(renderOps, /uToneContrast/);
assert.doesNotMatch(renderOps, /Beer–Lambert absorption/);

// B3 — selection inspector carries look-rapide + creation auto-focus.
const inspector = await read('src/components/volume-panel/VolumeSelectionInspector.tsx');
const panel = await read('src/components/VolumeControlPanel.tsx');
assert.match(inspector, /Look rapide/);
assert.match(inspector, /VOLUME_LOOK_PRESETS/);
assert.match(inspector, /fireIntensity/);
assert.match(panel, /seenSelectionId/);
assert.match(panel, /setPanelCategory\('emitters'\)/);

console.log('[workbench-product:behavior] A0–A6 + B + C2/C3 source contracts passed.');
