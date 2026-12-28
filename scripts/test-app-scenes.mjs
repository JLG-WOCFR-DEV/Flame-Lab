import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STUDIO_SCENES, admitStudioScene, getStudioScene, movedStudioScene, studioSceneEditState, studioSceneUrl, withoutStudioDecorAnchor } from '../src/app/scenes/catalogue.ts';
import { BASIS_TRANSCODER_ASSETS, HD_TEXTURE_MANIFEST, shouldLoadHdTextures } from '../src/app/scenes/hdTextures.ts';
import { urlWithFire } from '../src/app/welcomeFire.ts';
import { hasScenePositions } from '../src/app/placedRecipe.ts';
import { assembleDecor, disposeDecor } from '../src/app/scenes/decor.ts';
import { createSceneSession, prepareSceneDecor } from '../src/app/scenes/session.ts';
import { OBSTACLE_LIMITS } from '../src/core/obstacles/contracts.ts';
import { applyStudioScene } from '../src/app/studioProfiles.ts';
import { createCoreHost } from '../src/app/coreHost.ts';
import { readStudioScene } from '../src/app/sceneState.ts';
import { createSceneSaves, sceneSlotKey, slotRevision } from '../src/app/sceneSaves.ts';
import { createSceneHistory } from '../src/app/sceneHistory.ts';
import { createGridSpec, DEFAULT_DOMAIN_STEPS } from '../src/core/sim/gridSpec.ts';
import { getPreset, PRESETS, presetSupportsPaddle } from '../src/core/presets.ts';
import { voxelizeObstacles } from '../src/core/obstacles/voxelize.ts';
import { AUTOSAVE_KEY, createSceneDocument, createShareUrl, serializeSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';

const base = 'http://localhost:5213/next.html';
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const model = () => { const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())); return root; };
const releaseCount = (root) => {
  const count = { geometry: 0, material: 0 };
  root.traverse((mesh) => {
    mesh.geometry?.addEventListener('dispose', () => count.geometry++);
    mesh.material?.addEventListener('dispose', () => count.material++);
  });
  return count;
};
function fakeCore() {
  const floor = new THREE.Group(); floor.name = 'core/floor';
  const scene = new THREE.Scene(); scene.add(floor);
  return { presetId: 'bois', solverForTools: { grid: createGridSpec('M', 1.8) }, scene, props: [], mask: null, events: [],
    setExtraProps(objects) { this.props = [...objects]; this.events.push(['props', objects.length]); },
    setObstacleMask(mask) { this.mask = mask; this.events.push(['mask', mask]); } };
}
function snapshots(meshes) {
  return meshes.map((mesh) => {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    const triangles = new Float64Array((index?.count ?? pos.count) * 3);
    for (let i = 0; i < triangles.length / 3; i++) {
      const v = index ? index.getX(i) : i;
      triangles.set([pos.getX(v), pos.getY(v), pos.getZ(v)], i * 3);
    }
    return { triangles, matrixWorld: [...mesh.matrixWorld.elements] };
  });
}
function sample(mask, grid, point) {
  const c = point.map((v, i) => Math.floor((v + (i === 1 ? 0 : grid.worldSize[i] / 2)) / grid.cellSize));
  return mask[c[0] + grid.dims[0] * (c[1] + grid.dims[1] * c[2])];
}

