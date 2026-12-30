import { clipExtension, recordClip } from '../src/app/useClipRecording.ts';
import { clipSize, fitFrame } from '../src/app/clipFrame.ts';
import { captureStudioPhoto } from '../src/app/sceneActions.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTOSAVE_KEY, SCENE_RENDER_NEUTRAL, createSceneDocument, createShareUrl, serializeSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';
import { framingOffset, parametersFromScene, readStudioScene, sceneWithParameter } from '../src/app/sceneState.ts';
import { PARAMETERS } from '../src/app/parameters.ts';
import { createSceneSaves, MAX_STUDIO_SLOT_LENGTH, sceneSlotKey } from '../src/app/sceneSaves.ts';
import { STUDIO_SCENES, studioSceneEditState } from '../src/app/scenes/catalogue.ts';
import { cameraPosesEqual, watchSceneCamera } from '../src/app/sceneCamera.ts';
import { PRESETS } from '../src/core/presets.ts';
import { matchesWindPreset, sceneWithWind, windPresetPatch, windPresetsFor } from '../src/app/windPresets.ts';

const base = 'http://localhost:5209/next.html';
const store = (document) => ({ getItem: (key) => key === AUTOSAVE_KEY && document ? serializeSceneDocument(document) : null });

test('scene admission: link > autosave > default, before GPU creation', () => {
  const saved = createSceneDocument('torche', 'S');
  const linked = createSceneDocument('bougie', 'L');
  linked.flow.buoyancy = 2;
  linked.render.lightSteps = 8;
  assert.deepEqual(readStudioScene(createShareUrl(linked, base), { getItem: () => assert.fail('link must take precedence') }), { document: linked, scene: null, message: '', startupTierEligible: false });
  assert.deepEqual(readStudioScene(base, store(saved)), { document: saved, scene: null, message: '', startupTierEligible: false });
  assert.deepEqual(readStudioScene(base, store(null)), { document: createSceneDocument(), scene: null, message: '', startupTierEligible: true });
  assert.deepEqual(readStudioScene(`${base}?preset=torche&tier=S`, store(saved)).document, saved);
  assert.deepEqual(readStudioScene(`${base}?preset=bois&tier=M`, store(saved)).document, createSceneDocument());
});

test('corrupt link, corrupt autosave and blocked storage recover with a French nonblocking notice', () => {
  for (const [url, storage] of [[`${base}?preset=torche&tier=S#flame-core-v1=bad`, store(createSceneDocument('torche'))],
    [base, { getItem: () => '{' }], [base, { getItem: () => { throw new Error('blocked'); } }]]) {
    const result = readStudioScene(url, storage);
    assert.deepEqual(result.document, createSceneDocument());
    assert.match(result.message, /Scène par défaut chargée/);
    assert.match(result.message, /invalide|corrompu|impossible/);
  }
});

test('C84: versioned slots reject a corrupt envelope and fall back to their own legacy document', () => {
  const document = { ...createSceneDocument('cabane', 'S'), render: { exposure: 3.5 } };
  const original = serializeSceneDocument(document);
  const key = 'flame-studio:scene:v1:preset:cabane';
  const records = new Map([[AUTOSAVE_KEY, original]]);
  const storage = { getItem: (key) => records.get(key) ?? null };
  const entry = { version: 1, revision: { time: 1, tab: 'e'.repeat(32) }, document };
  for (const invalid of [null, { ...entry, version: 2 }, { ...entry, unknown: true }, { ...entry, revision: { ...entry.revision, time: -1 } },
    { ...entry, revision: { ...entry.revision, tab: 'bad' } }, { ...entry, document: { ...document, render: { exposure: 100 } } }]) {
    const raw = JSON.stringify(invalid);
    records.set(key, raw);
    assert.equal(readStudioScene(`${base}?preset=cabane`, storage).document.render.exposure, 3.5);
    assert.equal(records.get(AUTOSAVE_KEY), original);
    assert.equal(records.get(key), raw);
    assert.equal(readStudioScene(`${base}?preset=bois`, storage).document.preset, 'bois');
  }
});

