import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = await readFile(join(root, 'src/styles.css'), 'utf8');

assert.match(
  css,
  /:where\(button, input, select, textarea, summary, \[role='tab'\], \[role='tabpanel'\]\):focus-visible/,
  'anneau global focus-visible',
);

const navFocus = css.match(/\.panel-category-nav__item:focus-visible \{([^}]+)\}/);
assert.ok(navFocus, 'rail :focus-visible');
assert.doesNotMatch(navFocus[1], /outline:\s*none/, 'le rail ne coupe pas l’anneau');
assert.match(navFocus[1], /outline:\s*2px solid var\(--fl-accent\)/);

const paletteFocus = css.match(/\.command-palette__input:focus-visible \{([^}]+)\}/);
assert.ok(paletteFocus, 'palette :focus-visible');
assert.match(paletteFocus[1], /outline:\s*2px solid var\(--fl-accent\)/);

const canvasIdle = css.match(/\.flame-canvas \{([^}]+)\}/);
assert.ok(canvasIdle);
assert.match(canvasIdle[1], /outline:\s*none/, 'canvas idle sans anneau');
assert.match(css, /\.flame-canvas:focus-visible \{[^}]*outline:\s*2px solid var\(--fl-accent\)/);

console.log('[focus-ring:behavior] anneau global, rail et palette vérifiés.');
