import type { Group, Mesh, Object3D } from 'three';
import type { GridSpec } from '../../core/sim/gridSpec.ts';
import type { PresetId } from '../../core/presets.ts';
import { buildObstacleMask } from '../../core/obstacles/index.ts';
import { disposeDecor } from './disposeDecor.ts';
import type { StudioScene } from './catalogue.ts';

interface SceneCore {
  readonly presetId: PresetId;
  readonly solverForTools: { readonly grid: GridSpec };
  readonly scene: { getObjectByName(name: string): Object3D | undefined };
  setExtraProps(objects: readonly Object3D[]): void;
  setObstacleMask(mask: Uint8Array | null): void;
}

/** Fetch is abortable; GLTF parsing is fenced and its late resources released. */
export async function loadSceneModel(asset: string, signal: AbortSignal): Promise<Group> {
  const response = await fetch(asset, { signal });
  if (!response.ok) throw new Error(`Décor indisponible (${response.status}).`);
  const data = await response.arrayBuffer();
  signal.throwIfAborted();
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  signal.throwIfAborted();
  const gltf = await new GLTFLoader().parseAsync(data, new URL('.', new URL(asset, location.href)).href);
  if (signal.aborted) { disposeDecor(gltf.scene); signal.throwIfAborted(); }
  return gltf.scene;
}

interface SceneDependencies {
  load: typeof loadSceneModel;
  mask: (grid: GridSpec, floor: readonly [number, number, number], meshes: readonly Mesh[], signal: AbortSignal) => Promise<Uint8Array>;
}

/** One structural build, never a metrics/frame subscription; no renderer/device. */
export function createSceneSession(core: SceneCore, dependencies: SceneDependencies = { load: loadSceneModel, mask: buildObstacleMask }) {
  let revision = 0;
  let disposed = false;
  let controller: AbortController | undefined;
  let active: { scene: StudioScene; grid: GridSpec; decor: Group; mask: Uint8Array } | undefined;
  let restoreFloor: (() => void) | undefined;
  const clear = () => {
    revision++;
    controller?.abort();
    core.setExtraProps([]);
    core.setObstacleMask(null);
    restoreFloor?.(); restoreFloor = undefined;
    if (active) disposeDecor(active.decor);
    active = undefined;
  };
  const attach = (decor: Group, mask: Uint8Array) => {
    core.setObstacleMask(mask);
    core.setExtraProps([decor]);
    restoreFloor?.();
    restoreFloor = undefined;
    const floor = core.scene.getObjectByName('core/floor');
    if (floor) {
      const visible = floor.visible;
      floor.visible = false;
      restoreFloor = () => { floor.visible = visible; };
    }
  };
  return {
    /** Rebind the current decor to a newly built solver without fetching or voxelizing it again. */
    reattach(scene: StudioScene): boolean {
      if (disposed || active?.scene !== scene || core.presetId !== scene.preset) return false;
      const grid = core.solverForTools.grid;
      if (active.grid.cellSize !== grid.cellSize || !active.grid.dims.every((dim, axis) => dim === grid.dims[axis])) return false;
      attach(active.decor, active.mask);
      return true;
    },
    clear: () => { if (!disposed) clear(); },
    async load(scene: StudioScene | null, signal?: AbortSignal): Promise<boolean> {
      if (disposed) return false;
      clear();
      if (!scene) return true;
      const ticket = revision;
      const grid = core.solverForTools.grid;
      const request = new AbortController();
      controller = request;
      const abort = () => request.abort();
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      let pending: Group | undefined;
      const current = () => !disposed && !request.signal.aborted && ticket === revision
        && core.solverForTools.grid === grid && core.presetId === scene.preset;
      try {
        pending = await dependencies.load(scene.asset, request.signal);
        if (!current()) return false;
        const { assembleDecor } = await import('./decor.ts');
        if (!current()) return false;
        const assembled = assembleDecor(pending, scene);
        pending = assembled.root;
        const mask = await dependencies.mask(grid, [0, 0, 0], assembled.meshes, request.signal);
        if (!current()) return false;
        attach(pending, mask);
        active = { scene, grid, decor: pending, mask };
        pending = undefined;
        return true;
      } catch (error) {
        if (!current()) return false;
        clear();
        throw error;
      } finally {
        signal?.removeEventListener('abort', abort);
        if (pending) disposeDecor(pending);
      }
    },
    dispose() { if (!disposed) { clear(); disposed = true; } },
  };
}