test('C166: oversized slots skip JSON parsing and keep legacy recovery read-only', (t) => {
  const document = createSceneDocument('bois', 'S');
  const key = sceneSlotKey(document.preset);
  const original = serializeSceneDocument(document);
  const parse = t.mock.method(JSON, 'parse');
  for (const [prefix, limit, message] of [
    ['{"version":2}', MAX_STUDIO_SLOT_LENGTH, /version plus récente/],
    ['{"version":2}', MAX_STUDIO_SLOT_LENGTH + 1, /trop volumineuse/],
    ['{', MAX_STUDIO_SLOT_LENGTH + 1, /trop volumineuse/],
  ]) {
    const raw = prefix.padEnd(limit);
    const storage = {
      getItem: (name) => name === key ? raw : name === AUTOSAVE_KEY ? original : null,
      setItem: t.mock.fn(),
    };
    const saves = createSceneSaves(storage);
    parse.mock.resetCalls();
    const view = saves.inspect(document.preset);
    assert.deepEqual(view.document, document);
    assert.match(view.message, message);
    assert.equal(view.slot.readOnly, raw);
    saves.accept(view);
    const draft = saves.save({ ...document, tier: 'M' });
    assert.equal(draft.status, 'session');
    assert.equal(draft.view.document.tier, 'M');
    assert.match(draft.view.message, message);
    assert.equal(draft.view.slot.readOnly, raw);
    assert.equal(storage.setItem.mock.callCount(), 0);
    const envelopeCalls = parse.mock.calls.filter(({ arguments: [text] }) => text === raw);
    assert.equal(envelopeCalls.length, limit === MAX_STUDIO_SLOT_LENGTH ? 2 : 0);
  }
});

test('C84: catalogue saves and recipe saves stay independent, including a legacy catalogue edit', () => {
  const scene = STUDIO_SCENES[0];
  const url = `${base}?scene=${scene.id}&tier=S`;
  const authored = { ...createSceneDocument(scene.preset, 'S'), camera: { ...scene.camera, fov: 42 } };
  const original = serializeSceneDocument(authored);
  const entryState = studioSceneEditState(scene, authored);
  const records = new Map([[AUTOSAVE_KEY, original]]);
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem(key, value) { records.set(key, value); },
    removeItem(key) { records.delete(key); },
  };
  const saves = createSceneSaves(storage, entryState);
  const initial = readStudioScene(url, storage, { saves });
  assert.deepEqual(initial.document, authored);
  saves.accept(initial.slot);
  assert.equal(records.size, 1, 'reading the migration does not write');
  const edited = { ...authored, camera: { ...scene.camera, fov: 38 } };
  assert.equal(saves.save(edited, scene).status, 'saved');
  assert.throws(() => saves.save(createSceneDocument('cabane'), scene), /ne correspond pas au décor/);
  assert.throws(() => saves.save({ ...edited, render: { exposure: 100 } }, scene), /render.exposure/);
  assert.deepEqual(readStudioScene(url, storage).document, edited);
  assert.deepEqual(readStudioScene(base, storage).document, authored);
  const plain = createSceneSaves(storage);
  const view = plain.inspect(scene.preset);
  assert.deepEqual(view.document, authored);
  plain.accept(view);
  assert.equal(plain.save({ ...authored, tier: 'M' }).status, 'saved');
  assert.equal(readStudioScene(base, storage).document.tier, 'M');
  assert.equal(readStudioScene(url, storage).document.tier, 'S');
  assert.deepEqual(readStudioScene(createShareUrl(authored, url), storage).document, authored);
  records.set('unrelated', 'keep');
  assert.equal(saves.clear(), true);
  assert.deepEqual([...records], [['unrelated', 'keep']]);
});

