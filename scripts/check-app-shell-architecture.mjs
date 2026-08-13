import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const shell = await readFile(new URL('../src/app-shell/AppShell.tsx', import.meta.url), 'utf8');
const stage = await readFile(new URL('../src/app-shell/AppViewportStage.tsx', import.meta.url), 'utf8');
const controls = await readFile(new URL('../src/app-shell/AppControlWorkspace.tsx', import.meta.url), 'utf8');
const operationHook = await readFile(
  new URL('../src/hooks/useVolumeOperationController.ts', import.meta.url),
  'utf8',
);
const automationHook = await readFile(
  new URL('../src/hooks/useFlameLabAppAutomation.ts', import.meta.url),
  'utf8',
);

function lineCountBetween(source, startMarker, endMarker = null) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `marqueur absent: ${startMarker}`);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
  assert.notEqual(end, -1, `marqueur absent: ${endMarker}`);
  return source.slice(start, end).split('\n').length;
}

assert.ok(app.includes('<AppShell'), 'App doit déléguer sa présentation à AppShell');
assert.ok(!app.includes('<VolumeControlPanel'), 'App ne doit plus câbler directement le panneau Volume');
assert.doesNotMatch(
  app,
  /<VolumeFireViewport(?:\s|>)/,
  'App ne doit plus rendre directement le viewport Volume',
);
assert.ok(
  lineCountBetween(app, 'export function App()') <= 230,
  'le corps de App doit rester sous 230 lignes',
);

assert.match(shell, /viewport: AppViewportStageProps/);
assert.match(shell, /controls: AppControlWorkspaceProps/);
assert.match(shell, /WorkbenchAppBar/);
assert.match(shell, /CommandPalette/);
assert.match(shell, /WorkbenchProfilerDrawer/);
assert.ok(
  lineCountBetween(stage, 'export function AppViewportStage') <= 160,
  'AppViewportStage doit rester une présentation bornée',
);
assert.ok(
  lineCountBetween(controls, 'function VolumePanelAdapter', 'export function AppControlWorkspace') <= 230,
  'l\'adaptateur Volume doit rester sous le seuil de composant géant',
);
assert.match(stage, /resetToken=\{planarResetToken\}/);
assert.match(operationHook, /createVolumeOperationCoordinator\(\)/);
assert.equal(
  operationHook.match(/createVolumeOperationCoordinator\(\)/g)?.length,
  1,
  'un seul coordinator doit être créé par le hook',
);
assert.match(automationHook, /useFlameLabTestApi\(bridge\)/);
assert.match(automationHook, /metricsStore\.subscribe/);

for (const [name, source] of [
  ['AppShell', shell],
  ['AppViewportStage', stage],
  ['AppControlWorkspace', controls],
]) {
  assert.doesNotMatch(
    source,
    /\b(?:GPUDevice|GPUBuffer|GPUTexture|GPUCommandEncoder)\b/,
    `${name} ne doit posséder aucune ressource GPU`,
  );
}

console.log('App shell architecture check passed.');
