import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = await readFile(join(root, 'src/styles.css'), 'utf8');
const dialkit = await readFile(join(root, 'src/styles/dialkit-host.css'), 'utf8');
const appBar = await readFile(join(root, 'src/components/WorkbenchAppBar.tsx'), 'utf8');
const help = await readFile(join(root, 'src/components/WorkbenchHelpDialog.tsx'), 'utf8');

function rule(source, selector) {
  const match = source.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]+)\\}`));
  assert.ok(match, `règle absente: ${selector}`);
  return match[1];
}

assert.match(
  css,
  /\.app-shell \{\s*[^}]*grid-template-rows:\s*minmax\(var\(--fl-app-bar-height\), auto\)/,
  'la grille shell laisse la barre grandir',
);

const bar = rule(css, '.workbench-app-bar');
assert.match(bar, /min-height:\s*var\(--fl-app-bar-height\)/);
assert.match(bar, /height:\s*auto/);
assert.match(bar, /flex-wrap:\s*wrap/);
assert.match(bar, /min-width:\s*0/);
assert.match(bar, /max-width:\s*100%/);

const barButtons = rule(css, '.workbench-app-bar__backend button,\n.workbench-app-bar__icon-btn,\n.workbench-app-bar__action,\n.workbench-app-bar__mode,\n.workbench-app-bar__help,\n.workbench-app-bar__command,\n.workbench-app-bar__overflow-summary');
assert.match(barButtons, /flex:\s*0 0 auto/);
assert.match(barButtons, /text-overflow:\s*ellipsis/);

const qualitySelect = rule(css, '.workbench-app-bar__quality-select select,\n.workbench-app-bar__realism-select select');
assert.doesNotMatch(qualitySelect, /max-width:\s*6\.5rem/, 'qualité non calée sur Équil.');
assert.match(qualitySelect, /min-width:\s*0/);
assert.match(qualitySelect, /field-sizing:\s*content/);
assert.match(qualitySelect, /max-width:\s*min\(/);

const realismOverride = rule(css, '.workbench-app-bar__realism-select select');
assert.doesNotMatch(realismOverride, /max-width:\s*8\.4rem/, 'réalisme non calé sur une phrase FR');
assert.match(realismOverride, /max-width:\s*min\(/);

const panelQuality = rule(css, '.panel-quality-switcher__select select');
assert.doesNotMatch(panelQuality, /min-width:\s*7\.75rem/);
assert.match(panelQuality, /min-width:\s*0/);
assert.match(panelQuality, /width:\s*100%/);

assert.match(css, /\[data-tip\]::after \{[^}]*max-width:\s*min\(22rem, 80vw\)/);

assert.match(dialkit, /inset-inline-end:\s*88px/);
assert.match(dialkit, /\.dialkit-inline-host \.dialkit-slider-label \{[\s\S]*?text-overflow:\s*ellipsis/);
assert.match(dialkit, /right:\s*unset/);

assert.match(
  appBar,
  /VOLUME_QUALITY_OPTIONS\.map\(\(option\) => \(\s*<option key=\{option\.id\} value=\{option\.id\}>\{option\.label\}<\/option>/,
  'la barre affiche le libellé qualité complet',
);
assert.match(appBar, /audienceMode === 'creation' \? 'Création' : 'Labo'/);
assert.doesNotMatch(appBar, /Créa\./);
assert.doesNotMatch(help, /Créa\./);

console.log('[locale-layout:behavior] chrome non gelé sur des phrases FR.');