test('C84: two successive quota drafts superseded by another tab keep the latest one recoverable', () => {
  const records = new Map();
  const shared = { getItem: (key) => records.get(key) ?? null, removeItem: (key) => { records.delete(key); } };
  const full = { ...shared, setItem() { throw new DOMException('quota', 'QuotaExceededError'); } };
  const open = { ...shared, setItem: (key, value) => { records.set(key, value); } };
  const a = createSceneSaves(full);
  const b = createSceneSaves(open);
  const withExposure = (exposure) => ({ ...createSceneDocument('cabane', 'S'), render: { ...createSceneDocument('cabane', 'S').render, exposure } });
  const edit = (saves, exposure) => { saves.accept(saves.inspect('cabane')); return saves.save(withExposure(exposure)).status; };
  assert.equal(edit(a, 3.5), 'session');
  assert.equal(edit(b, 4.5), 'saved');
  assert.equal(a.inspect('cabane').recoverableDraft?.render.exposure, 3.5);
  assert.equal(edit(a, 3.8), 'session');
  assert.equal(edit(b, 4.8), 'saved');
  const view = a.inspect('cabane');
  assert.equal(view.document?.render.exposure, 4.8);
  assert.equal(view.recoverableDraft?.render.exposure, 3.8, 'the newest local draft must stay recoverable');
});

test('C125: a shared link drops the comparison-only fireLight query and keeps the rest', () => {
  const document = createSceneDocument('bois', 'M');
  const shared = new URL(createShareUrl(document, `${base}?preset=bois&fireLight=field&tier=M`));
  assert.equal(shared.searchParams.has('fireLight'), false);
  assert.deepEqual([shared.searchParams.get('preset'), shared.searchParams.get('tier')], ['bois', 'M']);
  assert.deepEqual(readStudioScene(shared.href, store(null)).document, document);
  assert.equal(createShareUrl(document, `${base}?preset=bois`), createShareUrl(document, `${base}?preset=bois&fireLight=point`));
  assert.equal(new URL(createShareUrl(document, `${base}?fireLight=point&label=feu%20visuel&x=a+b`)).search, '?label=feu%20visuel&x=a+b', 'kept pairs are not re-encoded');
  assert.equal(new URL(createShareUrl(document, `${base}?fireLight=field`)).search, '');
});

test('C126: a shared link drops the comparison-only heatHaze query too', () => {
  const document = createSceneDocument('bois', 'M');
  const shared = new URL(createShareUrl(document, `${base}?preset=bois&heatHaze=off&tier=M&fireLight=point`));
  assert.deepEqual([shared.searchParams.has('heatHaze'), shared.searchParams.has('fireLight')], [false, false]);
  assert.equal(shared.search, '?preset=bois&tier=M');
  assert.deepEqual(readStudioScene(shared.href, store(null)).document, document);
  assert.equal(createShareUrl(document, `${base}?preset=bois`), createShareUrl(document, `${base}?preset=bois&heatHaze=on`));
  assert.equal(new URL(createShareUrl(document, `${base}?heatHaze=on`)).search, '');
  // A kept key that starts with a literal `?` keeps it once the comparison keys before it are dropped
  // (the `search` setter swallows one leading `?`), whichever key is dropped and wherever it stood.
  assert.equal(new URL(createShareUrl(document, `${base}?heatHaze=off&?flag=a%20b`)).search, '??flag=a%20b');
  assert.equal(new URL(createShareUrl(document, `${base}?fireLight=point&?flag=a%20b&x=1`)).search, '??flag=a%20b&x=1');
  assert.equal(new URL(createShareUrl(document, `${base}??flag=a%20b&heatHaze=off`)).search, '??flag=a%20b');
  // Untouched when nothing is dropped.
  assert.equal(new URL(createShareUrl(document, `${base}??flag=a%20b`)).search, '??flag=a%20b');
});

test('C178: a shared link drops the trial smoke query too', () => {
  const document = createSceneDocument('bois', 'M');
  const shared = new URL(createShareUrl(document, `${base}?preset=bois&fumee=on&tier=M`));
  assert.equal(shared.searchParams.has('fumee'), false); assert.equal(shared.searchParams.get('tier'), 'M');
});

