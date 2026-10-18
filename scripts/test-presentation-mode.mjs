import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const {
  PRESENTATION_GUIDE_OVERRIDES,
  applyPresentationViewportControls,
  presentationToggleBlocked,
  presentationAllowsInteraction,
  isCaptureChromeBlocking,
  hasPriorityEscapeConsumer,
  shouldExitPresentationOnEscape,
} = await import('../src/workbench/presentationMode.ts');

const logical = {
  showDomainBounds: true,
  showFloorGrid: true,
  showWorldAxes: true,
  showEmitterMeshes: true,
  showEmitterWireframe: true,
  paused: true,
  raySteps: 40,
};
const rendered = applyPresentationViewportControls(logical);
assert.notEqual(rendered, logical, 'l’override clone les contrôles');
assert.equal(logical.showDomainBounds, true, 'le store logique conserve les limites');
assert.equal(logical.showWorldAxes, true, 'le store logique conserve les axes');
assert.equal(logical.showEmitterWireframe, true, 'le store logique conserve le filaire');
assert.equal(logical.showEmitterMeshes, true, 'les meshes restent une préférence logique');
assert.equal(logical.paused, true, 'pause/lecture n’est pas mutée');
assert.equal(logical.raySteps, 40, 'la qualité n’est pas relevée');
assert.equal(rendered.showDomainBounds, false);
assert.equal(rendered.showFloorGrid, false);
assert.equal(logical.showFloorGrid, true);
assert.equal(rendered.showWorldAxes, false);
assert.equal(rendered.showEmitterWireframe, false);
assert.equal(rendered.showEmitterMeshes, true, 'les meshes objets restent visibles');
assert.equal(rendered.paused, true);
assert.equal(rendered.raySteps, 40);
assert.equal(PRESENTATION_GUIDE_OVERRIDES.showDomainBounds, false);
assert.equal(presentationAllowsInteraction(true), false, 'ordinary presentation remains passive');
assert.equal(presentationAllowsInteraction(true, false), false);
assert.equal(presentationAllowsInteraction(true, true), true, 'welcome offers explicit toys in presentation');
assert.equal(presentationAllowsInteraction(false, false), true);

const alreadyOff = {
  showDomainBounds: false,
  showWorldAxes: false,
  showEmitterWireframe: false,
  showEmitterMeshes: false,
};
const stillOff = applyPresentationViewportControls(alreadyOff);
assert.equal(alreadyOff.showDomainBounds, false);
assert.equal(stillOff.showDomainBounds, false);
assert.equal(stillOff.showEmitterMeshes, false, 'une visibilité déjà off n’est pas forcée à on');

assert.equal(presentationToggleBlocked({
  busyAny: true, pointerActive: false, captureActive: false,
}), 'busy');
assert.equal(presentationToggleBlocked({
  busyAny: false, pointerActive: true, captureActive: false,
}), 'pointer');
assert.equal(presentationToggleBlocked({
  busyAny: false, pointerActive: false, captureActive: true,
}), 'capture');
assert.equal(presentationToggleBlocked({
  busyAny: false, pointerActive: false, captureActive: false,
}), null);

const captureRoot = {
  querySelector(selector) {
    return selector === '.viewport-camera-overlay[data-expanded="true"]' ? {} : null;
  },
};
assert.equal(isCaptureChromeBlocking(captureRoot), true);
assert.equal(isCaptureChromeBlocking({ querySelector: () => null }), false);
assert.equal(isCaptureChromeBlocking(null), false);

const modal = { matches: (selector) => selector === ':modal' };
const modeless = { matches: (selector) => selector === ':modal' ? false : true };
assert.equal(hasPriorityEscapeConsumer({
  querySelectorAll: () => [modal],
}), true);
assert.equal(hasPriorityEscapeConsumer({
  querySelectorAll: () => [modeless],
}), false);
assert.equal(hasPriorityEscapeConsumer(null), false);

assert.equal(shouldExitPresentationOnEscape({
  presentationActive: true,
  helpOpen: false,
  commandPaletteOpen: false,
  modalDialogOpen: false,
  defaultPrevented: false,
}), true);
assert.equal(shouldExitPresentationOnEscape({
  presentationActive: true,
  helpOpen: true,
  commandPaletteOpen: false,
  modalDialogOpen: false,
  defaultPrevented: false,
}), false);
assert.equal(shouldExitPresentationOnEscape({
  presentationActive: true,
  helpOpen: false,
  commandPaletteOpen: true,
  modalDialogOpen: false,
  defaultPrevented: false,
}), false);
assert.equal(shouldExitPresentationOnEscape({
  presentationActive: true,
  helpOpen: false,
  commandPaletteOpen: false,
  modalDialogOpen: true,
  defaultPrevented: false,
}), false);
assert.equal(shouldExitPresentationOnEscape({
  presentationActive: true,
  helpOpen: false,
  commandPaletteOpen: false,
  modalDialogOpen: false,
  defaultPrevented: true,
}), false);
assert.equal(shouldExitPresentationOnEscape({
  presentationActive: false,
  helpOpen: false,
  commandPaletteOpen: false,
  modalDialogOpen: false,
  defaultPrevented: false,
}), false);

