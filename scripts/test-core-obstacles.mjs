// C5: actual module Worker behind a browser-compatible Node transport, no GPU.
import assert from 'node:assert/strict';
import { Worker as NodeWorker } from 'node:worker_threads';
import * as THREE from 'three';
import { buildObstacleMask, OBSTACLE_LIMITS } from '../src/core/obstacles/index.ts';
import { voxelizeObstacles } from '../src/core/obstacles/voxelize.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';

let created = 0, released = 0, afterPost;
const active = new Set();
const previousWorker = globalThis.Worker;
class ModuleWorker {
  constructor(url, options) {
    assert.equal(options.type, 'module');
    assert.ok(url.pathname.endsWith('/obstacles/obstacle.worker.ts'));
    const source = `import { parentPort } from 'node:worker_threads';
      globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) };
      await import(${JSON.stringify(url.href)});
      parentPort.on('message', data => self.onmessage({data}));`;
    this.worker = new NodeWorker(new URL(`data:text/javascript,${encodeURIComponent(source)}`), {
      execArgv: ['--experimental-strip-types', '--disable-warning=ExperimentalWarning'],
    });
    created += 1;
    active.add(this);
    this.worker.on('message', (data) => this.onmessage?.({ data }));
    this.worker.on('error', (error) => this.onerror?.({ message: error.message, preventDefault() {} }));
  }
  postMessage(data, transfer) {
    this.worker.postMessage(data, transfer);
    afterPost?.();
  }
  terminate() {
    assert.ok(active.delete(this), 'Worker released exactly once');
    released += 1;
    void this.worker.terminate();
  }
}
globalThis.Worker = ModuleWorker;
const grid = createGridSpec('M', 2);
const floor = [1.25, -0.4, -2];
const h = grid.cellSize;
const mesh = (geometry, point = [0, 0, 0]) => {
  const out = new THREE.Mesh(geometry);
  out.position.set(...point);
  return out;
};
const volume = (mask) => mask.reduce((sum, byte) => sum + (byte > 127 ? 1 : 0), 0) * h ** 3;
const at = (mask, x, y, z) => {
  const i = Math.floor((x - floor[0] + grid.worldSize[0] / 2) / h);
  const j = Math.floor((y - floor[1]) / h);
  const k = Math.floor((z - floor[2] + grid.worldSize[2] / 2) / h);
  return mask[i + grid.dims[0] * (j + grid.dims[1] * k)];
};
const centre = [floor[0] + 0.08, floor[1] + 0.55, floor[2] - 0.06];

