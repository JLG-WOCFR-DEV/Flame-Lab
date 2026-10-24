/**
 * Static mesh obstacles for Flame Core v2 (visual occupancy, no GPU access).
 * buildObstacleMask(grid, floorCenter, meshes, signal?) → Promise<Uint8Array>
 *
 * Pass explicit THREE.Mesh instances from a GLTFLoader scene, in world units.
 * Snapshot current static transforms/drawRange, then voxelise in a dedicated
 * module Worker. Never call per frame. Unsupported deformations are rejected.
 * No main-thread voxelisation fallback. Cancellation terminates the Worker;
 * completion/error also releases it. Inputs are never transferred or mutated.
 * The caller owns invalidation/application: abort a stale build before changing
 * geometry, pose, grid or scene, clear the old mask, and only apply the newest
 * result via FlameSolver.setSolidMask(). See README.md for the console demo.
 */
import type { Mesh } from 'three';
import type { GridSpec } from '../sim/gridSpec.ts';
import type { Vec3 } from '../sim/emitters.ts';
import { OBSTACLE_LIMITS, validateObstacleGrid, type ObstacleMeshSnapshot } from './contracts.ts';

export { OBSTACLE_LIMITS } from './contracts.ts';

const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function snapshotMeshes(meshes: readonly Mesh[], signal?: AbortSignal): Promise<ObstacleMeshSnapshot[]> {
  if (meshes.length > OBSTACLE_LIMITS.meshes) throw new RangeError('Limite de meshes obstacles dépassée.');
  let totalTriangles = 0;
  const entries = meshes.map((mesh) => {
    signal?.throwIfAborted();
    if (!mesh.isMesh || 'isSkinnedMesh' in mesh || 'isInstancedMesh' in mesh || 'isBatchedMesh' in mesh
      || mesh.morphTargetInfluences?.some((weight) => weight !== 0)) {
      throw new TypeError('Obstacle : Mesh statique requis (sans skin, instances ou morph actif).');
    }
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    if (!position || position.itemSize !== 3) throw new TypeError('Obstacle sans positions xyz.');
    const count = index?.count ?? position.count;
    const start = geometry.drawRange.start;
    const size = Math.min(geometry.drawRange.count, count - start);
    if (!Number.isSafeInteger(start) || start < 0 || start > count || start % 3 !== 0
      || !Number.isSafeInteger(size) || size < 0 || size % 3 !== 0) {
      throw new RangeError('drawRange obstacle invalide : triangles complets requis.');
    }
    totalTriangles += size / 3;
    if (totalTriangles > OBSTACLE_LIMITS.triangles) throw new RangeError('Limite de triangles obstacles dépassée.');
    mesh.updateWorldMatrix(true, false);
    const matrixWorld = [...mesh.matrixWorld.elements];
    if (!matrixWorld.every(Number.isFinite) || matrixWorld[3] !== 0 || matrixWorld[7] !== 0
      || matrixWorld[11] !== 0 || matrixWorld[15] !== 1 || mesh.matrixWorld.determinant() === 0) {
      throw new RangeError('Transformation obstacle affine, finie et inversible requise.');
    }
    return { position, index, start, size, matrixWorld };
  });
  const snapshots: ObstacleMeshSnapshot[] = [];
  let copied = 0;
  for (const { position, index, start, size, matrixWorld } of entries) {
    const triangles = new Float64Array(size * 3);
    for (let i = 0; i < size; i += 1) {
      const vertex = index ? index.getX(start + i) : start + i;
      if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= position.count) throw new RangeError('Indice obstacle hors positions.');
      const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new RangeError('Position obstacle non finie.');
      triangles.set([x, y, z], i * 3);
      if (++copied % 6144 === 0) {
        await yieldToMain();
        signal?.throwIfAborted();
      }
    }
    snapshots.push({ triangles, matrixWorld });
  }
  signal?.throwIfAborted();
  return snapshots;
}

export async function buildObstacleMask(
  grid: GridSpec,
  floorCenter: Vec3,
  meshes: readonly Mesh[],
  signal?: AbortSignal,
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  validateObstacleGrid(grid, floorCenter);
  if (typeof Worker === 'undefined') throw new Error('Worker requis pour construire les obstacles.');
  // Capture the domain before the first asynchronous yield too.
  const domain: GridSpec = { ...grid, dims: [...grid.dims], worldSize: [...grid.worldSize] };
  const floor: Vec3 = [...floorCenter];
  const snapshots = await snapshotMeshes(meshes, signal);
  signal?.throwIfAborted();
  // Keep Effect out of the default recipe's startup graph and out of the Worker.
  const { runObstacleWorker } = await import('./workerEffect.ts');
  signal?.throwIfAborted();
  return runObstacleWorker({ grid: domain, floorCenter: floor, meshes: snapshots }, signal);
}
