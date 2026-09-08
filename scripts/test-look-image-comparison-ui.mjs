import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describeLookImageComparisonGate } from '../src/diagnostics/lookImageComparison.ts';
import {
  createLookImageObjectUrls,
  revokeLookImageObjectUrls,
} from '../src/workbench/lookImageObjectUrls.ts';

const look = await readFile(new URL('../src/components/volume-panel/VolumeLookCategory.tsx', import.meta.url), 'utf8');
const dialog = await readFile(new URL('../src/components/LookImageComparisonDialog.tsx', import.meta.url), 'utf8');
const hook = await readFile(new URL('../src/hooks/useLookImageComparison.ts', import.meta.url), 'utf8');
const urls = await readFile(new URL('../src/workbench/lookImageObjectUrls.ts', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
const chrome = await readFile(new URL('../src/hooks/useWorkbenchChrome.ts', import.meta.url), 'utf8');

assert.match(look, /Comparer les images A\/B/);
assert.match(look, /data-look-compare="images"/);
assert.match(look, /data-look-compare-gate/);
assert.match(look, /lookImageComparison\?\.disabledReason/);
assert.doesNotMatch(look, /applyLookSnapshot\(.*lookImageComparison/);

assert.match(dialog, /<dialog/);
assert.match(dialog, /useNativeDialog\(dialogRef, 'modal'\)/);
assert.match(dialog, /aria-labelledby="look-image-comparison-title"/);
assert.match(dialog, /onCancel=/);
assert.match(dialog, /data-look-compare-pair/);
assert.match(dialog, /Télécharger les PNG/);
assert.match(dialog, /Télécharger le sidecar/);
assert.doesNotMatch(dialog, /JSZip|fflate|zip/);

assert.match(hook, /revokeLookImageObjectUrls/);
assert.match(hook, /captureLookComparisonBlobPair/);
assert.match(hook, /LOOK_SLOTS_CHANGE_EVENT/);
assert.doesNotMatch(hook, /applyLookSnapshot|captureHighQualityFrameBlob/);
assert.match(urls, /URL\.revokeObjectURL/);

assert.match(styles, /\.look-image-comparison::backdrop/);
assert.match(styles, /\.look-image-comparison\[open\]/);
assert.match(chrome, /look-compare-images/);
assert.match(chrome, /LOOK_SLOTS_CHANGE_EVENT/);

assert.equal(
  describeLookImageComparisonGate({ slotA: null, slotB: null }),
  'Mémorisez les looks A et B avant de comparer les images.',
);
assert.equal(
  describeLookImageComparisonGate({ slotA: {}, slotB: null }),
  'Mémorisez les looks A et B avant de comparer les images.',
);

const created = [];
const revoked = [];
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
URL.createObjectURL = (blob) => {
  const url = `blob:test-${created.length}`;
  created.push({ blob, url });
  return url;
};
URL.revokeObjectURL = (url) => {
  revoked.push(url);
};
try {
  const pair = createLookImageObjectUrls(
    new Blob([new Uint8Array([1])], { type: 'image/png' }),
    new Blob([new Uint8Array([2])], { type: 'image/png' }),
  );
  assert.equal(created.length, 2);
  revokeLookImageObjectUrls(pair);
  assert.deepEqual(revoked, [pair.a, pair.b]);
  revokeLookImageObjectUrls(null);
  assert.equal(revoked.length, 2);
} finally {
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
}

console.log('[look-image-comparison-ui:behavior] bouton, précondition, dialogue modal et révocation d’Object URL vérifiés.');
