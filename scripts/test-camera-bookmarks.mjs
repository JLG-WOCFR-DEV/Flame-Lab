import assert from 'node:assert/strict';
import {
  CAMERA_BOOKMARKS_STORAGE_KEY,
  loadCameraBookmarks,
  parsePlanarCameraBookmark,
  parseVolumeCameraBookmark,
  planarBookmarkFromRoi,
  saveCameraBookmarks,
} from '../src/workbench/cameraBookmarks.ts';

assert.equal(parseVolumeCameraBookmark(null), null);
assert.equal(parseVolumeCameraBookmark({ kind: 'planar2d' }), null);

const volume = parseVolumeCameraBookmark({
  kind: 'volume3d',
  position: [1, 2, 3],
  target: [0, 1, 0],
  fov: 48,
  freeFly: true,
});
assert.equal(volume?.kind, 'volume3d');
assert.deepEqual(volume?.position, [1, 2, 3]);
assert.equal(volume?.freeFly, true);

const planar = parsePlanarCameraBookmark({
  kind: 'planar2d',
  centerU: 0.2,
  centerV: 0.8,
  scale: 2.5,
});
assert.equal(planar?.kind, 'planar2d');
assert.equal(planar?.scale, 2.5);

const fromRoi = planarBookmarkFromRoi({ centerU: 2, centerV: -1, scale: 99 });
assert.ok(fromRoi.scale <= 4);
assert.ok(fromRoi.centerU >= 0 && fromRoi.centerU <= 1);

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
  },
};

const empty = loadCameraBookmarks();
assert.equal(empty.volume.a, null);
saveCameraBookmarks({
  volume: { a: volume, b: null, c: null },
  planar: { a: planar, b: null, c: null },
});
const reloaded = loadCameraBookmarks();
assert.equal(reloaded.volume.a?.kind, 'volume3d');
assert.equal(reloaded.planar.a?.scale, 2.5);
assert.equal(store.get(CAMERA_BOOKMARKS_STORAGE_KEY).includes('volume3d'), true);

store.set(CAMERA_BOOKMARKS_STORAGE_KEY, '{not-json');
const corrupted = loadCameraBookmarks();
assert.equal(corrupted.volume.a, null);

console.log('[camera-bookmarks:behavior] parse, persist, corruption verified.');
