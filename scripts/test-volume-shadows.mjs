import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { resolveVolumeShadowsEnabled, sanitizeVolumeShadowsMode } = await import(
  pathToFileURL(join(root, 'src/volume/volumeShadows.ts')).href
);

assert.equal(sanitizeVolumeShadowsMode(undefined), 'auto');
assert.equal(sanitizeVolumeShadowsMode('tip'), 'auto');
assert.equal(sanitizeVolumeShadowsMode('off'), 'off');
assert.equal(sanitizeVolumeShadowsMode('on'), 'on');

assert.equal(resolveVolumeShadowsEnabled('auto', false), false, 'Safe auto stays off');
assert.equal(resolveVolumeShadowsEnabled('auto', true), true, 'Cinéma auto stays on');
assert.equal(resolveVolumeShadowsEnabled('on', false), true, 'force-on overrides Safe');
assert.equal(resolveVolumeShadowsEnabled('off', true), false, 'force-off overrides Cinéma');
assert.equal(resolveVolumeShadowsEnabled(undefined, true), true, 'omit follows profile');

console.log('[volume-shadows:behavior] auto/off/on resolution verified.');
