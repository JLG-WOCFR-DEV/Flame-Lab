/**
 * Native <dialog> contracts for palette/help (modal) and onboarding (modeless).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (relative) => readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
const [palette, help, lookCompare, onboarding, hook, styles] = await Promise.all([
  read('src/components/CommandPalette.tsx'),
  read('src/components/WorkbenchHelpDialog.tsx'),
  read('src/components/LookImageComparisonDialog.tsx'),
  read('src/components/WorkbenchOnboarding.tsx'),
  read('src/hooks/useNativeDialog.ts'),
  read('src/styles.css'),
]);

assert.match(hook, /showModal\(\)/);
assert.match(hook, /node\.show\(\)/);
assert.match(hook, /mode === 'modal'/);

assert.match(palette, /<dialog/);
assert.match(palette, /useNativeDialog\(dialogRef, 'modal'\)/);
assert.doesNotMatch(palette, /role=["']dialog["']/);
assert.doesNotMatch(palette, /command-palette__backdrop/);
assert.match(palette, /onCancel=/);
assert.doesNotMatch(palette, /onClose=\{close\}/);
assert.match(styles, /\.command-palette::backdrop/);
assert.match(styles, /\.command-palette\[open\]/);
assert.match(styles, /\.command-palette \{\s*[\s\S]*?position:\s*fixed/);
assert.match(styles, /data-drawer='open'/);
assert.match(help, /<dialog/);
assert.match(help, /useNativeDialog\(dialogRef, 'modal'\)/);
assert.match(lookCompare, /<dialog/);
assert.match(lookCompare, /useNativeDialog\(dialogRef, 'modal'\)/);
assert.match(lookCompare, /aria-labelledby="look-image-comparison-title"/);
assert.match(lookCompare, /onCancel=/);
assert.match(styles, /\.look-image-comparison::backdrop/);
assert.match(styles, /\.look-image-comparison\[open\]/);
assert.match(help, /aria-labelledby="workbench-help-title"/);
assert.match(help, /onCancel=/);
assert.match(help, /Interagir avec les objets/);
assert.match(help, /alternative clavier et VoiceOver/);
assert.match(help, /aucune extinction ni réaction chimique physique/);
assert.match(help, /intervalles rAF exacts/);
assert.match(help, /est recertifiée/);
assert.match(help, /Windows\/NVIDIA/);
assert.match(help, /matrice huit scénarios n’a pas/);
assert.match(styles, /\.workbench-help::backdrop/);
assert.match(styles, /\.workbench-help\[open\]/);
assert.match(styles, /\.workbench-onboarding \{[\s\S]*?top:\s*calc\(var\(--fl-app-bar-height\)/);
assert.match(styles, /\.workbench-onboarding \{[\s\S]*?right:\s*calc\(400px \+ 16px\)/);
assert.doesNotMatch(styles, /\.workbench-onboarding \{[\s\S]*?bottom:\s*calc\(32px/);

assert.match(onboarding, /<dialog/);
assert.match(onboarding, /useNativeDialog\(dialogRef, 'modeless'\)/);
assert.doesNotMatch(onboarding, /showModal\s*\(/);
assert.doesNotMatch(onboarding, /role=["']dialog["']/);
assert.match(styles, /\.workbench-onboarding\[open\]/);

console.log('[workbench-dialogs:behavior] palette/help modal + onboarding modeless verified.');
