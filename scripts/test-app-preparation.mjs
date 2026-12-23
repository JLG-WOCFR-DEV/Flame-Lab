// C15: preview lifecycle/races using CPU DOM doubles, not browser/pixel evidence.
import assert from 'node:assert/strict';
import { createPreparationPreview, PREVIEW_ATLAS, PREVIEW_SCENE_ATLAS, previewKeyframes } from '../src/app/preparationPreview.ts';
import { STUDIO_SCENES } from '../src/app/scenes/catalogue.ts';
import { LOGS_PREVIEW } from '../src/app/welcomeFire.ts';
import { PRESETS } from '../src/core/presets.ts';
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
assert.equal(sidecar.method, 'flame-core-tsl-studio-capture-v1');
assert.deepEqual(Object.keys(PREVIEW_ATLAS).sort(), PRESETS.map(({ id }) => id).sort());
// C172: the welcome logs have their own preview without being a catalogue scene.
assert.deepEqual(Object.keys(PREVIEW_SCENE_ATLAS).sort(), [...STUDIO_SCENES.map(({ id }) => id), LOGS_PREVIEW].sort());
assert.equal(PREVIEW_SCENE_ATLAS[LOGS_PREVIEW].preset, 'bois');
for (const { id, preset } of STUDIO_SCENES) assert.equal(PREVIEW_SCENE_ATLAS[id].preset, preset);
const atlases = [...Object.values(PREVIEW_ATLAS), ...Object.values(PREVIEW_SCENE_ATLAS).map(({ atlas }) => atlas)];
assert.deepEqual(sidecar.entries.map(({ id }) => id).sort(), [...new Set(atlases)].sort());
for (const atlas of sidecar.entries) {
  assert.deepEqual([atlas.columns, atlas.rows, atlas.tileSize, atlas.frameCount, atlas.fps, atlas.dimensions], [8, 6, 384, 48, 16, [3072, 2304]]);
  // The welcome logs are not an entry of the catalogue: no card.
  assert.equal(Boolean(atlas.card), atlas.id !== PREVIEW_SCENE_ATLAS[LOGS_PREVIEW].atlas, atlas.id);
  if (atlas.card) assert.deepEqual(atlas.card.dimensions, [480, 160]);
  const [x, y, width, height = width / 3] = atlas.cardCrop;
  assert.ok(width > 0 && height >= width / 3
    && x - width / 2 >= 0 && x + width / 2 <= 1
    && y - height / 2 >= 0 && y + height / 2 <= 1, `${atlas.id}: recadrage dans l’image source`);
  assert.equal(atlas.src, `/effect-library/${atlas.id}-atlas.webp`);
  if (atlas.card) assert.equal(atlas.card.src, `/effect-library/${atlas.id}-card.webp`);
  // The shipped files must be the ones whose provenance is recorded.
  for (const asset of [atlas, atlas.card].filter(Boolean)) {
    const bytes = await readFile(new URL(`../public${asset.src}`, import.meta.url));
    assert.deepEqual([bytes.length, createHash('sha256').update(bytes).digest('hex')], [asset.byteLength, asset.sha256], `${asset.src}: différent du manifeste`);
    // cwebp produces opaque, lossy WebP. Verify the dimensions in its VP8 header.
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ');
    assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], asset.dimensions, asset.src);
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
const cabin = createPreparationPreview(parent, 'cabane');
assert.equal(cabin.element.children[0].children[0].src, '/effect-library/cabane-atlas.webp');
decodes.at(-1).resolve(); await tick(); paint(); paint();
await cabin.painted;
assert.equal(cabin.element.dataset.state, 'visible');
cabin.dispose();
for (const { id, preset } of STUDIO_SCENES) {
  const scene = createPreparationPreview(parent, preset, true, id);
  const sceneImage = scene.element.children[0].children[0];
  assert.equal(sceneImage.src, `/effect-library/scene-${id}-atlas.webp`);
  assert.equal(scene.element.children[1].textContent, 'Capture du studio · préparation…');
  scene.hide();
  scene.show(preset, id);
  assert.equal(scene.element.dataset.sceneId, id);
  assert.equal(sceneImage.src, `/effect-library/scene-${id}-atlas.webp`, 'a rebuild retains the scene atlas');
  scene.show(preset, null);
  assert.equal(scene.element.dataset.sceneId, '');
  assert.equal(sceneImage.src, `/effect-library/${preset}-atlas.webp`, 'leaving a scene restores the atlas of the same preset');
  scene.dispose();
}
console.log('[app:preparation] PASS · 12 cartes et atlas, dimensions, empreintes, entrée et sortie des décors, cycle de vie (doubles DOM CPU).');
