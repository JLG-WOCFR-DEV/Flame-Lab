import type { Group, Mesh, Object3D } from 'three';
import { createGridSpec, type GridSpec } from '../../core/sim/gridSpec.ts';
import type { Vec3 } from '../../core/sim/emitters.ts';
import { getPreset, type PresetId } from '../../core/presets.ts';
import { decorPositionId } from '../../core/persistence/scenePositions.ts';
import type { SceneDocument } from '../../core/persistence/sceneDocument.ts';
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

const sceneDependencies = { load: loadSceneModel, mask: buildObstacleMask };
type PreparedDecor = { scene: StudioScene; grid: GridSpec; decor: Group; mask: Uint8Array };

export async function prepareSceneDecor(scene: StudioScene, grid: GridSpec, signal: AbortSignal, position?: Vec3, dependencies: SceneDependencies = sceneDependencies): Promise<PreparedDecor> {
  let pending = await dependencies.load(scene.asset, signal);
  try {
    signal.throwIfAborted();
    const { assembleDecor } = await import('./decor.ts');
    signal.throwIfAborted();
    const assembled = assembleDecor(pending, scene);
    pending = assembled.root;
    if (position) pending.position.set(...position);
    const mask = await dependencies.mask(grid, [0, 0, 0], assembled.meshes, signal);
    signal.throwIfAborted();
    return { scene, grid, decor: pending, mask };
  } catch (error) {
    disposeDecor(pending);
    throw error;
  }
}

function sameGrid(a: GridSpec, b: GridSpec): boolean {
  return a.cellSize === b.cellSize && a.dims.every((dim, axis) => dim === b.dims[axis]);
}

export async function prepareMovedDecor(scene: StudioScene | null, document: SceneDocument, signal: AbortSignal) {
  const position = scene && document.obstacles?.[decorPositionId(scene.id)];
  if (!scene || !position) return undefined;
  const preset = getPreset(document.preset);
  const grid = createGridSpec(document.tier, preset.worldHeight * (document.domainScale ?? 1), preset.aspect, document.domainSteps);
  return prepareSceneDecor(scene, grid, signal, position);
}

/** One structural build, never a metrics/frame subscription; no renderer/device. */
export function createSceneSession(core: SceneCore, dependencies: SceneDependencies = sceneDependencies) {
  let revision = 0;
  let disposed = false;
  let controller: AbortController | undefined;
  let active: PreparedDecor | undefined;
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
      if (!sameGrid(active.grid, grid)) return false;
      attach(active.decor, active.mask);
      return true;
    },
    adopt(next: PreparedDecor): void {
      if (disposed || core.presetId !== next.scene.preset || !sameGrid(core.solverForTools.grid, next.grid)) {
        throw new Error('Décor préparé pour une autre scène.');
      }
      clear();
      attach(next.decor, next.mask);
      active = next;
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
      let pending: PreparedDecor | undefined;
      const current = () => !disposed && !request.signal.aborted && ticket === revision
        && core.solverForTools.grid === grid && core.presetId === scene.preset;
      try {
        pending = await prepareSceneDecor(scene, grid, request.signal, undefined, dependencies);
        if (!current()) return false;
        attach(pending.decor, pending.mask);
        active = pending;
        pending = undefined;
        return true;
      } catch (error) {
        if (!current()) return false;
        clear();
        throw error;
      } finally {
        signal?.removeEventListener('abort', abort);
        if (pending) disposeDecor(pending.decor);
      }
    },
    dispose() { if (!disposed) { clear(); disposed = true; } },
  };
}
