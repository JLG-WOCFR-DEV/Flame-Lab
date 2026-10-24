import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { runObstacleWorker } from '../src/core/obstacles/workerEffect.ts';
import { createSceneSession } from '../src/app/scenes/session.ts';
import { STUDIO_SCENES } from '../src/app/scenes/catalogue.ts';

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise((done) => setImmediate(done));
const grid = createGridSpec('S', 1.8);
const request = { grid, floorCenter: [0, 0, 0], meshes: [] };
async function withWorker(implementation, use) {
  const original = globalThis.Worker;
  globalThis.Worker = implementation;
  try { await use(); } finally { globalThis.Worker = original; }
}

test('Worker scope releases all handlers once on success and each transport/protocol failure', async () => {
  for (const mode of ['success', 'post', 'error', 'messageerror', 'null', 'mask', 'reported']) {
    let instance, terminations = 0;
    await withWorker(class {
      constructor() { instance = this; }
      postMessage() {
        if (mode === 'post') throw new Error('post refused');
        queueMicrotask(() => {
          if (mode === 'error') this.onerror({ message: 'Worker failed', preventDefault() {} });
          else if (mode === 'messageerror') this.onmessageerror();
          else this.onmessage({ data: mode === 'success' ? { mask: new Uint8Array(grid.cellCount) }
            : mode === 'reported' ? { error: 'budget exceeded', name: 'RangeError' }
            : mode === 'null' ? null : { mask: new Uint8Array(1) } });
        });
      }
      terminate() { terminations++; }
    }, async () => {
      if (mode === 'success') assert.equal((await runObstacleWorker(request)).length, grid.cellCount);
      else await assert.rejects(runObstacleWorker(request), (error) => {
        assert.equal(error._tag, 'ObstacleWorkerError');
        assert.equal(error.stage, ['post', 'messageerror'].includes(mode) ? 'transport'
          : ['null', 'mask'].includes(mode) ? 'response' : 'worker');
        if (mode === 'reported') assert.equal(error.cause.name, 'RangeError');
        return true;
      });
      assert.equal(terminations, 1, mode);
      for (const handler of ['onmessage', 'onerror', 'onmessageerror']) assert.equal(instance[handler], null, `${mode}/${handler}`);
    });
  }
});

test('Worker creation failure is typed; cancellation before creation allocates nothing', async () => {
  let creations = 0;
  await withWorker(class {
    constructor() { creations++; throw new Error('constructor refused'); }
  }, async () => {
    const controller = new AbortController(); controller.abort();
    await assert.rejects(runObstacleWorker(request, controller.signal), { name: 'AbortError' });
    assert.equal(creations, 0);
    await assert.rejects(runObstacleWorker(request), (error) => error._tag === 'ObstacleWorkerError' && error.stage === 'create');
    assert.equal(creations, 1);
  });
});

test('interruption during Worker acquisition still registers cleanup before returning', async () => {
  const controller = new AbortController();
  let created = 0, terminated = 0, posted = 0;
  await withWorker(class {
    constructor() { created++; controller.abort(); }
    postMessage() { posted++; }
    terminate() { terminated++; }
  }, async () => {
    await assert.rejects(runObstacleWorker(request, controller.signal), { name: 'AbortError' });
    assert.equal(created, 1); assert.equal(terminated, 1); assert.equal(posted, 0);
  });
});

test('duplicate and late Worker replies cannot resettle a completed or interrupted request', async () => {
  for (const cancel of [false, true]) {
    const controller = new AbortController(), posted = deferred();
    let reply, failure, terminations = 0;
    const mask = new Uint8Array(grid.cellCount);
    await withWorker(class {
      postMessage() { reply = this.onmessage; failure = this.onerror; posted.resolve(); }
      terminate() { terminations++; }
    }, async () => {
      const pending = runObstacleWorker(request, controller.signal);
      await posted.promise;
      if (cancel) {
        const reason = new DOMException('newer scene', 'AbortError');
        controller.abort(reason);
        await assert.rejects(pending, (error) => error === reason);
      } else {
        reply({ data: { mask } });
        assert.equal(await pending, mask);
      }
      reply({ data: { mask } });
      failure({ message: 'late failure', preventDefault() {} });
      await tick();
      assert.equal(terminations, 1);
    });
  }
});