test('C167: a shared link drops the comparison-only detailFlow query too', () => {
  const document = createSceneDocument('bois', 'M');
  const shared = new URL(createShareUrl(document, `${base}?preset=bois&detailFlow=on&tier=M`));
  assert.equal(shared.searchParams.has('detailFlow'), false);
  assert.equal(shared.search, '?preset=bois&tier=M');
  assert.equal(createShareUrl(document, `${base}?preset=bois`), createShareUrl(document, `${base}?preset=bois&detailFlow=off`));
});

test('C127: a shared link drops the comparison-only detailNoise query too', () => {
  const document = createSceneDocument('bois', 'M');
  const shared = new URL(createShareUrl(document, `${base}?preset=bois&detailNoise=volume&tier=M&heatHaze=off`));
  assert.deepEqual([shared.searchParams.has('detailNoise'), shared.searchParams.has('heatHaze')], [false, false]);
  assert.equal(shared.search, '?preset=bois&tier=M');
  assert.deepEqual(readStudioScene(shared.href, store(null)).document, document);
  assert.equal(createShareUrl(document, `${base}?preset=bois`), createShareUrl(document, `${base}?preset=bois&detailNoise=lattice`));
  assert.equal(new URL(createShareUrl(document, `${base}?detailNoise=volume`)).search, '');
  // The source of the detail noise is a setting of the profile: no scene document carries it.
  assert.ok(!JSON.stringify(document).includes('attice'));
});

test('Expert edits preserve explicit document values independently of adaptive render settings', () => {
  const original = createSceneDocument('bois', 'M');
  const descriptor = PARAMETERS.find((p) => p.section === 'render' && p.key === 'renderScale');
  const next = sceneWithParameter(original, descriptor, 0.9);
  // C75/C76 + scaling keys: a new scene carries the recipe's TSL-only render keys explicitly; nothing else.
  const recipeKeys = { ...SCENE_RENDER_NEUTRAL, fireGlow: 0.25, fireGlowRadius: 16, edgeFade: 1, edgeFadeCells: 10, sharpen: 1 };
  assert.deepEqual(original.render, recipeKeys);
  assert.deepEqual(next.render, { renderScale: 0.9, ...recipeKeys });
  assert.equal(parametersFromScene(next)['render.renderScale'], 0.9);
  const shared = readStudioScene(createShareUrl(next, base), store(null)).document;
  assert.deepEqual(shared, next);
});

test('C75/C76: studio admission reads an old scene neutral, a new scene with the recipe, a saved scene identically', () => {
  const neutral = { ...SCENE_RENDER_NEUTRAL };
  // Autosave and link written before C75 (render {}): the new keys are neutral, the recipe's others stay.
  const old = JSON.stringify({ version: 1, preset: 'bois', tier: 'M', combustion: {}, flow: { drag: 0.4 }, render: {}, camera: createSceneDocument('bois').camera });
  const fromAutosave = readStudioScene(base, { getItem: (key) => key === AUTOSAVE_KEY ? old : null }).document;
  assert.deepEqual(fromAutosave.render, neutral);
  assert.equal(fromAutosave.flow.drag, 0.4);
  const fromLink = readStudioScene(`${base}#flame-core-v1=${Buffer.from(old).toString('base64url')}`, store(null)).document;
  assert.deepEqual(fromLink, fromAutosave);
  // An Expert edit then a save keep the neutral values explicit: the old scene stays neutral.
  const edited = sceneWithParameter(fromAutosave, PARAMETERS.find((p) => p.section === 'render' && p.key === 'exposure'), 2);
  assert.deepEqual(readStudioScene(base, store(edited)).document.render, { exposure: 2, ...neutral });
  // No autosave: the default scene and a recipe from the query carry their recipe values.
  assert.equal(readStudioScene(base, store(null)).document.render.sharpen, 1);
  assert.deepEqual(readStudioScene(`${base}?preset=bougie`, store(null)).document.render, neutral);
  const corridor = readStudioScene(`${base}?preset=couloir`, store(null)).document;
  assert.deepEqual([corridor.render.edgeFade, corridor.render.edgeFadeCells], [1, 6]);
  // Saved then reopened: the same document.
  assert.deepEqual(readStudioScene(base, store(corridor)).document, corridor);
});