try {
  // Analytic volume AND centre classification; translated, asymmetric domain.
  const fixtures = [
    ['cube', mesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), centre), 0.44 ** 3,
      (x, y, z) => Math.max(Math.abs(x - centre[0]), Math.abs(y - centre[1]), Math.abs(z - centre[2])) < 0.22],
    ['sphere', mesh(new THREE.SphereGeometry(0.24, 64, 48), centre), 4 / 3 * Math.PI * 0.24 ** 3,
      (x, y, z) => Math.hypot(x - centre[0], y - centre[1], z - centre[2]) < 0.24],
  ];
  for (const [label, source, expectedVolume, inside] of fixtures) {
    const positions = source.geometry.getAttribute('position').array.slice();
    const mask = await buildObstacleMask(grid, floor, [source]);
    assert.equal(mask.length, grid.cellCount);
    assert.ok(mask.every((byte) => byte === 0 || byte === 255));
    assert.deepEqual(source.geometry.getAttribute('position').array, positions, 'source buffers stay intact');
    const error = Math.abs(volume(mask) / expectedVolume - 1);
    assert.ok(error < 0.15, `${label} volume error ${error}`);
    let mismatches = 0;
    const [nx, ny, nz] = grid.dims;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const p = [floor[0] - grid.worldSize[0] / 2 + (x + 0.5) * h, floor[1] + (y + 0.5) * h,
        floor[2] - grid.worldSize[2] / 2 + (z + 0.5) * h];
      if ((mask[x + nx * (y + ny * z)] > 127) !== inside(...p)) mismatches++;
    }
    assert.ok(mismatches * h ** 3 / expectedVolume < 0.04, `${label} centre classification`);
    assert.equal(at(mask, ...centre), 255);
    assert.equal(at(mask, floor[0] - 0.45, floor[1] + 1, floor[2] + 0.45), 0);
    assert.deepEqual(await buildObstacleMask(grid, floor, [source]), mask, 'deterministic build');
    console.log(`[core-obstacles] ${label} M: volume error ${(100 * error).toFixed(3)} %, ${mismatches} centre mismatches`);
  }

  // Hierarchical world transform, rotation, non-uniform static scale and mirror.
  const parent = new THREE.Group();
  parent.position.set(...centre);
  parent.rotation.set(0.2, 0.4, -0.1);
  parent.scale.set(-1.2, 0.8, 1.1);
  const child = mesh(new THREE.BoxGeometry(0.3, 0.4, 0.25));
  parent.add(child);
  const rotated = await buildObstacleMask(grid, floor, [child]);
  assert.ok(Math.abs(volume(rotated) / (0.3 * 0.4 * 0.25 * 1.2 * 0.8 * 1.1) - 1) < 0.08);
  const baked = mesh(child.geometry.clone().applyMatrix4(child.matrixWorld));
  assert.deepEqual(await buildObstacleMask(grid, floor, [baked]), rotated);

  // Indexed/non-indexed parity and drawRange selection.
  const cube = mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), centre);
  const cubeMask = await buildObstacleMask(grid, floor, [cube]);
  const aligned = mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), [floor[0], floor[1] + 0.5, floor[2]]);
  assert.equal(volume(await buildObstacleMask(grid, floor, [aligned])), 0.5 ** 3, 'shared triangle diagonals count once on aligned scanlines');
  const nonIndexed = mesh(cube.geometry.toNonIndexed(), centre);
  assert.deepEqual(await buildObstacleMask(grid, floor, [nonIndexed]), cubeMask);
  const doubled = new THREE.BufferGeometry();
  const local = nonIndexed.geometry.getAttribute('position').array;
  doubled.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...local, ...local]), 3));
  doubled.setDrawRange(local.length / 3, local.length / 3);
  assert.deepEqual(await buildObstacleMask(grid, floor, [mesh(doubled, centre)]), cubeMask);
  // Repeated meshes form a union; the overlapping interior must not cancel.
  assert.deepEqual(await buildObstacleMask(grid, floor, [cube, cube]), cubeMask);
  const small = mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), centre);
  assert.deepEqual(await buildObstacleMask(grid, floor, [cube, small]), cubeMask);
  // A closed box intersecting the floor still fills its clipped interior.
  const clipped = mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), [floor[0], floor[1], floor[2]]);
  const clipMask = await buildObstacleMask(grid, floor, [clipped]);
  assert.ok(Math.abs(volume(clipMask) / (0.4 ** 3 / 2) - 1) < 0.15);
  const enclosing = mesh(new THREE.BoxGeometry(4, 5, 4), [floor[0], floor[1] + 0.5, floor[2]]);
  assert.ok((await buildObstacleMask(grid, floor, [enclosing])).every((v) => v === 255));
  // Open meshes stay shells (no unbounded column fill); degenerate = empty.
  const plane = mesh(new THREE.PlaneGeometry(0.4, 0.4), centre);
  const shell = await buildObstacleMask(grid, floor, [plane]);
  assert.ok(shell.some((v) => v === 255));
  assert.ok(volume(shell) < 0.4 * 0.4 * 3 * h);
  const degenerate = new THREE.BufferGeometry();
  degenerate.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  assert.ok((await buildObstacleMask(grid, floor, [mesh(degenerate)])).every((v) => v === 0));
  const outside = mesh(cube.geometry, [100, 100, 100]);
  assert.ok((await buildObstacleMask(grid, floor, [outside])).every((v) => v === 0));
  assert.ok((await buildObstacleMask(grid, floor, [])).every((v) => v === 0));

  // Reject invalid inputs before large copies/allocations, never truncate.
  const before = created;
  await assert.rejects(buildObstacleMask({ ...grid, cellCount: grid.cellCount + 1 }, floor, []), /voxels/);
  // Tiers are cell budgets now: build an explicitly oversized cubic grid.
  const oversized = { tier: 'XL', dims: [256, 256, 256], cellSize: 0.01, worldSize: [2.56, 2.56, 2.56], cellCount: 256 ** 3 };
  await assert.rejects(buildObstacleMask(oversized, floor, []), /voxels/);
  await assert.rejects(buildObstacleMask({ ...grid, worldSize: [1, 2, 3] }, floor, []), /cubiques/);
  await assert.rejects(buildObstacleMask(grid, [NaN, 0, 0], []), /cubiques/);
  await assert.rejects(buildObstacleMask(grid, floor, Array(OBSTACLE_LIMITS.meshes + 1).fill(cube)), /meshes/);
  const tooMany = cube.geometry.clone();
  tooMany.setIndex(new THREE.BufferAttribute(new Uint32Array((OBSTACLE_LIMITS.triangles + 1) * 3), 1));
  await assert.rejects(buildObstacleMask(grid, floor, [mesh(tooMany)]), /triangles/);
  const corrupt = cube.geometry.clone();
  corrupt.getAttribute('position').setX(0, Infinity);
  await assert.rejects(buildObstacleMask(grid, floor, [mesh(corrupt)]), /non finie/);
  const badIndex = cube.geometry.clone();
  badIndex.index.setX(0, 65000);
  await assert.rejects(buildObstacleMask(grid, floor, [mesh(badIndex)]), /Indice/);
  const partial = cube.geometry.clone();
  partial.setDrawRange(1, 3);
  await assert.rejects(buildObstacleMask(grid, floor, [mesh(partial)]), /drawRange/);
  await assert.rejects(buildObstacleMask(grid, floor, [new THREE.InstancedMesh(cube.geometry, cube.material, 1)]), /statique/);
  await assert.rejects(buildObstacleMask(grid, floor, [new THREE.SkinnedMesh(cube.geometry)]), /statique/);
  const morph = mesh(cube.geometry);
  morph.morphTargetInfluences = [0.2];
  await assert.rejects(buildObstacleMask(grid, floor, [morph]), /statique/);
  assert.equal(created, before);

  // Cost bound: reject a large overlapping open soup before its SAT tests.
  const budgetGrid = createGridSpec('XL', 2);
  const triangle = [-1, -1, -1, 2, 4, 2, -1, 4, 2];
  const soup = Float64Array.from(Array.from({ length: 30 }, () => triangle).flat());
  const identity = new THREE.Matrix4().elements;
  assert.throws(() => voxelizeObstacles({ grid: budgetGrid, floorCenter: [0, 0, 0], meshes: [
    { triangles: soup, matrixWorld: identity },
  ] }), /Budget obstacle/);

  // Cancellation before extraction, during its cooperative copy, and in flight.
  const early = new AbortController(); early.abort();
  await assert.rejects(buildObstacleMask(grid, floor, [cube], early.signal), { name: 'AbortError' });
  const extraction = new AbortController();
  const extractionBuild = buildObstacleMask(grid, floor, [fixtures[1][1]], extraction.signal);
  extraction.abort();
  await assert.rejects(extractionBuild, { name: 'AbortError' });
  assert.equal(created, before, 'cancelled extraction never starts a Worker');
  const inFlight = new AbortController();
  // Cancel after submission, before the parent can deliver a Worker reply.
  // A fixed 10 ms delay races the real Worker and occasionally misses the build.
  afterPost = () => { queueMicrotask(() => inFlight.abort()); };
  await assert.rejects(buildObstacleMask(grid, floor, [cube], inFlight.signal), { name: 'AbortError' });
  afterPost = undefined;
  // A genuine Worker-side error must also terminate its Worker.
  await assert.rejects(buildObstacleMask(grid, floor, [mesh(cube.geometry, [1e9, 0, 0])]), /Coordonnées/);
  assert.equal(active.size, 0);
  assert.equal(created, released);
  // Browser transport failures also release resources; never leave a pending build.
  for (const failure of ['post', 'error', 'messageerror', 'mask', 'null']) {
    let terminations = 0;
    globalThis.Worker = class {
      postMessage() {
        if (failure === 'post') throw new Error('Transfert impossible.');
        queueMicrotask(() => {
          if (failure === 'error') this.onerror({ message: 'Module introuvable.', preventDefault() {} });
          else if (failure === 'messageerror') this.onmessageerror();
          else this.onmessage({ data: failure === 'null' ? null : { mask: new Uint8Array(1) } });
        });
      }
      terminate() { terminations++; }
    };
    await assert.rejects(buildObstacleMask(grid, floor, [cube]), /Transfert|Module|illisible|invalide/);
    assert.equal(terminations, 1);
  }
  globalThis.Worker = undefined;
  await assert.rejects(buildObstacleMask(grid, floor, []), /Worker requis/);
  console.log(`[core-obstacles] PASS: analytic M, transforms, clipping, shells, limits, cancellation; ${released}/${created} Workers released. CPU only.`);
} finally {
  for (const worker of active) worker.terminate();
  globalThis.Worker = previousWorker;
}
