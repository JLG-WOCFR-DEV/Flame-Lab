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
  qualityOptions,
  hud,
  snapshot,
] = await Promise.all([
  read('src/components/WorkbenchStatusStrip.tsx'),
  read('src/types.ts'),
  read('src/app-shell/appRuntimeDefaults.ts'),
  read('src/components/FlameViewport.tsx'),
  read('src/components/PlanarViewOverlay.tsx'),
  read('src/components/ViewportToolbar.tsx').then(async (toolbarSource) => [
    toolbarSource,
    await read('src/components/ViewportExportMenu.tsx'),
    await read('src/components/ViewportCaptureWizard.tsx'),
    await read('src/components/ViewportToolbarTools.tsx'),
    await read('src/components/ViewportNavCapsule.tsx'),
    await read('src/components/viewportToolbarModel.ts'),
    await read('src/components/useViewportCaptureExport.ts'),
    await read('src/workbench/flipbookWizard.ts'),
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
  read('src/components/volumeQualityOptions.ts'),
  read('src/components/PerformanceHud.tsx'),
  read('src/components/performanceSnapshot.ts'),
]);

// A0 — no hardcoded 768² in the status strip; live MAC from metrics.
assert.doesNotMatch(strip, /'768²'|\"768²\"/);
assert.match(strip, /formatPlanarGrid/);
assert.match(strip, /planar\.gridResolution/);
assert.match(strip, /estimateGpuCostHint/);
assert.match(strip, /costHint\.compactLabel/);
assert.match(strip, /pas un SLA/);
assert.match(shell, /gpuCostControls=\{statusStrip\.gpuCostControls\}/);
assert.match(build, /gpuCostControls: \{/);
assert.match(types, /gridResolution\?: number/);
assert.match(types, /viewScale\?: number/);
assert.match(defaults, /gridResolution: 0/);
assert.match(defaults, /viewScale: 1/);
assert.match(viewport, /gridResolution: sim\.resolution/);
assert.match(viewport, /viewScale: viewController\.getZoom\(\)/);

// A1 — 60 Hz in the bar for both backends; speed not in 2D DialKit reset.
assert.match(appBar, /onApplySixtyHzLook && \(/);
assert.match(appBar, /VOLUME_QUALITY_OPTIONS/);
assert.match(appBar, /VOLUME_REALISM_OPTIONS/);
assert.match(appBar, /aria-label="Degré de réalisme physique"/);
assert.match(appBar, /data-fallback=\{realism\.requested !== realism\.active/);
assert.match(build, /onRealismChange/);
assert.match(build, /realism: volumeWorkspace\.state\.realism/);
assert.doesNotMatch(appBar, /<span>\{isVolume \? '3D' : '2D'\}<\/span>/);
assert.match(appBar, /role="radiogroup"/);
assert.match(appBar, /aria-label="Atelier"/);
assert.match(appBar, /aria-label=\{choice\.accessibleName\}/);
assert.match(appBar, /Atelier Flamme 2D|accessibleName/);
assert.doesNotMatch(appBar, /Backend Planar 2D/);
assert.doesNotMatch(appBar, /Backend Volume 3D/);
assert.doesNotMatch(stage, /liquid-mode-switch/);
assert.doesNotMatch(stage, /Mode du laboratoire 2D/);
assert.match(chrome, /Atelier Liquides expérimentaux|WORKSHOP_CHOICES/);
assert.match(chrome, /actions\.changeBackend\('planar2d'\)/);
assert.match(chrome, /actions\.changeBackend\('volume3d'\)/);
assert.doesNotMatch(chrome, /Basculer Planar 2D/);
assert.doesNotMatch(chrome, /Basculer Volume 3D/);
assert.match(build, /onSelectWorkshop: workbench\.selectWorkshop/);
const workshopTransition = await read('src/app-shell/workshopTransition.ts');
assert.match(workshopTransition, /Atelier Flamme 2D/);
assert.match(workshopTransition, /Atelier Volume 3D/);
assert.match(workshopTransition, /Atelier Liquides expérimentaux/);
assert.match(workshopTransition, /Les champs GPU du volume ne sont pas dans l’instantané et redémarrent au retour/);
assert.match(workshopTransition, /La scène liquide logique est conservée/);
assert.match(workshopTransition, /Le viewport flamme 2D ne conserve pas de document de champs/);
assert.match(qualityOptions, /id: 'low'/);
assert.match(qualityOptions, /label: 'Économe'/);
assert.match(qualityOptions, /label: 'Fluide'/);
assert.match(qualityOptions, /label: 'Équilibré'/);
assert.match(qualityOptions, /label: 'Détaillé'/);
assert.match(qualityOptions, /label: 'Cinéma'/);
assert.doesNotMatch(appBar, /label: 'Perf'/);
assert.doesNotMatch(appBar, /workbench-app-bar__label">Perf</);
assert.doesNotMatch(appBar, /isVolume && onApplySixtyHzLook/);
assert.match(build, /PLANAR_PERFORMANCE_VALUES/);
assert.match(chrome, /look-60hz-planar/);
assert.doesNotMatch(planarPanel, /'simulationSpeed'/);
assert.doesNotMatch(planarBridge, /'simulationSpeed'/);
assert.doesNotMatch(planarPanel, /Performance 2D/);
assert.doesNotMatch(planarPanel, /Vider le champ/);
assert.match(planarPanel, /aria-label="Presets scène"/);
assert.match(appBar, /Réinitialiser la simulation/);
assert.match(appBar, /aria-label="Appliquer le preset 60 Hz"/);
assert.match(appBar, /aria-label="Guide — Comprendre Flame Lab"/);
assert.match(appBar, /aria-label=\{paused \? 'Play — Reprendre \(Espace\)' : 'Pause \(Espace\)'\}/);

// Honest 2D copy — densify on by default; rollback strings stay in the off branch.
assert.match(toolbar, /Au focus, MAC 1024/);
assert.match(toolbar, /reset honnête des champs/);
assert.match(toolbar, /crop UV \(grille MAC inchangée\)/);
assert.match(toolbar, /densify est désactivée/);
assert.match(toolbar, /PLANAR_BASE_RESOLUTION/);
assert.doesNotMatch(toolbar, /planarResolutionForRoiScale\(scale\)/);
assert.match(toolbar, /au focus, MAC 1024²|Au focus, MAC 1024/);
assert.match(toolbar, /crop UV \(grille MAC inchangée\)/);
assert.doesNotMatch(stage, /placement UV densifié/);
void overlay;

// B1 — one viewport toolbar for 2D and 3D.
assert.match(stage, /<ViewportToolbar/);
assert.match(stage, /lazy\(async \(\) =>[\s\S]*PerformanceHud/);
assert.match(stage, /sceneHistory=/);
assert.match(stage, /prepareInteractiveMaterials/);
assert.match(stage, /interactionPreparing/);
assert.doesNotMatch(stage, /VolumeCameraOverlay|PlanarViewOverlay/);
assert.match(toolbar, /Choisir une sortie/);
assert.match(toolbar, /Scène portable/);
assert.match(toolbar, /Image PNG/);
assert.match(toolbar, /Flipbook/);
assert.match(toolbar, /VOLUME_CAMERA_SHORTCUTS/);
assert.match(toolbar, /viewport-nav-capsule/);
assert.match(toolbar, /Annuler \(⌘Z\)/);
assert.doesNotMatch(appBar, /Annuler \(Commande Z\)/);
assert.match(principal, /pilule en bas du viewport/);

// B4 — 3-click HQ still wizard, user-triggered only.
assert.match(toolbar, /1 \/ 3 · Seed/);
assert.match(toolbar, /2 \/ 3 · Pas/);
assert.match(toolbar, /3 \/ 3 · Image/);
assert.match(toolbar, /Cadrage d’export/);
assert.match(toolbar, /décors gardent leur opacité/);
assert.match(toolbar, /Exporter PNG/);
assert.match(toolbar, /sanitizeHighQualityCaptureOptions/);
assert.match(toolbar, /captureHighQualityFrame/);
assert.match(toolbar, /Animation/);
assert.match(await readFile(new URL('../src/volume/deterministicBake.ts', import.meta.url), 'utf8'), /deterministic-png-alpha-flipbook-v1/);
assert.match(toolbar, /Sortie animée/);
assert.match(toolbar, /Séquence PNG \(ZIP\)/);
assert.match(toolbar, /downloadDeterministicFlipbook/);
assert.match(toolbar, /OPEN_FLIPBOOK_WIZARD_EVENT/);
assert.match(toolbar, /Fond transparent estimé depuis un rendu sur noir/);
assert.match(chrome, /Exporter un flipbook/);
assert.match(chrome, /id: 'export-flipbook'/);
assert.match(toolbar, /aria-label=\{isVolume \? 'Exporter' : 'Exporter PNG'\}/);
assert.match(toolbar, /Scène portable/);
assert.match(toolbar, /Image PNG/);
assert.match(toolbar, /Reprendre le travail · \.flame-scene/);
assert.match(toolbar, /fond est transparent/);
assert.match(stage, /exportSceneBundle\(false\)/);
assert.match(viewport, /capturePng/);
assert.match(stage, /<div className="visually-hidden" role="status" aria-live="polite">\s*\{status\.phase === 'ready' \? status\.message : ''\}\s*<\/div>/);
assert.match(stage, /hidden=\{status\.phase === 'ready'\}/);
assert.doesNotMatch(strip, /aria-live="(?:polite|assertive)"|role="status"/);
assert.doesNotMatch(hud, /aria-live="(?:polite|assertive)"|role="status"/);
assert.doesNotMatch(toolbar, /copyTextureToBuffer|mapAsync|getMappedRange/);

// A2 — 2D Solveur hidden in Création.
assert.match(planarPanel, /audienceMode === 'creation'/);
assert.match(planarPanel, /category\.id !== 'lab'/);
assert.match(planarPanel, /audienceMode === 'lab'/);
assert.doesNotMatch(stage, /MAC 768²/);
assert.match(stage, /formatPlanarMacLabel\(metrics\.gridResolution\)/);
assert.doesNotMatch(hud, /gridLabel: '768×768'/);
assert.match(hud, /formatPlanarGridLabel\(planarMetrics\?\.gridResolution\)/);
assert.doesNotMatch(snapshot, /\[768, 768, 1\]/);
assert.match(snapshot, /planarGridFromResolution\(pm\?\.gridResolution\)/);

// A3 — Création : fichier dans Qualité ; domaine + collision dans Sélection.
assert.match(principal, /audienceMode/);
assert.match(principal, /title="Fichier"/);
assert.doesNotMatch(principal, /Domaine et fichier/);
assert.match(principal, /VolumeDomainInspector/);
assert.match(principal, /variant="full"/);
assert.match(principal, /applyBudgetTriad\(0\)/);
assert.match(principal, /applyBudgetTriad\(1\)/);
assert.match(principal, /!creation && \(/);
assert.doesNotMatch(principal, /Limites du volume/);
assert.match(await read('src/components/PanelChrome.tsx'), /aria-orientation="vertical"/);
assert.match(await read('src/components/VolumeControlPanel.tsx'), /panel-shell__main/);
assert.match(await read('src/components/PlanarControlPanel.tsx'), /panel-shell__main/);
assert.match(await read('src/components/VolumeControlPanel.tsx'), /panelCategory === 'principal'/);
assert.match(await read('src/components/PlanarControlPanel.tsx'), /visibleCategory === 'principal'/);
assert.doesNotMatch(await read('src/components/VolumeControlPanel.tsx'), /3D · \{audienceMode/);
assert.match(await read('src/app-shell/AppViewportStage.tsx'), /data-quiet=\{status.phase === 'ready'/);
assert.match(await read('src/components/CommandPalette.tsx'), /command-palette__group/);
const view = await read('src/components/volume-panel/VolumeViewCategory.tsx');
const categories = await read('src/components/panelCategories.ts');
assert.match(view, /Fond du viewport|ViewportAppearanceControls/);
assert.match(view, /Limites du volume/);
assert.match(view, /Axes monde/);
assert.match(view, /showWorldAxes/);
assert.match(view, /cameraFollowAnchor/);
assert.match(view, /Sommet du panache/);
assert.match(categories, /id: 'view'/);
assert.match(categories, /label: 'Qualité'/);
const volumePanel = await read('src/components/VolumeControlPanel.tsx');
assert.match(volumePanel, /panel-quality-switcher/);
assert.match(volumePanel, /Qualité 3D/);
assert.match(volumePanel, /<select/);
assert.match(volumePanel, /onQualityChange\(next\.id\)/);
assert.match(volumePanel, /réglage dans la barre/);
assert.match(volumePanel, /option\?\.label \?\? profile\.label/);
assert.match(volumePanel, /audienceMode === 'creation'/);

// A4 — Création solids: essentials on Sélection; Solides keeps status. Lab keeps aperture / CSR.
assert.match(solids, /audienceMode\?: 'creation' \| 'lab'/);
assert.match(solids, /onglet Sélection/);
assert.match(solids, /réglage dans Sélection/);
assert.match(solids, /geometric-cutcell/);
assert.match(solids, /Valider ownership CSR/);
assert.match(solids, /Dernière campagne de mouvement rigide/);
assert.match(solids, /historyOnly/);
assert.match(solids, /résultats historiques/);

// A5 — honesty badges (scale > 1 is cropped; densify on shows reset MAC).
assert.match(strip, /crop UV/);
assert.match(strip, /viewScale > 1.005/);
assert.match(strip, /reset MAC/);
assert.match(strip, /réinitialisés/);
assert.match(strip, /injection/);
assert.match(strip, /cut-cell/);
assert.match(strip, /actif · fallback/);
assert.match(build, /faceApertureRequested: volumeControls\.collisionFaceApertureMode/);
assert.match(strip, /workbench-status-strip__gpu/);
assert.match(strip, /Mesures GPU/);
assert.match(strip, /audienceMode === 'creation'/);
assert.match(strip, /event.code === 'Space'/);
assert.match(strip, /gpuSummaryRef\.current\?\.focus\(\)/);
assert.doesNotMatch(strip, /\brole="menu"/);
assert.match(shell, /audienceMode=\{appBar\.audienceMode\}/);
assert.match(volumePanel, /\{!creation && \(\s*<span className="panel-quality-switcher__metrics"/);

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
assert.match(look, /Comparer les images A \/ B|Comparer les images A\/B/);
assert.match(look, /nextLookAbSlot/);
assert.match(chrome, /look-toggle-ab/);
assert.match(look, /applyLookSnapshot/);
assert.match(look, /volumeShadows/);
assert.match(look, /Auto · profil/);
assert.match(engine, /applyVolumeShadowCasting/);
assert.match(engine, /resolveVolumeShadowsEnabled/);
assert.match(look, /audienceMode/);
assert.match(look, /Qualité automatique/);
assert.match(look, /sous-pas max/);
assert.match(look, /qualité conservée/);
assert.doesNotMatch(look, /creation \? \(\s*<HybridRuntimeNotice/);
assert.match(strip, /adaptiveRayActive/);
assert.match(strip, /effectiveRaySteps/);
assert.match(strip, /→\$\{Math\.round\(requestedRay\)\}/);
assert.match(strip, /simPct < 100 \? 'approx'/);
assert.match(look, /data-look-quality="raymarch"/);
assert.match(look, /data-look-quality="resolution"/);
assert.match(look, /data-look-quality="denoise"/);
assert.match(look, /look-quality-more/);
assert.match(look, /Paliers manuels/);
assert.doesNotMatch(look, /!creation && \(\s*<div className="preset-row preset-row--four preset-row--raymarch"/);
assert.doesNotMatch(look, /sub≤/);
assert.doesNotMatch(look, /rétention /);

const simulation = await read('src/components/volume-panel/VolumeSimulationCategory.tsx');
const descriptors = await read('src/components/parameterDescriptors.ts');
const volumeBridge = [
  await read('src/components/volumeDialConfig.ts'),
  await read('src/components/VolumeDialBridge.tsx'),
].join('\n');
assert.match(simulation, /audienceMode/);
assert.match(simulation, /Débit, densité et chaleur : Source VFX/);
assert.doesNotMatch(simulation, /Fluide et émission/);
assert.doesNotMatch(simulation, /dialkit-control-card__header/);
assert.match(volumeBridge, /'émission'/);
assert.match(volumeBridge, /'smokeDensity'/);
assert.match(categories, /icon: 'eye'/);
assert.match(categories, /icon: 'wind'/);
assert.match(categories, /icon: 'spark'/);
assert.doesNotMatch(categories, /icon: 'backdrop'/);
assert.doesNotMatch(categories, /icon: 'plume'/);
assert.match(descriptors, /CREATION_HIDES_ADVANCED_PARAMETERS = true/);
assert.match(descriptors, /shouldHideAdvancedForAudience/);
assert.match(volumeBridge, /filterDialTree/);
assert.match(volumeBridge, /shouldHideAdvancedForAudience/);
assert.match(planarBridge, /shouldHideAdvancedForAudience/);
assert.match(planarBridge, /filterPlanarDialConfig/);
assert.match(planarBridge, /audienceMode = 'lab'/);
assert.match(planarPanel, /const creation = audienceMode === 'creation'/);
assert.match(planarPanel, /!creation && \(/);
assert.match(planarPanel, /obstacleRoundness/);
assert.match(planarPanel, /Vue diagnostic/);
assert.match(planarPanel, /audienceMode === 'lab' && \(/);
assert.match(descriptors, /id: 'burnRate'[\s\S]*advanced: true/);
assert.match(chrome, /look-apply-a/);

const drawer = await read('src/components/WorkbenchProfilerDrawer.tsx');
const journal = await read('src/components/ProfilerJournal.tsx');
const bookmarks = await read('src/workbench/cameraBookmarks.ts');
assert.match(toolbar, /CAMERA_BOOKMARK_IDS/);
assert.match(toolbar, /viewport-camera-overlay__marks/);
assert.match(toolbar, /data-expanded=\{wizardOpen/);
assert.match(toolbar, /useCameraBookmarkHotkeys/);
assert.match(toolbar, /Vue \$\{id\.toUpperCase\(\)\} mémorisée/);
assert.match(bookmarks, /flame-lab-camera-bookmarks-v1/);
assert.match(engine, /getCameraPose/);
assert.match(engine, /applyCameraPose/);
assert.match(viewport, /setRoi/);
assert.match(drawer, /Journal/);
assert.match(journal, /getRuntimeEvents/);
assert.match(shell, /hideSummary/);
assert.match(shell, /lazy\(async \(\) =>[\s\S]*PerformanceHud/);
assert.match(shell, /Chargement du profiler/);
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
assert.match(styles, /\.workbench-status-strip__gpu-panel/);
assert.match(styles, /\.control-note \{[^}]*var\(--fl-text-muted\)/);
assert.match(styles, /\.control-note\[data-tone='ok'\]/);
assert.doesNotMatch(styles, /\.control-note \{[^}]*rgba\(244,244,245,0\.4\)/);
assert.match(styles, /\.workbench-app-bar__realism-select/);
assert.doesNotMatch(
  styles,
  /\.workbench-app-bar__cluster--center \.workbench-app-bar__(?:quality|realism)-select \{ display: none; \}/,
  'les menus Qualité et Réalisme doivent rester visibles dans la barre compacte',
);
assert.match(chrome, /toggle-density/);
assert.match(chrome, /toggle-legend/);

// C2 / C3 — RCAS default Perf + one tone slider (look only).
const quality = await read('src/volume/quality.ts');
const volumeDefaults = await read('src/components/volumeControlConfig.ts');
const workspace = await read('src/hooks/volumeSceneWorkspaceModel.ts');
const tone = await read('src/volume/toneLut.ts');
const renderOps = await read('src/volume/engine/volumeRenderOps.ts');
assert.match(quality, /defaultSharpen: false/);
assert.match(quality, /defaultSharpenAmount: 0.5/);
assert.match(volumeDefaults, /sharpen: false/);
assert.match(volumeDefaults, /toneLut: 0.5/);
assert.match(workspace, /sharpen: profile.defaultSharpen/);
assert.match(look, /Courbe tonale/);
assert.match(look, /N’altère ni l’émission ni l’absorption volumétrique/);
assert.match(tone, /aces-contrast-lift-v1/);
assert.match(renderOps, /uToneContrast/);
assert.match(renderOps, /prefersReducedMotion/);
assert.match(renderOps, /temporalActive = Boolean\(controls.temporalDenoise\) && !reducedMotion/);
assert.match(engine, /syncOrbitDampingToMotionPreference/);
assert.match(engine, /Number.POSITIVE_INFINITY : followOrbitResponsiveness/);
assert.doesNotMatch(renderOps, /Beer–Lambert absorption/);

// B3 — selection inspector lives only on the Sélection tab.
const inspector = await read('src/components/volume-panel/VolumeSelectionInspector.tsx');
const panel = await read('src/components/VolumeControlPanel.tsx');
assert.match(panel, /loadVolumeLabCategory/);
assert.match(panel, /lazy\(async \(\) =>/);
assert.match(panel, /Chargement des outils Labo/);
assert.match(principal, /quality-policy-toggle/);
assert.match(principal, /Activer la qualité adaptative selon les timings GPU/);
assert.doesNotMatch(inspector, /Look rapide|VOLUME_LOOK_PRESETS|fireIntensity/);
assert.match(look, /VOLUME_LOOK_PRESETS/);
assert.match(inspector, />Matière</);
assert.match(inspector, /key=\{audienceMode\}/);
assert.match(inspector, /open=\{audienceMode === 'lab' \? true : undefined\}/);
assert.match(inspector, />Source VFX</);
assert.match(inspector, /SURFACE_MATERIAL_PRESETS/);
assert.match(inspector, /Charge initiale/);
assert.match(inspector, /Humidité initiale/);
assert.match(inspector, /Réponse au feu · avancé/);
assert.match(inspector, /Configuration sauvegardée, non simulée/);
assert.match(inspector, /surfaceMaterialAllowsCombustibleSolid/);
assert.match(inspector, /disabled={!combustibleSolid}/);
assert.match(inspector, /Passez à/);
assert.match(inspector, /Personnalisé/);
assert.match(inspector, /film liquide déposé/);
assert.match(panel, /VolumeDomainInspector/);
assert.match(panel, /VolumeSolidsInspector/);
assert.match(panel, /variant="compact"/);
const domainInspector = await read('src/components/volume-panel/VolumeDomainInspector.tsx');
const solidsInspector = await read('src/components/volume-panel/VolumeSolidsInspector.tsx');
assert.match(domainInspector, /variant === 'compact'/);
assert.match(domainInspector, /Ajuster à l’émetteur sélectionné/);
assert.match(domainInspector, /Centre X/);
assert.match(solidsInspector, /Activer le champ solide/);
assert.match(solidsInspector, /selected-emitter/);
assert.match(solidsInspector, /selected-rigid/);
assert.match(solidsInspector, /Glissement tangentiel/);
assert.match(solidsInspector, /Remplissage/);
assert.match(categories, /Matière · domaine · collision/);
assert.match(categories, /Profil 3D · fichiers/);
assert.match(panel, /seenSelectionId/);
assert.match(panel, /setPanelCategory\('emitters'\)/);
assert.match(panel, /visibleCategory === 'emitters' && \(/);
const emittersCategory = await read('src/components/volume-panel/VolumeEmittersCategory.tsx');
assert.match(emittersCategory, /Mouvement et sampling/);
assert.match(emittersCategory, /audienceMode === 'creation'/);
assert.match(emittersCategory, /!creation && \(/);
assert.match(emittersCategory, /Débit par unité d’aire/);
assert.match(emittersCategory, /resetMotionAndSampling/);
assert.match(emittersCategory, /sont dans Source VFX/);
assert.match(emittersCategory, /Timeline d’allumage/);
assert.match(emittersCategory, /defaultOpen=\{!creation\}/);
assert.match(emittersCategory, /key=\{props\.audienceMode \?\? 'creation'\}/);
assert.match(inspector, />Source VFX</);
assert.match(inspector, /label="Débit"/);
const layers = await read('src/components/volume-panel/VolumeEmitterLayers.tsx');
const viewportStage = await read('src/app-shell/AppViewportStage.tsx');
assert.match(layers, /Scène/);
assert.match(layers, /\+ Flamme/);
assert.match(layers, /\+ Objet/);
assert.match(layers, /volume-layers__more/);
assert.match(layers, /Théière test/);
assert.match(layers, /<h2>Bibliothèque<\/h2>/);
assert.match(layers, /data-tip="Afficher la bibliothèque"/);
assert.match(layers, /VolumeLibraryPanel/);
const libraryPanel = await read('src/components/volume-panel/VolumeLibraryPanel.tsx');
assert.match(libraryPanel, /VolumeEffectLibrary/);
assert.match(libraryPanel, /VolumeSceneLibrary/);
assert.match(libraryPanel, /Type de bibliothèque/);
assert.match(layers, /onApplyEffect/);
assert.match(layers, /Choisissez un effet/);
assert.match(viewportStage, /<VolumeEmitterLayers/);
assert.match(viewportStage, /onApplyEffect=\{\(controls\) => actions.applyPreset\(controls\)\}/);
const effectLibrary = await read('src/workbench/effectLibrary.ts');
const effectLibraryUi = await read('src/components/volume-panel/VolumeEffectLibrary.tsx');
assert.match(effectLibrary, /filterEffectLibrary/);
assert.match(effectLibrary, /resolveEffectLibraryControls/);
assert.match(effectLibrary, /effect-library-preview-v2/);
assert.doesNotMatch(effectLibrary, /blast/);
assert.match(effectLibraryUi, /placeholder="Rechercher un effet…"/);
assert.match(effectLibraryUi, /volume-fx-card__preview/);
assert.match(effectLibraryUi, /loading="lazy"/);
assert.match(styles, /volume-fx-library/);
assert.match(styles, /\.panel-category-nav__item:focus-visible \{[^}]*outline:\s*2px solid var\(--fl-accent\)/);
assert.doesNotMatch(panel, /Émetteurs de la scène/);
assert.doesNotMatch(panel, /<VolumeSelectionInspector[\s\S]*<div className="panel-shell__scroll"/);
assert.match(await read('src/components/panelCategories.ts'), /label: 'Sélection'/);
assert.match(stage, /id="presentation-exit"/);
assert.match(stage, /presentationAllowsInteraction\(presentationActive, welcome\?\.active\)/);
assert.match(stage, /interactionsEnabled \? interactionTool : 'select'/);
assert.match(appBar, /Présentation/);
assert.match(appBar, /Revenir à l’édition/);
assert.match(appBar, /WorkbenchAppBarOverflow/);
assert.match(build, /viewportVolumeControls/);
assert.match(chrome, /applyPresentationViewportControls/);
assert.doesNotMatch(prefs, /presentationActive/);

console.log('[workbench-product:behavior] A0–A6 + B + C2/C3 source contracts passed.');