if (process.argv.includes('--browser')) {
  await browserChecks();
} else {
  test('catalogue: URL-only ids, explicit scene over autosave, compatible C6 sharing', () => {
    const fallback = createSceneDocument('torche', 'S');
    for (const scene of STUDIO_SCENES.filter((entry) => !entry.hd)) {
      const url = studioSceneUrl(`${base}?unrelated=keep#old`, scene, 'torche', 'M');
      const admitted = admitStudioScene(url, fallback);
      assert.equal(admitted.scene, scene);
      assert.equal(admitted.document.preset, scene.preset);
      assert.equal(admitted.document.tier, 'M');
      assert.deepEqual(admitted.document.camera, scene.camera);
      assert.deepEqual(admitted.document.gust, scene.draught, `${scene.id}: the air of its room`);
      assert.equal(Object.hasOwn(admitted.document, 'scene'), false);
      assert.equal(new URL(url).hash, '');
      assert.equal(new URL(url).searchParams.get('unrelated'), 'keep');
      const shared = { ...admitted.document, flow: { buoyancy: 2 } };
      assert.deepEqual(admitStudioScene(createShareUrl(shared, url), shared).document, shared);
      const edited = { ...admitted.document, combustion: { expansion: 0.9 }, camera: { ...scene.camera, fov: 42 } };
      const entry = studioSceneEditState(scene, edited);
      assert.deepEqual(admitStudioScene(url, edited, entry).document, edited, `${scene.id}: reload the edited entry`);
      assert.deepEqual(admitStudioScene(url, edited).document, admitted.document, `${scene.id}: new catalogue selection`);
      assert.deepEqual(admitStudioScene(url, { ...edited, combustion: {} }, entry).document, admitted.document,
        `${scene.id}: a different autosave with the same recipe cannot replace this decor's save`);
      assert.deepEqual(admitStudioScene(url, edited, { studioSceneEdit: { ...entry.studioSceneEdit, id: scene.id === 'piece' ? 'bougie' : 'piece' } }).document,
        admitted.document, `${scene.id}: another decor's history entry is ignored`);
      assert.equal(new URL(studioSceneUrl(url, null, scene.preset, 'S')).searchParams.has('scene'), false);
    }
    assert.equal(admitStudioScene(`${base}?scene=unknown`, fallback).scene, null);
    assert.match(admitStudioScene(`${base}?scene=unknown`, fallback).message, /inconnue/);
    assert.equal(getStudioScene('../piece'), null);
  });

  test('recipe click immediately leaves decor without restoring a foreign autosave or losing settings/camera (CPU doubles)', async () => {
    // Execute the real bar → shell → hook callbacks, with the real host, session
    // and persistence helpers. Only the GPU core and React rendering are doubled.
    const sources = await Promise.all(['PresetBar.tsx', 'AppShell.tsx', 'useFlameStudio.ts'].map(async (file) => {
      const { code } = await transformWithOxc(await readFile(new URL(`../src/app/${file}`, import.meta.url), 'utf8'), file);
      return { code, ast: parseAst(code) };
    }));
    const [bar, shell, hook] = sources;
    const find = (node, predicate) => {
      if (!node || typeof node !== 'object') return;
      if (predicate(node)) return node;
      for (const value of Object.values(node)) {
        const found = Array.isArray(value) ? value.map((entry) => find(entry, predicate)).find(Boolean) : find(value, predicate);
        if (found) return found;
      }
    };
    const barFunction = find(bar.ast, (node) => node.type === 'FunctionDeclaration' && node.id?.name === 'PresetBar');
    const barProps = find(shell.ast, (node) => node.type === 'CallExpression' && node.arguments[0]?.name === 'PresetBar').arguments[1];
    const onSelect = barProps.properties.find((node) => node.key?.name === 'onSelect').value;
    const hookFunction = find(hook.ast, (node) => node.type === 'FunctionDeclaration' && node.id?.name === 'useFlameStudio');
    const callbacks = hookFunction.body.body.filter((node) => node.type === 'VariableDeclaration')
      .flatMap((node) => node.declarations).filter((node) => node.init?.type === 'ArrowFunctionExpression');
    const evaluate = (source, node, context) => runInNewContext(`(${source.code.slice(node.start, node.end)})`, context);

    for (const scene of STUDIO_SCENES.filter((entry) => !entry.hd)) for (const variant of ['immediate', 'shared', 'blocked-storage']) {
      const oldAutosave = serializeSceneDocument(createSceneDocument('torche', 'L'));
      const storage = {
        getItem(key) {
          if (variant === 'blocked-storage' && key !== AUTOSAVE_KEY) throw new Error('blocked');
          return key === AUTOSAVE_KEY ? oldAutosave : null;
        },
        setItem() { assert.fail('Leaving a decor without an edit must not write to storage'); },
      };
      const url = studioSceneUrl(`${base}?unrelated=keep`, scene, scene.preset, 'S');
      const admitted = admitStudioScene(url, readStudioScene(url, storage).document);
      let address = new URL(variant === 'shared' ? createShareUrl({ ...admitted.document,
        flow: { buoyancy: 2 }, render: { lightSteps: 8 }, camera: { ...scene.camera, fov: 42 } }, url) : url);
      const expected = admitStudioScene(address.href, readStudioScene(address.href, storage).document).document;
      assert.equal(storage.getItem(AUTOSAVE_KEY), oldAutosave, 'the legacy save is untouched');
      const core = Object.assign(fakeCore(), {
        presetId: scene.preset, gridTier: 'S', warmups: 0,
        start() {}, stop() {}, dispose() {}, async warmup() { this.warmups++; }, setToolInput() {},
        setPreset(id) { this.presetId = id; }, setTier(tier) { this.gridTier = tier; },
        setCameraPose(camera) { this.camera = camera; }, applyOverrides(document) { this.document = document; },
        setFoyer(mode) { this.fire = mode; },
      });
      const host = createCoreHost(async () => core, () => {}, (failure) => { throw failure; });
      await tick();
      const root = model(), releases = releaseCount(root);
      let loads = 0, flushes = 0, pending;
      const session = createSceneSession(core, { load: async () => { loads++; return root; },
        mask: async (grid) => new Uint8Array(grid.cellCount).fill(255) });
      const navigations = [];
      const context = {
        DEFAULT_DOMAIN_STEPS,
        // C172: the décor keeps the historical fire, leaving it finds the logs again.
        urlWithFire, fires: { current: { recipe: 'buches', decor: null } },
        applyStudioScene, createSceneDocument, studioSceneEditState, studioSceneUrl, withoutStudioDecorAnchor, getPreset, presetSupportsPaddle, movedStudioScene, hasScenePositions, withoutStudioDecorAnchor,
        saves: createSceneSaves(storage),
        // C123: leaving a decor only refocuses the undo history.
        settingsHistory: createSceneHistory(), sceneSlotKey, slotRevision, setHistoryNotice() {},
        simplePreviewRef: { current: null },
        stopSpectacle() {},
        stopPyroVj() {},
        suspendPyroVj() {},
        validateSceneDocument: (document) => validateSceneDocument(structuredClone(document)),
        serializeSceneDocument: (document) => serializeSceneDocument(structuredClone(document)),
        documentRef: { current: expected }, studioSceneRef: { current: scene },
        hostRef: { current: host }, decorRef: { current: session }, decorReadyRef: { current: true },
        cameraWatchRef: { current: { take() { flushes++; }, cancel() {} } },
        preparingRef: { current: false }, presetId: expected.preset, tier: expected.tier, phase: 'ready',
        setPreparationTarget(target) { context.preparationTarget = structuredClone(target); },
        setPhase() {}, setHud() {}, setPaddleActive() {}, setPaddleNotice() {}, setError(failure) { assert.fail(failure); },
        setSceneDocument(document) { context.presetId = document.preset; context.tier = document.tier; },
        setSaveNotice(message) { context.notice = message; }, setCanRecoverDraft() {},
        history: { replaceState(_state, _title, url) { address = new URL(url, address); } },
        location: { get href() { return address.href; }, get search() { return address.search; },
          get pathname() { return address.pathname; }, get hash() { return address.hash; },
          assign(url) {
            navigations.push(url); address = new URL(url);
            context.documentRef.current = admitStudioScene(url, readStudioScene(url, storage).document).document;
          } },
      };
      for (const callback of callbacks) context[callback.id.name] = evaluate(hook, callback.init, context);
      const rebuildDocument = context.rebuildDocument;
      context.rebuildDocument = (...args) => pending = rebuildDocument(...args);
      const jsx = (type, props) => ({ type, props });
      const renderBar = () => evaluate(bar, barFunction, { ...context, URLSearchParams, getStudioScene, STUDIO_SCENES,
        PRESETS, _jsx: jsx, _jsxs: jsx, _Fragment: 'fragment',
        useState: (initial) => [typeof initial === 'boolean' ? false : initial, () => {}],
        // C73: the bar is a button and a catalogue; its refs and outside-click effect are inert here.
        useRef: (initial) => ({ current: initial ?? null }), useEffect: () => {},
      })({ selected: context.presetId, tier: context.tier, disabled: false, onSelect: evaluate(shell, onSelect, context) });
      const recipeButton = () => find(renderBar(), (node) => node.type === 'button' && node.props?.className === 'preset'
        && node.props.children.some((child) => child.props?.className === `recipe-art recipe-art--${scene.preset}`));
      try {
        assert.equal(await session.load(scene), true);
        recipeButton().props.onClick();
        assert.deepEqual(context.preparationTarget, { preset: scene.preset, sceneId: null });
        if (pending) assert.equal(await pending, true);
        assert.equal(context.documentRef.current.preset, expected.preset, `${scene.id}/${variant}: selected recipe survives foreign autosave`);
        assert.deepEqual(context.documentRef.current, expected, 'all explicit settings and camera survive');
        assert.deepEqual(core.camera, expected.camera);
        assert.deepEqual(core.document, expected);
        assert.equal(flushes, 1, 'flush pending camera edits before taking the document');
        assert.deepEqual(navigations, [], 'leave decor without reloading');
        assert.equal(context.studioSceneRef.current, null);
        assert.equal(core.mask, null); assert.equal(core.props.length, 0);
        assert.equal(core.scene.getObjectByName('core/floor').visible, true);
        assert.deepEqual(releases, { geometry: 1, material: 1 });
        assert.equal(loads, 1, 'decor is never reloaded');
        assert.equal(address.searchParams.has('scene'), false);
        assert.equal(address.searchParams.get('preset'), expected.preset);
        assert.equal(address.searchParams.get('tier'), expected.tier);
        assert.equal(address.searchParams.get('unrelated'), 'keep');
        assert.equal(address.hash, '');
        assert.equal(core.fire, 'buches');
        assert.equal(address.searchParams.get('foyer'), expected.preset === 'bois' ? 'buches' : null);
        assert.equal(recipeButton().props['aria-pressed'], true);
        recipeButton().props.onClick();
        assert.equal(core.warmups, 1, 'reselecting a plain recipe remains a no-op');
        if (variant === 'blocked-storage') assert.match(context.notice, /Lecture de la sauvegarde locale impossible/);
        else assert.deepEqual(readStudioScene(address.href, storage).document, createSceneDocument(scene.preset, expected.tier),
          'reload opens the plain recipe without writing the departed decor into it');
      } finally {
        session.dispose(); host.dispose(); await host.settled;
      }
    }
  });

  test('real glTF assets: open hood/flue through the ceiling at every tier, bounded geometry (CPU occupancy only)', async () => {
    globalThis.ProgressEvent ??= class ProgressEvent extends Event { constructor(type, init) { super(type); Object.assign(this, init); } };
    for (const scene of STUDIO_SCENES.filter((entry) => !entry.hd)) {
      const gltf = await new GLTFLoader().parseAsync(await readFile(new URL(`../public${scene.asset}`, import.meta.url), 'utf8'), '');
      let replacedCeilingDisposals = 0;
      gltf.scene.getObjectByName('Plafond_coupe')?.geometry.addEventListener('dispose', () => replacedCeilingDisposals++);
      const { root, meshes } = assembleDecor(gltf.scene, scene, true);
      const releases = new Map([...new Set(meshes.map((mesh) => mesh.geometry))].map((geometry) => [geometry, 0]));
      for (const geometry of releases.keys()) geometry.addEventListener('dispose', () => releases.set(geometry, releases.get(geometry) + 1));
      try {
        assert.ok(meshes.length > 4);
        assert.ok(root.getObjectByName(scene.id === 'piece' ? 'Cheminee/linteau/avant' : 'Table/plateau'));
        assert.ok(meshes.length <= 40, 'decor mesh budget');
        assert.ok(meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0) <= 512,
          'decor triangle budget, no resolution-dependent tessellation');
        const ceiling = root.getObjectByName('Plafond_coupe');
        if (ceiling) {
          assert.equal(replacedCeilingDisposals, 1, 'replaced ceiling geometry released immediately');
          assert.equal(ceiling.visible, true, 'ceiling visible from below and included in collision meshes');
          assert.equal(ceiling.material.opacity, 1);
          assert.equal(root.getObjectByName('Facade_coupe_gauche').visible, false);
        }
        for (const tier of ['S', 'M', 'L', 'XL']) {
          const grid = createGridSpec(tier, scene.id === 'piece' ? 1.8 : 0.16);
          const mask = voxelizeObstacles({ grid, floorCenter: [0, 0, 0], meshes: snapshots(meshes) });
          assert.equal(mask.length, grid.cellCount);
          if (scene.id === 'piece') {
            assert.equal(sample(mask, grid, [0.32, 1.38, 0]), 255, `${tier}: ceiling outside flue`);
            assert.equal(sample(mask, grid, [0.32, 1.3, 0]), 0, `${tier}: room air below ceiling`);
            assert.equal(sample(mask, grid, [0.205, 1.2, -0.03]), 255, `${tier}: conduit wall`);
            assert.equal(sample(mask, grid, [0.31, 0.84, -0.03]), 255, `${tier}: sloping hood wall`);
            assert.equal(sample(mask, grid, [0, 0.595, 0.40]), 255, `${tier}: front lintel`);
            assert.equal(sample(mask, grid, [0.43, 0.3, 0.34]), 255, `${tier}: deeper jamb`);
            assert.equal(sample(mask, grid, [0, 0.3, 0]), 0, `${tier}: fireplace opening`);
            // A finite-width passage, including the old solid lintel and ceiling,
            // reaches the open top. Catches accidental caps and filled frusta.
            for (let y = Math.ceil(0.3 / grid.cellSize); y < grid.dims[1]; y++) {
              for (const x of [-0.1, 0, 0.1]) for (const z of [-0.12, -0.03, 0.06]) {
                assert.equal(sample(mask, grid, [x, (y + 0.5) * grid.cellSize, z]), 0, `${tier}: continuous throat y=${y}`);
              }
            }
          } else {
            assert.equal(sample(mask, grid, [0.015, 0.04, 0]), 255, `${tier}: wax`);
            assert.equal(sample(mask, grid, [0, 0.075, 0]), 0, `${tier}: air above wick`);
          }
        }
        if (scene.id === 'bougie') {
          // C202: in the studio the recipe draws and holds its own candle. C208: it stands on a dressed table,
          // drawn by code; the mask reads the table and the plain shapes that hide the flame.
          root.remove(gltf.scene);
          const table = assembleDecor(gltf.scene, scene);
          assert.deepEqual(table.meshes.map((mesh) => mesh.name), ['Table/plateau', ...Array(table.root.userData.fireOccluders.length).fill('Table/solide')]);
          for (const tier of ['S', 'M']) {
            const grid = createGridSpec(tier, 0.16), mask = voxelizeObstacles({ grid, floorCenter: [0, 0, 0], meshes: snapshots(table.meshes) });
            assert.ok(mask.every((value) => value === 0), `${tier}: nothing of the table inside the simulated box`);
          }
          // A widened box reaches the things: their plain solids are closed and hold the smoke.
          const wide = createGridSpec('S', 0.16, [4, 2, 4]), held = voxelizeObstacles({ grid: wide, floorCenter: [0, 0, 0], meshes: snapshots(table.meshes) });
          assert.equal(sample(held, wide, [0.134, 0.03, 0]), 255, 'apple'); assert.equal(sample(held, wide, [-0.14, 0.02, -0.06]), 255, 'books');
          assert.equal(sample(held, wide, [0, 0.07, 0]), 0, 'flame');
          for (const name of ['Socle', 'Cire', 'MecheSombre', 'Meche']) assert.equal(table.root.getObjectByName(name).visible, false, name);
          root.add(gltf.scene);
          disposeDecor(table.root);
        }
      } finally {
        disposeDecor(root); disposeDecor(root);
        assert.ok([...releases.values()].every((count) => count === 1), 'all decor geometries released exactly once, including ceiling panels');
      }
    }
  });

  test('scene lifetime: cancellation, stale load and stale mask never attach', async () => {
    const core = fakeCore(), a = deferred(), b = deferred();
    const roots = [model(), model()];
    const releases = roots.map(releaseCount);
    let loads = 0;
    const signals = [];
    const session = createSceneSession(core, {
      load: (_asset, signal) => { signals.push(signal); return [a, b][loads++].promise; },
      mask: async (grid) => new Uint8Array(grid.cellCount).fill(255),
    });
    const old = session.load(STUDIO_SCENES[0]);
    const current = session.load(STUDIO_SCENES[0]);
    assert.equal(signals[0].aborted, true);
    b.resolve(roots[1]); assert.equal(await current, true);
    const applied = core.props[0];
    a.resolve(roots[0]); assert.equal(await old, false);
    assert.equal(core.props[0], applied);
    assert.deepEqual(releases[0], { geometry: 1, material: 1 });
    assert.equal(core.scene.getObjectByName('core/floor').visible, false);
    session.clear();
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    assert.equal(core.scene.getObjectByName('core/floor').visible, true);
    session.dispose(); session.dispose();
    assert.deepEqual(releases[1], { geometry: 1, material: 1 });

    for (const replacement of ['grid', 'recipe', 'dispose', 'parent-abort']) {
      const target = fakeCore(), pending = deferred(), root = model(), count = releaseCount(root);
      let maskSignal;
      const owner = new AbortController();
      const session = createSceneSession(target, { load: async () => root,
        mask: (_grid, _floor, _meshes, signal) => { maskSignal = signal; return pending.promise; } });
      const result = session.load(STUDIO_SCENES[0], owner.signal);
      await tick();
      if (replacement === 'grid') target.solverForTools = { grid: createGridSpec('S', 1.8) };
      if (replacement === 'recipe') target.presetId = 'torche';
      if (replacement === 'dispose') session.dispose();
      if (replacement === 'parent-abort') owner.abort();
      pending.resolve(new Uint8Array(1));
      assert.equal(await result, false, replacement);
      assert.equal(target.props.length, 0); assert.equal(target.mask, null);
      if (replacement === 'dispose' || replacement === 'parent-abort') assert.equal(maskSignal.aborted, true);
      assert.deepEqual(count, { geometry: 1, material: 1 });
      session.dispose();
    }
  });

  test('C156a : un masque de décor déplacé arrivé après annulation ne remplace pas le dernier', async () => {
    const scene = STUDIO_SCENES[0], core = fakeCore();
    const grid = core.solverForTools.grid;
    const older = new AbortController();
    const root = model(), released = releaseCount(root);
    const pending = deferred(), started = deferred();
    const previous = prepareSceneDecor(scene, grid, older.signal, [0.1, 0.1, 0], {
      load: async () => root,
      mask: () => { started.resolve(); return pending.promise; },
    });
    await started.promise;
    older.abort();
    const currentMask = new Uint8Array(grid.cellCount).fill(255);
    const current = await prepareSceneDecor(scene, grid, new AbortController().signal, [0.2, 0.2, 0], {
      load: async () => model(), mask: async () => currentMask,
    });
    const session = createSceneSession(core);
    try {
      session.adopt(current);
      pending.resolve(new Uint8Array(grid.cellCount));
      await assert.rejects(previous, { name: 'AbortError' });
      assert.deepEqual(released, { geometry: 1, material: 1 });
      assert.deepEqual(core.props[0].position.toArray(), [0.2, 0.2, 0]);
      assert.equal(core.mask, currentMask);
    } finally { session.dispose(); }
  });

  test('retains the loaded model and mask on a structurally identical solver rebuild', async () => {
    const scene = STUDIO_SCENES[0], core = fakeCore(), root = model(), releases = releaseCount(root);
    const grid = core.solverForTools.grid;
    const mask = new Uint8Array(grid.cellCount).fill(255);
    let loads = 0, builds = 0;
    const session = createSceneSession(core, {
      load: async () => { assert.equal(++loads, 1, 'no second glTF request'); return root; },
      mask: async () => { builds++; return mask; },
    });
    try {
      assert.equal(await session.load(scene), true);
      const decor = core.props[0];
      core.solverForTools = { grid: createGridSpec('M', 1.8) };
      core.props = []; core.mask = null;
      assert.equal(session.reattach(scene), true);
      assert.equal(core.props[0], decor);
      assert.equal(core.mask, mask);
      assert.equal(builds, 1);
      core.solverForTools = { grid: createGridSpec('M', 2) };
      assert.equal(session.reattach(scene), false, 'cell dimensions alone are insufficient');
      core.solverForTools = { grid: createGridSpec('S', 1.8) };
      assert.equal(session.reattach(scene), false, 'a different tier needs a new mask');
      assert.deepEqual(releases, { geometry: 0, material: 0 });
    } finally { session.dispose(); }
    assert.deepEqual(releases, { geometry: 1, material: 1 });
    assert.equal(core.scene.getObjectByName('core/floor').visible, true);
  });

  test('load/Worker errors clear stale masks, and retry is possible', async () => {
    const core = fakeCore();
    let fail = true;
    const root = model(), count = releaseCount(root);
    const session = createSceneSession(core, { load: async () => fail ? root : model(),
      mask: async (grid) => { if (fail) throw new Error('Worker interrompu'); return new Uint8Array(grid.cellCount); } });
    await assert.rejects(session.load(STUDIO_SCENES[0]), /Worker interrompu/);
    assert.deepEqual(count, { geometry: 1, material: 1 });
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    fail = false;
    assert.equal(await session.load(STUDIO_SCENES[0]), true);
    assert.equal(await session.load(null), true);
    assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    session.dispose();
  });

  test('shared geometries, materials and textures are disposed once', () => {
    const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture });
    let geometries = 0, materials = 0, textures = 0;
    geometry.addEventListener('dispose', () => geometries++);
    material.addEventListener('dispose', () => materials++);
    texture.addEventListener('dispose', () => textures++);
    root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, [material, material]));
    disposeDecor(root); disposeDecor(root);
    assert.deepEqual({ geometries, materials, textures }, { geometries: 1, materials: 1, textures: 1 });
  });

  test('C239: HD showcase GLBs, KTX2 textures, Basis transcoder, SAT voxelization S/M/L/XL and lazy HD gating', async () => {
    globalThis.ProgressEvent ??= class ProgressEvent extends Event { constructor(type, init) { super(type); Object.assign(this, init); } };
    const ktxMagic = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const asset of BASIS_TRANSCODER_ASSETS) {
      const bytes = await readFile(new URL(`../public${asset}`, import.meta.url));
      assert.ok(bytes.length > 1024, `transcoder present: ${asset}`);
    }
    const allKtx = new Set();
    for (const entry of Object.values(HD_TEXTURE_MANIFEST)) {
      allKtx.add(entry.albedo);
      allKtx.add(entry.normal);
      if (entry.orm) allKtx.add(entry.orm);
    }
    assert.equal(allKtx.size, 11);
    for (const url of allKtx) {
      const bytes = await readFile(new URL(`../public${url}`, import.meta.url));
      assert.ok(bytes.subarray(0, 12).equals(ktxMagic), `KTX2 magic: ${url}`);
    }
    assert.equal(shouldLoadHdTextures(undefined), false);
    assert.equal(shouldLoadHdTextures('approx'), false);
    assert.equal(shouldLoadHdTextures('fluid'), false);
    assert.equal(shouldLoadHdTextures('balanced'), false);
    assert.equal(shouldLoadHdTextures('detailed'), true);
    assert.equal(shouldLoadHdTextures('ultra'), true);

    const hdScenes = STUDIO_SCENES.filter((entry) => entry.hd);
    assert.deepEqual(hdScenes.map((s) => s.id), ['arbre', 'ruine']);
    for (const scene of hdScenes) {
      const bytes = await readFile(new URL(`../public${scene.asset}`, import.meta.url));
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const gltf = await new GLTFLoader().parseAsync(ab, '');
      const { root, meshes } = assembleDecor(gltf.scene, scene);
      try {
        assert.ok(root.userData.showcase);
        assert.equal(root.userData.hdState, 'fallback');
        assert.equal(typeof root.userData.bindSolver, 'function');
        assert.ok(Array.isArray(scene.brushes) && scene.brushes.length > 0 && scene.brushes.length <= 5);
        assert.ok(meshes.length > 0 && meshes.length <= OBSTACLE_LIMITS.meshes);
        const totalTris = meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0);
        assert.ok(totalTris <= OBSTACLE_LIMITS.triangles, `${scene.id}: ${totalTris} tris`);
        for (const tier of ['S', 'M', 'L', 'XL']) {
          const grid = createGridSpec(tier, 3.6, [1.18, 2, 1.18]);
          const mask = voxelizeObstacles({ grid, floorCenter: [0, 0, 0], meshes: snapshots(meshes) });
          if (scene.id === 'arbre') {
            assert.equal(sample(mask, grid, [0, 0.5, 0]), 255, `${tier}: arbre trunk solid`);
            assert.equal(sample(mask, grid, [0.55, 2.2, 0.0]), 0, `${tier}: arbre canopy open`);
            assert.equal(sample(mask, grid, [0.0, 2.0, 0.0]), 0, `${tier}: arbre central chimney open`);
          } else {
            assert.equal(sample(mask, grid, [0, 0.72, -0.62]), 255, `${tier}: ruine rear wall solid`);
            assert.equal(sample(mask, grid, [-0.56, 1.52, 0.34]), 255, `${tier}: ruine left roof solid`);
            assert.equal(sample(mask, grid, [0, 0.45, 0.62]), 0, `${tier}: ruine doorway open`);
            assert.equal(sample(mask, grid, [0.55, 0.72, 0.62]), 0, `${tier}: ruine front window open`);
            assert.equal(sample(mask, grid, [0.78, 0.72, 0.0]), 0, `${tier}: ruine side window open`);
            assert.equal(sample(mask, grid, [0.25, 1.45, 0.0]), 0, `${tier}: ruine roof breach open`);
          }
        }
      } finally {
        root.userData.showcase.dispose();
        disposeDecor(root);
      }
    }

    // Verify lazy HD upgrade + abortable downgrade disposal in createSceneSession.
    const arbre = hdScenes[0];
    const arbreBytes = await readFile(new URL(`../public${arbre.asset}`, import.meta.url));
    let hdLoads = 0, hdDisposed = 0;
    const makeFakeTex = () => {
      const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      tex.addEventListener('dispose', () => { hdDisposed++; });
      return tex;
    };
    const core = Object.assign(fakeCore(), { presetId: 'brasier', renderProfile: 'balanced', renderer: {} });
    const session = createSceneSession(core, {
      load: async () => (await new GLTFLoader().parseAsync(arbreBytes.buffer.slice(arbreBytes.byteOffset, arbreBytes.byteOffset + arbreBytes.byteLength), '')).scene,
      mask: async (grid) => new Uint8Array(grid.cellCount),
      loadHd: async () => {
        hdLoads++;
        const list = [makeFakeTex(), makeFakeTex(), makeFakeTex(), makeFakeTex(), makeFakeTex()];
        return {
          map: {
            bark: { albedo: list[0], normal: list[1], orm: list[2] },
            oakLeaf: { albedo: list[3], normal: list[4] },
          },
          list,
          dispose() { for (const t of list) t.dispose(); },
        };
      },
    });
    try {
      assert.equal(await session.load(arbre), true);
      assert.equal(hdLoads, 0, 'balanced never loads HD KTX2');
      assert.equal(core.props[0].userData.hdState, 'fallback');
      session.setProfile('detailed');
      assert.equal(await core.props[0].userData.hdReady, true);
      assert.equal(hdLoads, 1);
      assert.equal(core.props[0].userData.hdState, 'ready');
      session.setProfile('balanced');
      assert.equal(core.props[0].userData.hdState, 'fallback');
      assert.equal(hdDisposed, 5, 'downgrade releases every HD texture');
    } finally {
      session.dispose();
    }
  });
}