test('framing uses measured occupied height, with a finite 0–0.3 bound', () => {
  for (const [height, bottomTop] of [[900, 640], [600, 420], [812, 580]]) {
    assert.equal(framingOffset(height, bottomTop), (height - bottomTop) / (2 * height));
  }
  assert.equal(framingOffset(600, -100), 0.3);
  assert.equal(framingOffset(900, 1000), 0);
  assert.equal(framingOffset(0, 0), 0);
  assert.equal(framingOffset(NaN, 100), 0);
});

test('camera persists once 500 ms after orbit/damping, and cancels stale callbacks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = new Map();
  const controls = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { assert.equal(listeners.get(name), callback); listeners.delete(name); },
  };
  let pose = createSceneDocument().camera;
  const saves = [];
  const watch = watchSceneCamera({ controls, getCameraPose: () => pose }, (camera) => saves.push(camera));
  const emit = (name) => listeners.get(name)();
  emit('change'); t.mock.timers.tick(1000);
  assert.equal(saves.length, 0, 'programmatic camera changes never autosave');
  emit('start'); emit('end'); emit('change'); t.mock.timers.tick(1000);
  assert.equal(saves.length, 0, 'a click without movement does not arm later projection changes');
  emit('start'); emit('change'); t.mock.timers.tick(2000);
  assert.equal(saves.length, 0, 'never while gesturing');
  emit('end'); t.mock.timers.tick(400); emit('change');
  t.mock.timers.tick(499); assert.equal(saves.length, 0);
  pose = { ...pose, fov: 45 };
  t.mock.timers.tick(1); assert.deepEqual(saves, [pose]);
  emit('start'); emit('change'); emit('end'); watch.cancel(); t.mock.timers.tick(1000); assert.equal(saves.length, 1);
  emit('start'); emit('change'); emit('end'); watch.flush(); assert.equal(saves.length, 2);
  emit('start'); emit('change'); emit('end'); watch.dispose(); t.mock.timers.tick(1000);
  assert.equal(saves.length, 2); assert.equal(listeners.size, 0);
});

test('keyboard orbit and zoom keys on the canvas are camera edits; other keys are not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controls = { enabled: true, addEventListener() {}, removeEventListener() {} };
  const keyListeners = [];
  const canvas = { addEventListener: (name, callback) => { if (name === 'keydown') keyListeners.push(callback); }, removeEventListener() {} };
  let pose = createSceneDocument().camera;
  const saves = [];
  const watch = watchSceneCamera({ controls, getCameraPose: () => pose }, (camera) => saves.push(camera), canvas);
  const press = (key, extra = {}) => keyListeners.forEach((listener) => listener({ key, altKey: false, ctrlKey: false, metaKey: false, ...extra }));
  for (const key of ['a', 'Enter', ' ', '1']) press(key);
  press('+', { metaKey: true });
  t.mock.timers.tick(1000); assert.equal(saves.length, 0, 'unrelated keys and browser zoom shortcuts are not camera edits');
  for (const [index, key] of ['+', '=', '-', '−', 'ArrowLeft'].entries()) {
    pose = { ...pose, fov: 40 + index };
    press(key); t.mock.timers.tick(500);
    assert.equal(saves.length, index + 1, `${key} commits the pose`);
  }
  watch.dispose();
});

test('camera comparison ignores spherical round-off and retains real orbit/zoom/pan/FOV changes', () => {
  const pose = createSceneDocument().camera;
  // Spherical round-trip noise of the default recipe's camera, whatever its pose.
  const roundOff = pose.position.map((v, i) => v + [-5e-15, -7e-16, -6.8e-15][i]);
  assert.equal(cameraPosesEqual(pose, { ...pose, position: roundOff }), true);
  const [x, y, z] = pose.position, [tx, ty, tz] = pose.target;
  for (const changed of [{ ...pose, fov: pose.fov + 1 }, { ...pose, position: [x + 0.01, y, z] }, { ...pose, target: [tx, ty + 0.01, tz] }]) {
    assert.equal(cameraPosesEqual(pose, changed), false);
  }
});

