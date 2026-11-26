// C15: preview lifecycle/races using CPU DOM doubles, not browser/pixel evidence.
import assert from 'node:assert/strict';
import { createPreparationPreview, PREVIEW_ATLAS, previewKeyframes } from '../src/app/preparationPreview.ts';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const frames = new Map();
let nextFrame = 0;
globalThis.requestAnimationFrame = (fn) => { frames.set(++nextFrame, fn); return nextFrame; };
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
const paint = () => { const callbacks = [...frames.values()]; frames.clear(); for (const fn of callbacks) fn(); };
const motion = Object.assign(new EventTarget(), { matches: false });
globalThis.matchMedia = () => motion;
let decodes = [], animations = [];
const element = (tag) => ({
  tag, dataset: {}, style: {}, children: [],
  setAttribute() {}, removeAttribute() {},
  append(child) { this.children.push(child); },
  remove() { this.removed = true; },
  decode() { const d = deferred(); decodes.push(d); return d.promise; },
  animate(_frames, options) {
    const done = deferred();
    const a = { options, playState: 'running', finished: done.promise, currentTime: 0,
      pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; },
      cancel() { this.playState = 'idle'; done.reject(new Error('cancelled')); }, finish: done.resolve };
    // Browser animations have no unhandled rejection when not awaiting finished.
    a.finished.catch(() => {});
    animations.push(a);
    return a;
  },
});
globalThis.document = Object.assign(new EventTarget(), { hidden: false, createElement: element });
const parent = element('div');
const sidecar = JSON.parse(await readFile(new URL('./fixtures/preparation-atlases.json', import.meta.url), 'utf8'));
for (const id of Object.values(PREVIEW_ATLAS)) {
  const atlas = sidecar.entries.find((e) => e.id === id);
  assert.deepEqual([atlas?.columns, atlas?.rows, atlas?.frameCount, atlas?.fps, atlas?.dimensions], [8, 6, 48, 16, [3072, 2304]]);
  // The shipped files must be the ones whose provenance is recorded.
  for (const asset of [atlas, atlas.card]) {
    const bytes = await readFile(new URL(`../public${asset.src}`, import.meta.url));
    assert.deepEqual([bytes.length, createHash('sha256').update(bytes).digest('hex')], [asset.byteLength, asset.sha256], `${asset.src}: différent du manifeste`);
  }
}
const keyframes = previewKeyframes();
assert.equal(new Set(keyframes.slice(0, -1).map((f) => f.transform)).size, 48);
assert.equal(keyframes[48].transform, keyframes[0].transform);

const preview = createPreparationPreview(parent, 'bois');
assert.equal(preview.element.dataset.state, 'loading');
let painted = false;
void preview.painted.then(() => { painted = true; });
decodes.at(-1).resolve(); await tick();
assert.equal(preview.element.dataset.state, 'visible');
assert.equal(painted, false);
paint(); await tick(); assert.equal(painted, false);
paint(); await preview.painted; assert.equal(painted, true);
const animated = animations.at(-1);
assert.equal(animated.playState, 'running');
motion.matches = true; motion.dispatchEvent(new Event('change'));
assert.equal(animated.playState, 'paused'); assert.equal(animated.currentTime, 0);
motion.matches = false; motion.dispatchEvent(new Event('change'));
assert.equal(animated.playState, 'running');
document.hidden = true; document.dispatchEvent(new Event('visibilitychange'));
assert.equal(animated.playState, 'paused');
document.hidden = false; document.dispatchEvent(new Event('visibilitychange'));
assert.equal(animated.playState, 'running');

preview.hide(); const fading = animations.at(-1);
assert.equal(preview.element.dataset.state, 'fading');
preview.show('bougie');
fading.finish(); await tick();
assert.equal(preview.element.dataset.state, 'loading', 'old fade cannot hide a newer recipe');
preview.show('torche');
const stale = decodes.at(-2), fresh = decodes.at(-1);
stale.resolve(); await tick();
assert.equal(preview.element.dataset.state, 'loading', 'stale decode never reveals the wrong recipe');
fresh.resolve(); await tick(); paint(); paint();
assert.equal(preview.element.dataset.preset, 'torche');
preview.freeze(); assert.equal(animations.at(-1).playState, 'paused');
preview.show('lance');
decodes.at(-1).reject(new Error('404')); await tick();
assert.equal(preview.element.dataset.state, 'unavailable', 'missing atlas leaves simulation available');
preview.show('bois');
const late = decodes.at(-1), beforeDispose = animations.length;
preview.dispose(); preview.dispose();
late.resolve(); await tick(); paint(); paint();
assert.equal(preview.element.removed, true);
assert.equal(animations.length, beforeDispose, 'late decode after unmount cannot animate');
assert.equal(frames.size, 0);
const reduced = createPreparationPreview(parent, 'bougie');
motion.matches = true;
decodes.at(-1).resolve(); await tick(); paint(); paint();
assert.equal(animations.at(-1).playState, 'paused');
reduced.hide(); assert.equal(reduced.element.dataset.state, 'hidden', 'reduced motion skips the fade');
reduced.dispose();
// C52: the cabin has no generated preview yet; preparation shows none and never waits for one.
assert.equal(PREVIEW_ATLAS.cabane, undefined);
const decodesBefore = decodes.length;
const cabin = createPreparationPreview(parent, 'cabane');
assert.equal(cabin.element.dataset.state, 'unavailable');
assert.equal(decodes.length, decodesBefore, 'no image request without an atlas');
await cabin.painted;
cabin.show('bois'); assert.equal(cabin.element.dataset.state, 'loading', 'a later recipe with an atlas still loads');
cabin.show('cabane'); decodes.at(-1).resolve(); await tick(); paint(); paint();
assert.equal(cabin.element.dataset.state, 'unavailable', 'a stale atlas decode cannot reveal the cabin');
cabin.dispose();
console.log('[app:preparation] PASS · atlas contract, 48 frames, decode/two-rAF, reduced motion, visibility, stale decode/fade, missing image, recipe without preview and idempotent disposal (CPU doubles).');
