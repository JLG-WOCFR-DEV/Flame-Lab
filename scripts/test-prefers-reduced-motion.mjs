import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { prefersReducedMotion } = await import(
  pathToFileURL(join(root, 'src/volume/prefersReducedMotion.ts')).href
);

assert.equal(prefersReducedMotion(undefined), false, 'absent matchMedia stays off');
assert.equal(
  prefersReducedMotion(() => ({ matches: true })),
  true,
  'reduce media matches',
);
assert.equal(
  prefersReducedMotion(() => ({ matches: false })),
  false,
  'no-preference stays off',
);
assert.equal(
  prefersReducedMotion(() => {
    throw new Error('no window');
  }),
  false,
  'matchMedia throw is safe',
);

console.log('[prefers-reduced-motion:behavior] matchMedia injection verified.');