/** Opt-in native WebGPU evidence. Never invoked by app:check; start Portly first. */
async function browserChecks() {
  const { chromium } = await import('playwright');
  const out = new URL('../artifacts/refonte/C13/', import.meta.url);
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const report = { browser: browser.version(), checks: [], errors: [], captures: [], performanceMeasured: false,
    smokeTransport: [] };
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
  await context.addInitScript(() => {
    window.c11Devices = { live: 0, peak: 0 };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args);
      window.c11Devices.live++;
      window.c11Devices.peak = Math.max(window.c11Devices.peak, window.c11Devices.live);
      const destroy = device.destroy.bind(device); let disposed = false;
      device.destroy = () => { if (!disposed) { disposed = true; window.c11Devices.live--; } destroy(); };
      return device;
    };
  });
  const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  const capture = async (name) => { await page.screenshot({ path: new URL(name, out).pathname }); report.captures.push(name); };
  const advanceTo = (time, reset = false) => page.evaluate(({ time, reset }) => {
    const core = window.__FLAME_CORE__;
    core.stop();
    if (reset) core.resetSimulation();
    return new Promise((resolve) => {
      const off = core.onMetrics((metrics) => {
        if (metrics.simulationTime >= time) { core.stop(); off(); resolve(metrics.simulationTime); }
      });
      core.start();
    });
  }, { time, reset });
  // Explicit --browser snapshot, after stopping animation. One XY plane only;
  // no readback or diagnostic hook is added to the product/frame loop.
  const smokeSnapshot = () => page.evaluate(async () => {
    const core = window.__FLAME_CORE__, solver = core.solverForTools;
    core.stop();
    const grid = solver.grid, [nx, ny] = grid.dims, h = grid.cellSize;
    const z = Math.floor((grid.worldSize[2] / 2 - 0.03) / h);
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
      : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
    const stride = nx * 4;
    const regions = [['hood', 0.68, 0.98], ['flueBelowCeiling', 1.05, 1.30], ['flueAboveCeiling', 1.44, 1.75]];
    return { tier: grid.tier, dims: grid.dims, zMetres: (z + 0.5) * h - grid.worldSize[2] / 2,
      regions: regions.map(([name, y0, y1]) => {
        let cells = 0, smokeCells = 0, sumSoot = 0, maxSoot = 0;
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
          const px = (x + 0.5) * h - grid.worldSize[0] / 2, py = (y + 0.5) * h;
          if (Math.abs(px) > 0.12 || py < y0 || py > y1) continue;
          const soot = half(raw[y * stride + x * 4 + 2]);
          if (!Number.isFinite(soot) || soot < 0) throw new Error('Snapshot fumée non fini ou négatif.');
          cells++; sumSoot += soot; maxSoot = Math.max(maxSoot, soot);
          if (soot > 0.0001) smokeCells++;
        }
        return { name, cells, smokeCells, meanSoot: sumSoot / cells, maxSoot };
      }) };
  });
  const inspect = () => page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return { preset: core.presetId, tier: core.gridTier, camera: core.getCameraPose(),
      decor: core.scene.children.flatMap((group) => group.children.filter((child) => child.name.startsWith('studio-scene/')).map((child) => child.name)),
      floor: core.scene.getObjectByName('core/floor').visible, devices: window.c11Devices };
  });
  try {
    const url = process.env.APP_URL ?? base;
    await page.goto(url);
    await page.evaluate(() => localStorage.setItem('flame-core:scene:v1', JSON.stringify({ version: 1, preset: 'torche', tier: 'S',
      combustion: {}, flow: {}, render: {}, camera: { position: [1.15, 0.7, 1.5], target: [0, 0.55, 0], fov: 40 } })));
    await page.goto(`${url}?scene=piece&tier=M`);
    await page.bringToFront(); await ready();
    const room = await inspect();
    assert.equal(room.preset, 'bois'); assert.equal(room.tier, 'M');
    assert.deepEqual(room.decor, ['studio-scene/piece']); assert.equal(room.devices.peak, 1);
    report.checks.push('piece URL wins over torche autosave; native WebGPU, one live device');
    await advanceTo(6, true);
    await capture('piece-after-6s.png');
    await advanceTo(18);
    await capture('piece-after-18s.png');
    const smoke = await smokeSnapshot(); report.smokeTransport.push(smoke);
    for (const region of smoke.regions) assert.ok(region.smokeCells > 0 && region.maxSoot > 0.0001, `M: smoke enters ${region.name}`);
    report.checks.push('M: explicit paused GPU plane contains smoke in hood and flue below/above ceiling at 18 simulated seconds');
    if (!await page.locator('#graphics-settings').isVisible()) await page.getByRole('button', { name: 'FPS, rendu, qualité et diagnostic' }).click();
    await page.getByRole('combobox', { name: 'Qualité de la grille' }).selectOption('S'); await ready();
    const rebuilt = await inspect();
    assert.equal(rebuilt.tier, 'S'); assert.deepEqual(rebuilt.decor, ['studio-scene/piece']);
    assert.equal(rebuilt.devices.peak, 1);
    report.checks.push('tier change rebuilds decorated room without another live device');
    await page.bringToFront(); await advanceTo(18, true);
    await capture('piece-S-after-18s.png');
    const smokeS = await smokeSnapshot(); report.smokeTransport.push(smokeS);
    for (const region of smokeS.regions) assert.ok(region.smokeCells > 0 && region.maxSoot > 0.0001, `S: smoke enters ${region.name}`);
    await page.evaluate(() => window.__FLAME_CORE__.start());
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await page.getByRole('button', { name: 'Torche', exact: true }).click(); await ready();
    const analytic = await inspect();
    assert.equal(analytic.preset, 'torche'); assert.deepEqual(analytic.decor, []); assert.equal(analytic.floor, true);
    assert.equal(new URL(page.url()).searchParams.has('scene'), false);
    report.checks.push('recipe change removes decor and scene query, restores analytic floor');
    await page.getByRole('button', { name: 'Scènes', exact: true }).click();
    await page.getByRole('link', { name: 'Bougie sur table', exact: true }).click(); await ready();
    await page.bringToFront();
    const candle = await inspect();
    assert.equal(candle.preset, 'bougie'); assert.deepEqual(candle.decor, ['studio-scene/bougie']);
    await page.evaluate(() => new Promise((resolve) => {
      const off = window.__FLAME_CORE__.onMetrics((metrics) => { if (metrics.simulationTime >= 3) { off(); resolve(); } });
    }));
    await capture('bougie-S.png');
    await page.reload(); await ready();
    assert.deepEqual((await inspect()).decor, ['studio-scene/bougie']);
    report.checks.push('scene link and reload restore candle and table from query only');
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture('bougie-mobile.png');
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await page.getByRole('button', { name: 'Bougie', exact: true }).click(); await ready();
    assert.deepEqual((await inspect()).decor, []);
    report.checks.push('375px catalogue usable; same-recipe button returns to analytic candle');
    assert.deepEqual(report.errors, []);
  } finally {
    await writeFile(new URL('browser-report.json', out), JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
  console.log('[app:scenes:browser] PASS', JSON.stringify(report));
}
