import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  LOOK_IMAGE_PIXEL_COMPARE_METHOD,
  compareRgba8,
} from '../src/diagnostics/lookImagePixelCompare.ts';

const same = new Uint8ClampedArray([10, 20, 30, 255, 1, 2, 3, 4]);
assert.deepEqual(compareRgba8(same, new Uint8ClampedArray(same), 2, 1), {
  method: LOOK_IMAGE_PIXEL_COMPARE_METHOD,
  width: 2,
  height: 1,
  byteCount: 8,
  pixelCount: 2,
  maxAbs: 0,
  meanAbs: 0,
  differingChannels: 0,
  identical: true,
});

const shifted = new Uint8ClampedArray([10, 20, 40, 255, 1, 2, 3, 4]);
const delta = compareRgba8(same, shifted, 2, 1);
assert.equal(delta.identical, false);
assert.equal(delta.maxAbs, 10);
assert.equal(delta.differingChannels, 1);
assert.equal(delta.meanAbs, 10 / 8);

const source = await readFile(new URL('../src/diagnostics/lookImagePixelCompare.ts', import.meta.url), 'utf8');
assert.match(source, /createImageBitmap/);
assert.match(source, /Never call from the frame loop/);
assert.doesNotMatch(source, /mapAsync|copyTextureToBuffer|getMappedRange/);

const api = await readFile(new URL('../src/hooks/useFlameLabTestApi.ts', import.meta.url), 'utf8');
assert.match(api, /captureLookImagePair/);
assert.match(api, /comparePngBlobs/);

console.log('[look-image-pixel-compare:behavior] L1 identique, delta connu et wiring API vérifiés.');