const [
  prefs,
  chrome,
  build,
  shell,
  stage,
  appBar,
  workspace,
  scene,
  look,
  styles,
] = await Promise.all([
  readFile(resolve(root, 'src/workbench/workbenchPreferences.ts'), 'utf8'),
  readFile(resolve(root, 'src/hooks/useWorkbenchChrome.ts'), 'utf8'),
  readFile(resolve(root, 'src/app-shell/buildAppShellProps.ts'), 'utf8'),
  readFile(resolve(root, 'src/app-shell/AppShell.tsx'), 'utf8'),
  readFile(resolve(root, 'src/app-shell/AppViewportStage.tsx'), 'utf8'),
  readFile(resolve(root, 'src/components/WorkbenchAppBar.tsx'), 'utf8'),
  readFile(resolve(root, 'src/app-shell/AppControlWorkspace.tsx'), 'utf8'),
  readFile(resolve(root, 'src/scene/sceneDocument.ts'), 'utf8'),
  readFile(resolve(root, 'src/diagnostics/lookSnapshot.ts'), 'utf8'),
  readFile(resolve(root, 'src/styles.css'), 'utf8'),
]);

assert.match(prefs, /flame-lab-workbench-preferences-v1/);
assert.doesNotMatch(prefs, /presentationActive|presentationMode/);
assert.doesNotMatch(scene, /presentationActive|Présentation/);
assert.doesNotMatch(look, /presentationActive|showDomainBounds/);
assert.match(chrome, /useState\(false\)/);
assert.match(chrome, /applyPresentationViewportControls/);
assert.match(chrome, /shouldExitPresentationOnEscape/);
assert.match(chrome, /pointerup/);
assert.match(chrome, /pointercancel/);
assert.match(chrome, /closest\('\.flame-canvas'\)/);
assert.match(chrome, /return \(\) => window\.removeEventListener\('keydown'/);
assert.match(chrome, /id: 'toggle-presentation'/);
assert.match(chrome, /disabled: presentationActive/);
assert.match(chrome, /id: 'capture'/);
assert.match(chrome, /id: 'export-flipbook'/);
assert.match(build, /volumeControls: workbench\.viewportVolumeControls/);
assert.match(build, /controls: volumeControls/);
assert.match(build, /presentationActive: workbench\.presentationActive/);
assert.match(shell, /data-presentation=\{appBar\.presentationActive \? 'true' : 'false'\}/);
assert.match(stage, /id="presentation-exit"/);
assert.match(stage, /Revenir à l’édition/);
assert.match(stage, /presentationAllowsInteraction\(presentationActive, welcome\?\.active\)/);
assert.match(stage, /interactionsEnabled \? interactionTool : 'select'/);
assert.match(stage, /interactionPreparing \|\| !interactionsEnabled/);
assert.match(stage, /\{!presentationActive && \(/);
assert.match(appBar, /onTogglePresentation/);
assert.match(appBar, /Présentation/);
assert.match(workspace, /hidden=\{presentationActive\}/);
assert.match(workspace, /inert=\{presentationActive \? true : undefined\}/);
assert.match(styles, /\.presentation-exit\s*\{/);
assert.match(styles, /\.app-shell\[data-presentation='true'\] \.app-shell__body/);
assert.doesNotMatch(
  styles,
  /\.presentation-exit[^{]*\{[^}]*transition\s*:/,
  'pas d’animation de resize sur le bouton de sortie',
);
assert.match(styles, /\.workbench-app-bar__presentation .workbench-app-bar__presentation-label \{[\s\S]*?display:\s*inline/);
assert.doesNotMatch(stage, /\b(?:GPUBuffer|GPUTexture|mapAsync|copyTextureToBuffer)\b/);
assert.doesNotMatch(
  await readFile(resolve(root, 'src/workbench/presentationMode.ts'), 'utf8'),
  /\b(?:GPUDevice|GPUBuffer|GPUTexture|mapAsync)\b/,
);

console.log('[presentation-mode:behavior] override, admission, Escape, wiring store/viewport et chrome vérifiés.');