test('Photo HD snapshots the larger fluid canvas, restores immediately, also on error', async () => {
  const events = [];
  let encode;
  const canvas = { width: 960, height: 540, toBlob(callback) { events.push('snapshot'); encode = callback; } };
  const core = { renderProfile: 'fluid', renderFrame() { events.push('draw'); },
    renderer: { getPixelRatio: () => 1, setPixelRatio: (value) => events.push(value) } };
  const photo = captureStudioPhoto(canvas, core);
  assert.deepEqual(events, [2, 'draw', 'snapshot', 1]);
  encode(new Blob(['png'])); assert.equal((await photo).size, 3);
  core.renderFrame = () => { throw new Error('lost'); };
  events.length = 0;
  await assert.rejects(captureStudioPhoto(canvas, core), /rendu/);
  assert.deepEqual(events, [2, 1]);
  core.renderProfile = 'balanced';
  events.length = 0;
  await assert.rejects(captureStudioPhoto(canvas, core), /rendu/);
  assert.deepEqual(events, []);
  // An HDR image goes back to SDR for the PNG, then shines again, also on error.
  core.holdSdr = (on) => events.push(on);
  await assert.rejects(captureStudioPhoto(canvas, core), /rendu/);
  core.renderFrame = () => { events.push('draw'); };
  const flat = captureStudioPhoto(canvas, core); encode(new Blob(['png'])); await flat;
  assert.deepEqual(events, [true, false, true, 'draw', 'snapshot', false]);
});

test('C232a the film has a standard, even size the machine already draws, and fits whole in the free area', () => {
  assert.deepEqual(clipSize('large', 390 * 844), { width: 1280, height: 720 });
  assert.deepEqual(clipSize('vertical', 1280 * 800), { width: 720, height: 1280 });
  assert.deepEqual(clipSize('large', 1728 * 1000), { width: 1920, height: 1080 });
  assert.deepEqual(clipSize('vertical', 3840 * 2160), { width: 1080, height: 1920 });
  for (const format of ['large', 'vertical']) for (const area of [{ left: 12, top: 80, right: 1268, bottom: 650 }, { left: 12, top: 120, right: 378, bottom: 630 }, { left: 0, top: 0, right: 5000, bottom: 5000 }]) {
    const size = clipSize(format, 1e6), box = fitFrame(size, area);
    assert.ok(box.scale <= 1 && box.left >= area.left - 1e-6 && box.top >= area.top - 1e-6 && box.left + box.width <= area.right + 1e-6 && box.top + box.height <= area.bottom + 1e-6);
    assert.ok(Math.abs(box.width / box.height - size.width / size.height) < 1e-9);
    assert.ok(Math.abs(box.left - area.left - (area.right - box.left - box.width)) < 1e-6, 'centred');
  }
  assert.equal(clipExtension('video/mp4;codecs=avc1.640028,mp4a.40.2'), 'mp4'); assert.equal(clipExtension('video/webm'), 'webm');
});

