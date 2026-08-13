/**
 * Native <dialog> contracts for palette (modal) and onboarding (modeless).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (relative) => readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
const [palette, onboarding, hook, styles] = await Promise.all([
  read('src/components/CommandPalette.tsx'),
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
assert.match(palette, /onClose=\{close\}/);
assert.match(styles, /\.command-palette::backdrop/);
assert.match(styles, /\.command-palette\[open\]/);

assert.match(onboarding, /<dialog/);
assert.match(onboarding, /useNativeDialog\(dialogRef, 'modeless'\)/);
assert.doesNotMatch(onboarding, /showModal\s*\(/);
assert.doesNotMatch(onboarding, /role=["']dialog["']/);
assert.match(styles, /\.workbench-onboarding\[open\]/);

console.log('[workbench-dialogs:behavior] palette showModal + onboarding modeless verified.');
