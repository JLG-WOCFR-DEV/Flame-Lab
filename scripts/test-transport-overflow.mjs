import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFile(join(root, relative), 'utf8');

const [overflow, appBar, styles, chrome] = await Promise.all([
  read('src/components/WorkbenchAppBarOverflow.tsx'),
  read('src/components/WorkbenchAppBar.tsx'),
  read('src/styles.css'),
  read('src/hooks/useWorkbenchChrome.ts'),
]);

assert.match(appBar, /import \{ WorkbenchAppBarOverflow \} from '\.\/WorkbenchAppBarOverflow'/);
assert.match(
  appBar,
  /<span className="workbench-app-bar__label">\{paused \? 'Play' : 'Pause'\}<\/span>[\s\S]*?<WorkbenchAppBarOverflow/,
  'le menu de débordement suit Pause dans le transport',
);
assert.match(appBar, /workbench-app-bar__quality-select/);
assert.match(appBar, /workbench-app-bar__realism-select/);
assert.match(appBar, /workbench-app-bar__presentation/);
assert.doesNotMatch(
  overflow,
  /onTogglePresentation|quality-select|realism-select|aria-label=\{?['"]Présentation/,
  'Présentation, qualité et réalisme restent hors du menu compact',
);

assert.match(overflow, /<details/);
assert.doesNotMatch(overflow, /role=["']menu["']/);
assert.match(overflow, /aria-label="Plus — Actions de transport masquées"/);
assert.match(overflow, /role="group"/);
assert.match(overflow, /aria-label="Actions de transport"/);
assert.match(overflow, /data-presentation-hide="true"/);
assert.match(overflow, /hidden=\{presentationActive\}/);
assert.match(overflow, /inert=\{presentationActive \? true : undefined\}/);
assert.match(overflow, /event\.key === 'Escape'/);
assert.match(overflow, /event\.preventDefault\(\)/);
assert.match(overflow, /summaryRef\.current\?\.focus\(\)/);
assert.match(overflow, /event\.stopPropagation\(\)/);
assert.match(overflow, /event\.code === 'Space'/);
assert.match(overflow, /HTMLInputElement/);
assert.match(overflow, /aria-label="Réinitialiser la simulation"/);
assert.match(overflow, /aria-label="Vitesse de simulation"/);
assert.match(overflow, /Temps simulé/);
assert.match(overflow, /aria-label="Appliquer le preset 60 Hz"/);
assert.match(overflow, /aria-label="Ouvrir la palette de commandes \(Commande K\)"/i);
assert.match(overflow, /aria-label=\{profilerOpen \? 'Fermer le profiler \(P\)' : 'Ouvrir le profiler \(P\)'\}/i);
assert.match(overflow, /aria-label=\{densityLabel\}/);
assert.match(overflow, /\{densityPressed \? 'Confortable' : 'Compacte'\}/);
assert.match(appBar, /densityPressed=\{density === 'comfortable'\}/);
const densityNames = appBar.match(/densityLabel=\{density === 'compact'\s*\? '([^']+)'\s*: '([^']+)'\}/);
assert.ok(densityNames);
assert.match(densityNames[1], /Compacte/i);
assert.match(densityNames[2], /Confortable/i);
assert.match(overflow, /workbench-app-bar__overflow-profiler/);
assert.match(overflow, /onToggleDensity/);
assert.doesNotMatch(
  overflow,
  /\b(?:GPUDevice|GPUBuffer|GPUTexture|mapAsync|copyTextureToBuffer)\b/,
);

assert.match(chrome, /event\.key === ' ' \|\| event\.code === 'Space'/);
assert.match(chrome, /isEditableKeyboardTarget/);
assert.match(chrome, /defaultPrevented: event\.defaultPrevented/);

assert.match(styles, /\.workbench-app-bar__overflow \{\s*display:\s*none;/);
assert.match(
  styles,
  /@media \(max-width: 900px\)[\s\S]*?\.workbench-app-bar__overflow \{\s*display:\s*block;/,
);
assert.match(
  styles,
  /\.workbench-app-bar__overflow-panel \{\s*display:\s*none;/,
);
assert.match(
  styles,
  /\.workbench-app-bar__overflow\[open\] \.workbench-app-bar__overflow-panel \{\s*display:\s*grid;/,
);
assert.match(
  styles,
  /\.workbench-app-bar__cluster--end \.workbench-app-bar__icon-btn/,
);
assert.match(
  styles,
  /\.workbench-app-bar__overflow-panel \.workbench-app-bar__speed,[\s\S]*?display:\s*flex;/,
);
assert.match(styles, /\.workbench-app-bar__overflow-profiler \{\s*display:\s*none;/);
assert.match(
  styles,
  /@media \(max-width: 600px\)[\s\S]*?\.workbench-app-bar__overflow-panel \.workbench-app-bar__overflow-profiler \{\s*display:\s*flex;/,
);
assert.match(
  styles,
  /\.workbench-app-bar__overflow-panel \.workbench-app-bar__label \{ display: inline; \}/,
);
assert.doesNotMatch(
  styles,
  /\.workbench-app-bar__overflow-panel[^{]*\{[^}]*transition\s*:/,
  'pas d’animation obligatoire sur le panneau compact',
);
assert.doesNotMatch(
  styles,
  /\.workbench-app-bar__cluster--center \.workbench-app-bar__(?:quality|realism)-select \{ display: none; \}/,
);

console.log('[transport-overflow:behavior] details ≤900 px, clavier Escape/Espace, hors Présentation.');