test('WebM waits for final data, releases tracks on stop, cancellation, codec refusal and error', async (t) => {
  let recorder, stops = 0, constructorFails = false, startFails = false;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaRecorder');
  t.after(() => { if (original) Object.defineProperty(globalThis, 'MediaRecorder', original); else delete globalThis.MediaRecorder; });
  globalThis.MediaRecorder = class {
    state = 'inactive';
    constructor(_stream, { mimeType }) {
      assert.equal(mimeType, 'video/webm');
      if (constructorFails) throw Error('codec');
      recorder = this;
    }
    start() { if (startFails) throw Error('start'); this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  };
  const canvas = { captureStream(fps) { assert.equal(fps, 30); return { getTracks: () => [{ stop() { stops++; } }] }; } };
  const completed = [], errors = [];
  const start = (signal = new AbortController().signal) => recordClip(canvas, 'video/webm', signal,
    (blob) => completed.push(blob), (error) => errors.push(error));
  const stop = start();
  recorder.ondataavailable({ data: new Blob(['first']) });
  stop(); stop(); assert.equal(completed.length, 0);
  recorder.ondataavailable({ data: new Blob(['last']) });
  recorder.onstop();
  assert.equal(await completed[0].text(), 'firstlast');
  assert.equal(completed[0].type, 'video/webm');
  const abort = new AbortController();
  start(abort.signal); abort.abort(); abort.abort();
  assert.equal(recorder.onstop, null);
  start(); recorder.onerror();
  start()(); recorder.onstop();
  assert.equal(errors.length, 2);
  // C232a: the sound track is part of the stream, and is released with it.
  const tracks = [{ stop() { stops++; } }], sound = { stop() { stops += 100; } };
  recordClip({ captureStream: () => ({ getTracks: () => tracks, addTrack: (t) => tracks.push(t) }) }, 'video/webm', new AbortController().signal, (blob) => completed.push(blob), () => {}, sound)();
  recorder.ondataavailable({ data: new Blob(['sound']) }); recorder.onstop();
  assert.equal(stops, 105); assert.equal(await completed.pop().text(), 'sound'); stops = 4;
  constructorFails = true; assert.throws(() => start(), /codec/);
  constructorFails = false; startFails = true; assert.throws(() => start(), /start/);
  assert.equal(stops, 6);
  assert.equal(completed.length, 1);
});

test('C122: les préréglages couvrent les dix recettes et respectent l’orientation', () => {
  const expected = {
    bougie: [[0.05, 0], [0.1, 0.3], [0.35, 0.5]],
    bois: [[0.6, 0], [1, 3], [4, 6]],
    torche: [[0.4, 0], [0.65, 1.9], [2.5, 3.8]],
    brasier: [[0.6, 0], [1, 3], [4, 6]],
    lance: [[0.4, 0], [0.65, 1.9], [2.5, 3.8]],
    fumee: [[0.15, 0], [0.25, 0.8], [1, 1.5]],
    cabane: [[0.55, 0], [0.9, 2.6], [3.5, 5.3]],
    festival: [[0.4, 0], [0.65, 1.9], [2.5, 3.8]],
    couloir: [[0.25, 0], [0.4, 1.1], [1.5, 2.3]],
    arene: [[0.5, 0], [0.8, 2.4], [3.25, 4.9]],
    tornade: [[0.55, 0], [0.9, 2.6], [3.5, 5.3]],
    chalumeau: [[0.25, 0], [0.4, 1.1], [1.5, 2.3]],
    explosion: [[0.2, 0], [0.35, 1], [1.3, 2]],
    jet: [[0.4, 0], [0.7, 2], [2.7, 4.1]],
  };
  const reference = [2, -3, 5];
  const closeTo = (actual, value) => assert.ok(Math.abs(actual - value) < 1e-8, `${actual} ≠ ${value}`);
  for (const recipe of PRESETS) {
    const profiles = windPresetsFor(recipe);
    assert.deepEqual(profiles.map(profile => profile.label), ['Calme', 'Brise', 'Rafales', 'Tempête']);
    assert.deepEqual(profiles.map(({ strength, intensity }) => [strength, intensity]), [[0, 0], ...expected[recipe.id]]);
    for (const [index, profile] of profiles.entries()) {
      const { wind, gust } = windPresetPatch(profile, reference, true);
      closeTo(Math.hypot(...wind), profile.strength);
      wind.forEach((value, axis) => closeTo(value, reference[axis] / Math.hypot(...reference) * profile.strength));
      if (index < 2) assert.equal(gust, undefined);
      else {
        gust.peak.forEach((value, axis) => closeTo(value, reference[axis] / Math.hypot(...reference) * profile.intensity));
        const { peak, ...timing } = gust;
        assert.deepEqual(timing, index === 2
          ? { frequency: 18, spread: 20, variation: 35, durationVariation: 25, gapVariation: 35 }
          : { frequency: 38, spread: 40, variation: 45, durationVariation: 55, gapVariation: 60 });
      }
      assert.deepEqual(windPresetPatch(profile, reference, false), { wind, gust: undefined });
      const current = { ...profile, wind, peak: gust?.peak, strength: Math.hypot(...wind), intensity: gust ? Math.hypot(...gust.peak) : 0 };
      assert.deepEqual(profiles.filter(candidate => matchesWindPreset(candidate, current, true)), [profile]);
      for (const key of ['strength', 'intensity', 'frequency', 'spread', 'variation', 'durationVariation', 'gapVariation']) {
        assert.equal(matchesWindPreset(profile, { ...current, [key]: profile[key] + 1 }, true), false, key);
      }
      assert.equal(matchesWindPreset(profile, { ...current, frequency: profile.frequency + 1 }, false), true);
    }
  }
});

test('C122: le pic de Tempête doit suivre le vent de fond', () => {
  const profile = windPresetsFor(PRESETS.find(recipe => recipe.id === 'brasier')).at(-1);
  const current = { ...profile, wind: [4, 0, 0] };
  assert.equal(matchesWindPreset(profile, { ...current, peak: [0, 0, 6] }, true), false, 'pic orthogonal');
  assert.equal(matchesWindPreset(profile, { ...current, peak: [-6, 0, 0] }, true), false, 'pic opposé');
  assert.equal(matchesWindPreset(profile, { ...current, peak: [6, 1e-10, 0] }, true), true, 'écart numérique');
  assert.equal(matchesWindPreset(profile, { ...current, wind: [0, -4, 0], peak: [0, -6, 0] }, true), true, 'rotation commune');
});

test('C122: un préréglage produit une seule écriture v1 contenant le vent et les rafales', () => {
  const profile = windPresetsFor(PRESETS.find(recipe => recipe.id === 'brasier')).at(-1);
  const original = createSceneDocument('brasier', 'S');
  original.flow = { drag: 0.2, wind: [0, -2, 0] };
  const { wind, gust } = windPresetPatch(profile, original.flow.wind, true);
  let saved;
  const writes = [];
  const storage = {
    getItem: key => key === 'flame-studio:scene:v1:preset:brasier' ? saved ?? null : null,
    setItem(key, value) { writes.push(key); saved = value; },
  };
  const saves = createSceneSaves(storage);
  saves.accept(saves.inspect('brasier'));
  const next = sceneWithWind(original, wind, gust);
  assert.equal(saves.save(next).status, 'saved');
  assert.deepEqual(writes, ['flame-studio:scene:v1:preset:brasier']);
  assert.deepEqual(saves.inspect('brasier').document, next);
  assert.deepEqual(JSON.parse(saved).document, { ...original, flow: { drag: 0.2, wind }, gust });
  assert.deepEqual(original.flow.wind, [0, -2, 0]);
  assert.deepEqual(wind, [0, -4, 0]);
  assert.deepEqual(sceneWithWind(next, [0, 0, 0]), { ...original, flow: { drag: 0.2, wind: [0, 0, 0] } });
});

test('un autosave Bois avec une ancre de décor ouvre le slot Pièce et y relit les réglages', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const moved = validateSceneDocument({
    ...createSceneDocument('bois', 'S'), render: { exposure: 2 },
    obstacles: { 'decor-piece': [0.21, 0.17, -0.15] },
  });
  const scene = STUDIO_SCENES.find(({ id }) => id === 'piece');
  storage.setItem(AUTOSAVE_KEY, serializeSceneDocument(moved));
  const saves = createSceneSaves(storage);
  const restored = readStudioScene(`${base}?preset=bois`, storage, { saves });
  assert.equal(restored.scene, scene);
  assert.equal(restored.slot.key, sceneSlotKey('bois', scene));
  assert.equal(restored.document.render.exposure, 2);
  assert.equal(restored.startupTierEligible, false);
  assert.equal(readStudioScene(`${base}?scene=piece`, storage).document.render.exposure, 2);
  saves.accept(restored.slot);
  const edited = { ...restored.document, render: { ...restored.document.render, exposure: 3 } };
  assert.equal(saves.save(edited, restored.scene).status, 'saved');
  assert.equal(readStudioScene(`${base}?preset=bois`, storage).document.render.exposure, 3);
  assert.equal(storage.getItem(AUTOSAVE_KEY), serializeSceneDocument(moved));
});
