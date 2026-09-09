import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const stage = await readFile(new URL('../src/app-shell/AppViewportStage.tsx', import.meta.url), 'utf8');
const appStyles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
const dialkitHost = await readFile(new URL('../src/styles/dialkit-host.css', import.meta.url), 'utf8');
const styles = `${appStyles}\n${dialkitHost}`;
const appBar = await readFile(new URL('../src/components/WorkbenchAppBar.tsx', import.meta.url), 'utf8');
const appShell = await readFile(new URL('../src/app-shell/AppShell.tsx', import.meta.url), 'utf8');

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `marqueur absent: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `marqueur absent: ${endMarker}`);
  return source.slice(start, end);
}

const topOverlay = sliceBetween(
  stage,
  '<div className="viewport-overlay-top">',
  '<ViewportToolbar',
);
assert.match(topOverlay, /<ViewportTitle/);
assert.match(topOverlay, /<PerformanceHud/);

assert.match(stage, /ViewportToolbar/);
assert.match(stage, /id="presentation-exit"/);
assert.match(appBar, /workbench-app-bar__backend/);
assert.match(appBar, /onSimulationSpeedChange/);
assert.match(appBar, /simulationSpeed/);
assert.match(appBar, /onResetSimulation/);
assert.match(appBar, /formatSimTimecode|workbench-app-bar__timecode/);
assert.match(appBar, /onApplySixtyHzLook|60 Hz/);
assert.match(appBar, /workbench-app-bar__quality-select/);
assert.match(appBar, /workbench-app-bar__realism-select/);
assert.match(appShell, /WorkbenchStatusStrip/);
assert.match(
  await readFile(new URL('../src/components/VolumeControlPanel.tsx', import.meta.url), 'utf8'),
  /VolumeSelectionInspector/,
);

const bottomOverlay = sliceBetween(
  stage,
  '<div className="viewport-overlay-bottom">',
  '<VolumeOperationOverlays',
);
assert.match(bottomOverlay, /className=\{`runtime-status/);
assert.match(bottomOverlay, /<DebugViewLegend/);
assert.match(styles, /\.viewport-nav-capsule\s*\{/);
assert.doesNotMatch(stage, /className="interaction-hint"/);

assert.match(styles, /container-name:\s*flame-viewport/);
assert.match(styles, /container-type:\s*inline-size/);
assert.match(styles, /@container flame-viewport \(max-width: 760px\)/);
assert.match(styles, /min-height:\s*clamp\(360px, 66dvh, 720px\)/);
assert.match(styles, /@media \(max-width: 900px\)[\s\S]*?\.app-shell \{[\s\S]*?min-height:\s*100dvh/);
assert.match(styles, /@media \(max-width: 900px\)[\s\S]*?\.app-shell__body \{[\s\S]*?overflow:\s*visible/);
assert.match(styles, /\.viewport-overlay-bottom\s*>\s*\*\s*\{[\s\S]*?pointer-events:\s*auto/);
assert.match(styles, /\.runtime-status\s*>\s*span:last-child\s*\{[\s\S]*?overflow-wrap:\s*anywhere/);
assert.match(styles, /\.viewport-backdrop-pattern\s*\{[\s\S]*?pointer-events:\s*none/);
assert.match(styles, /data-background-pattern='grid'/);
assert.match(styles, /data-background-pattern='dots'/);
assert.match(styles, /data-background-pattern='checker'/);
assert.doesNotMatch(styles, /@media\s*\(max-width:\s*1100px\)\s*\{\s*\.diagnostic-hud\s*\{\s*display:\s*none/);
assert.match(styles, /\.diagnostic-hud dl\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5/);
assert.match(styles, /\.workbench-status-strip\s*\{/);
assert.match(styles, /\.workbench-status-strip__gpu-panel/);
assert.match(styles, /\.workbench-status-strip__gpu\[open\] > \.workbench-status-strip__gpu-panel/);
assert.match(styles, /\.viewport-camera-overlay\s*\{/);
assert.match(styles, /\.viewport-nav-capsule\s*\{/);
assert.match(styles, /\.budget-triad\s*\{/);
assert.doesNotMatch(
  styles,
  /\.workbench-app-bar__cluster--center \.workbench-app-bar__(?:quality|realism)-select \{ display: none; \}/,
  'les dropdowns de qualité et réalisme ne doivent pas disparaître sous 900 px',
);
assert.match(appBar, /WorkbenchAppBarOverflow/);
assert.match(styles, /\.workbench-app-bar__overflow \{\s*display:\s*none;/);
assert.match(
  styles,
  /@media \(max-width: 900px\)[\s\S]*?\.workbench-app-bar__overflow \{\s*display:\s*block;/,
);

const dialKitDropdown = sliceBetween(
  styles,
  '.dialkit-inline-host .dialkit-select-dropdown {',
  '.dialkit-inline-host .dialkit-select-option {',
);
assert.match(dialKitDropdown, /background:\s*#151519/);
assert.match(dialKitDropdown, /max-height:\s*min\(240px, 40vh\)/);
assert.match(dialKitDropdown, /overflow-y:\s*auto/);

// Single panel scrollport is .panel-shell; content wrapper must not trap scroll.
assert.match(styles, /\.panel-shell\s*\{[\s\S]*?overflow-y:\s*(?:auto|scroll)/);
assert.match(styles, /\.panel-shell__scroll\s*\{[\s\S]*?overflow:\s*visible\s*!important/);
const panelWheel = await readFile(new URL('../src/hooks/usePanelShellWheelScroll.ts', import.meta.url), 'utf8');
assert.match(panelWheel, /usePanelShellWheelScroll/);
assert.match(panelWheel, /shell\.scrollTop \+= event\.deltaY/);
assert.doesNotMatch(
  styles,
  /\.panel-shell__scroll:has\(\.dialkit-select-dropdown\)[\s\S]*?overflow:\s*visible/,
  'le scroll du panneau ne doit pas être désactivé par un select DialKit ouvert',
);

assert.doesNotMatch(
  `${stage}\n${styles}`,
  /\b(?:GPUBuffer|GPUTexture|mapAsync|copyTextureToBuffer)\b/,
  'le contrat responsive ne doit ajouter aucune ressource ou lecture GPU',
);

assert.match(styles, /\.app-shell\[data-presentation='true'\] \.app-shell__body/);
assert.match(styles, /\.viewport-shell\[data-presentation='true'\] > \.presentation-exit\s*\{/);
assert.match(
  styles,
  /\.viewport-shell\[data-presentation='true'\] > \.presentation-exit\s*\{[\s\S]*?position:\s*absolute/,
);
assert.match(styles, /\.workbench-app-bar__presentation .workbench-app-bar__presentation-label \{[\s\S]*?display:\s*inline/);
assert.doesNotMatch(
  styles,
  /\.presentation-exit[^{]*\{[^}]*transition\s*:/,
);
assert.match(
  styles,
  /presentation compact: bound the canvas to the window/,
);
assert.match(
  styles,
  /@media \(max-width: 900px\)[\s\S]*?\.app-shell\[data-presentation='true'\][\s\S]*?height:\s*100dvh/,
);
assert.match(
  styles,
  /@media \(max-width: 900px\)[\s\S]*?presentation compact: bound the canvas to the window[\s\S]*?minmax\(0, 1fr\)/,
);

assert.match(styles, /--font-sans:\s*Inter,/);
assert.match(styles, /--font-mono:\s*ui-monospace/);
assert.match(styles, /font-family:\s*var\(--font-sans\)/);
assert.match(styles, /--fl-accent-rgb:\s*240,\s*177,\s*111/);
assert.match(styles, /\.perf-hud__chip--status\[data-level='ok'\]\s*\{\s*color:\s*var\(--fl-ok\)/);
assert.match(styles, /\.perf-hud__chip--status\[data-level='warn'\]\s*\{\s*color:\s*var\(--fl-warn\)/);
assert.match(styles, /\.perf-hud__chip--status\[data-level='bad'\]\s*\{\s*color:\s*var\(--fl-bad\)/);
assert.match(styles, /\.runtime-status--ready \.status-dot\s*\{\s*background:\s*var\(--fl-ok\)/);
assert.doesNotMatch(styles, /rgba\(240,\s*177,\s*111,/);

console.log('Responsive layout contract check passed.');