function sceneCore() {
  const floor = { visible: true };
  return { presetId: 'bois', solverForTools: { grid }, scene: { getObjectByName: () => floor },
    props: [], mask: null, floor,
    setExtraProps(objects) { this.props = [...objects]; }, setObstacleMask(mask) { this.mask = mask; } };
}
function model() {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const released = { geometry: 0, material: 0 };
  geometry.addEventListener('dispose', () => { released.geometry++; });
  material.addEventListener('dispose', () => { released.material++; });
  root.add(new THREE.Mesh(geometry, material));
  return { root, released };
}

test('cancel during lazy chunk loading never starts resource acquisition', async () => {
  for (const cancel of ['dispose', 'clear', 'parent']) {
    const core = sceneCore(), controller = new AbortController();
    let loads = 0;
    const session = createSceneSession(core, { load: async () => { loads++; return model().root; },
      mask: async () => { assert.fail('no Worker after cancellation'); } });
    const result = session.load(STUDIO_SCENES[0], controller.signal);
    if (cancel === 'parent') controller.abort();
    else session[cancel]();
    assert.equal(await result, false);
    assert.equal(loads, 0); assert.equal(core.mask, null); assert.equal(core.props.length, 0);
    session.dispose();
  }
});

test('a non-abortable late loader is drained and disposed once without committing', async () => {
  const core = sceneCore(), started = deferred(), loaded = deferred(), item = model();
  const session = createSceneSession(core, { load: () => { started.resolve(); return loaded.promise; },
    mask: async () => { assert.fail('stale model cannot reach mask building'); } });
  let settled = false;
  const result = session.load(STUDIO_SCENES[0]).then((value) => { settled = true; return value; });
  await started.promise;
  session.dispose(); session.dispose();
  await tick(); assert.equal(settled, false, 'uninterruptible acquisition must drain its Promise');
  loaded.resolve(item.root);
  assert.equal(await result, false);
  assert.deepEqual(item.released, { geometry: 1, material: 1 });
  assert.equal(core.mask, null); assert.equal(core.props.length, 0); assert.equal(core.floor.visible, true);
});

test('decor errors retain typed stage/cause and a rejected commit releases the assembled model', async () => {
  for (const stage of ['load', 'assemble', 'mask', 'commit']) {
    const core = sceneCore(), item = model();
    let assemblyResources = 0, assemblyReleases = 0;
    if (stage === 'assemble') {
      const update = item.root.updateMatrixWorld;
      let updates = 0;
      item.root.updateMatrixWorld = function (...args) {
        if (++updates === 2) {
          const resources = new Set();
          this.parent.traverse((mesh) => {
            if (mesh.isMesh) { resources.add(mesh.geometry);
              for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material); }
          });
          assemblyResources = resources.size;
          for (const resource of resources) resource.addEventListener('dispose', () => { assemblyReleases++; });
          throw new Error('assemble failed');
        }
        return update.apply(this, args);
      };
    }
    if (stage === 'commit') core.setExtraProps = (objects) => { if (objects.length) throw new Error('commit failed'); core.props = []; };
    const session = createSceneSession(core, {
      load: async () => { if (stage === 'load') throw new Error('load failed'); return item.root; },
      mask: async () => { if (stage === 'mask') throw new Error('mask failed'); return new Uint8Array(grid.cellCount); },
    });
    await assert.rejects(session.load(STUDIO_SCENES[0]), (error) => {
      assert.match(error.message, new RegExp(`${stage} failed`));
      if (stage !== 'commit') {
        assert.equal(error._tag, 'DecorLoadError'); assert.equal(error.stage, stage);
        assert.equal(error.cause.message, `${stage} failed`);
      }
      return true;
    });
    assert.deepEqual(item.released, { geometry: stage === 'load' ? 0 : 1, material: stage === 'load' ? 0 : 1 });
    if (stage === 'assemble') {
      assert.ok(assemblyResources > 2, 'failure occurs after prop allocation');
      assert.equal(assemblyReleases, assemblyResources, 'scope releases model and partially assembled props exactly once');
    }
    assert.equal(core.mask, null); assert.equal(core.props.length, 0); assert.equal(core.floor.visible, true);
    session.dispose();
    if (stage === 'load') { item.root.children[0].geometry.dispose(); item.root.children[0].material.dispose(); }
  }
});
