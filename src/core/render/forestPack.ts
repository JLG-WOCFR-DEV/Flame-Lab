/**
 * C241, C242: what is scanned (public/scene-library/foret/). Stones, soil, bark, dead wood, ferns and dry grass are
 * photogrammetry, the sawn ends and the far forest are photographs; every one is CC0, from Poly Haven and ambientCG
 * (THIRD_PARTY_NOTICES.md), lightened by the lot. Fetched once per core, beside the fire and never before it; each
 * transcoder is released at once.
 */
import type * as THREE from 'three/webgpu';

const withBase = (path: string) => `${import.meta.env?.BASE_URL ?? '/'}${path.slice(1)}`;

const COLORS = {
  sol: withBase('/scene-library/foret/sol-couleur.ktx2'), mousse: withBase('/scene-library/foret/mousse-couleur.ktx2'),
  pit: withBase('/scene-library/foret/pit-couleur.ktx2'), ecorce: withBase('/scene-library/foret/ecorce-couleur.ktx2'),
  tronc: withBase('/scene-library/foret/tronc-couleur.ktx2'), souche: withBase('/scene-library/foret/souche-couleur.ktx2'),
  branche: withBase('/scene-library/foret/branche-couleur.ktx2'), debris: withBase('/scene-library/foret/debris-couleur.ktx2'),
  fougere: withBase('/scene-library/foret/fougere-couleur.ktx2'), herbe: withBase('/scene-library/foret/herbe-couleur.ktx2'),
} as const;
const RELIEFS = {
  sol: withBase('/scene-library/foret/sol-relief.ktx2'), mousse: withBase('/scene-library/foret/mousse-relief.ktx2'),
  pit: withBase('/scene-library/foret/pit-relief.ktx2'), ecorce: withBase('/scene-library/foret/ecorce-relief.ktx2'),
  tronc: withBase('/scene-library/foret/tronc-relief.ktx2'), souche: withBase('/scene-library/foret/souche-relief.ktx2'),
  branche: withBase('/scene-library/foret/branche-relief.ktx2'),
} as const;
const WOOD = { bark: withBase('/scene-library/foret/buche-couleur.ktx2'), end: withBase('/scene-library/foret/bout-couleur.ktx2') } as const;
const MODELS = withBase('/scene-library/foret/foret.glb');
const SKY = withBase('/scene-library/foret/ciel.webp');
const TRANSCODER = withBase('/basis/');

export type ForestColor = keyof typeof COLORS;
export type ForestRelief = keyof typeof RELIEFS;

/** The logs: bark with its height in alpha, once around; two sawn ends side by side, each filling its half. */
export interface WoodScans { readonly bark: THREE.Texture; readonly end: THREE.Texture; dispose(): void }

export interface ForestPack {
  readonly color: Readonly<Record<ForestColor, THREE.Texture>>;
  readonly relief: Readonly<Record<ForestRelief, THREE.Texture>>;
  /** The photograph: longitude across, from 59.2° above the horizon (top row) to 28.7° below. */
  readonly sky: THREE.Texture;
  /** Scans by name, in metres, their foot at y = 0. */
  readonly shapes: ReadonlyMap<string, THREE.BufferGeometry>;
  dispose(): void;
}

async function bytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Forêt indisponible (${response.status}) : ${url}`);
  return response.arrayBuffer();
}

/** C251: the weapon of the hand-held jet, put together from scanned parts. */
const ARMS = { color: withBase('/scene-library/arme/couleur.ktx2') } as const;
const ARMS_RELIEF = { relief: withBase('/scene-library/arme/relief.ktx2'), matter: withBase('/scene-library/arme/matiere.ktx2') } as const;
const ARMS_MODEL = withBase('/scene-library/arme/arme.glb');
export interface ArmsPack { readonly color: THREE.Texture; readonly relief: THREE.Texture; readonly matter: THREE.Texture; readonly shape: THREE.BufferGeometry; dispose(): void }

type Transcoder = import('three/addons/loaders/KTX2Loader.js').KTX2Loader;
/** One transcoder per renderer for the sets that load at the same time; the last one to finish releases it. */
const transcoders = new WeakMap<THREE.WebGPURenderer, { loader: Transcoder; users: number }>();

/** A transcoder, and all that is read through it: released together if any of it fails. */
async function opener(renderer: THREE.WebGPURenderer, signal: AbortSignal) {
  const [{ KTX2Loader }, three] = await Promise.all([import('three/addons/loaders/KTX2Loader.js'), import('three/webgpu')]);
  signal.throwIfAborted();
  let shared = transcoders.get(renderer);
  if (!shared) {
    shared = { loader: new KTX2Loader().setTranscoderPath(TRANSCODER).setWorkerLimit(2).detectSupport(renderer), users: 0 };
    transcoders.set(renderer, shared);
  }
  shared.users += 1;
  const { loader } = shared;
  const leave = () => { if ((shared.users -= 1) === 0) { transcoders.delete(renderer); loader.dispose(); } };
  const owned: { dispose(): void }[] = [];
  const release = () => { for (const item of owned.splice(0)) item.dispose(); };
  const texture = async (url: string, srgb: boolean) => {
    const data = await bytes(url, signal);
    // A worker that cannot start never answers: the wait has an end, and the scene its fallback.
    let late: ReturnType<typeof setTimeout> | undefined;
    const map = await new Promise<THREE.CompressedTexture>((resolve, reject) => {
      late = setTimeout(() => reject(new Error('Transcodeur Basis muet.')), 20000);
      loader.parse(data, resolve, reject);
    }).finally(() => clearTimeout(late));
    owned.push(map);
    map.colorSpace = srgb ? three.SRGBColorSpace : three.NoColorSpace;
    map.wrapS = map.wrapT = three.RepeatWrapping;
    map.anisotropy = 8;
    map.needsUpdate = true;
    return map;
  };
  const all = async <K extends string>(files: Readonly<Record<K, string>>, srgb: boolean) =>
    Object.fromEntries(await Promise.all((Object.entries(files) as [K, string][]).map(async ([name, url]) => [name, await texture(url, srgb)]))) as Record<K, THREE.Texture>;
  /** Every request settles before a failure is reported: nothing arrives after the release. */
  const settle = async <T extends readonly unknown[]>(work: { [I in keyof T]: Promise<T[I]> }): Promise<T> => {
    const parts = await Promise.allSettled(work);
    leave();
    const failed = parts.find((part) => part.status === 'rejected');
    if (failed || signal.aborted) { release(); throw failed?.reason ?? signal.reason; }
    return parts.map((part) => (part as PromiseFulfilledResult<unknown>).value) as unknown as T;
  };
  return { three, owned, release, all, settle };
}

async function loadWoodScans(renderer: THREE.WebGPURenderer, signal: AbortSignal): Promise<WoodScans> {
  const { all, settle, release } = await opener(renderer, signal);
  const [maps] = await settle<[Record<keyof typeof WOOD, THREE.Texture>]>([all(WOOD, true)]);
  return { ...maps, dispose: release };
}

async function loadForestPack(renderer: THREE.WebGPURenderer, signal: AbortSignal): Promise<ForestPack> {
  const [{ three, owned, release, all, settle }, { GLTFLoader }] = await Promise.all([opener(renderer, signal), import('three/addons/loaders/GLTFLoader.js')]);
  const photograph = async () => {
    const image = await createImageBitmap(new Blob([await bytes(SKY, signal)], { type: 'image/webp' }));
    const map = new three.Texture(image);
    owned.push({ dispose: () => { map.dispose(); image.close(); } });
    map.colorSpace = three.SRGBColorSpace;
    map.wrapS = three.RepeatWrapping;
    map.flipY = false;
    map.needsUpdate = true;
    return map;
  };
  const models = async () => {
    const { scene } = await new GLTFLoader().parseAsync(await bytes(MODELS, signal), '');
    const shapes = new Map<string, THREE.BufferGeometry>();
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      (mesh.material as THREE.Material).dispose();
      owned.push(mesh.geometry);
      shapes.set(mesh.name, mesh.geometry);
    });
    return shapes;
  };
  const [color, relief, sky, shapes] = await settle<[ForestPack['color'], ForestPack['relief'], THREE.Texture, ForestPack['shapes']]>(
    [all(COLORS, true), all(RELIEFS, false), photograph(), models()]);
  return { color, relief, sky, shapes, dispose: release };
}

async function loadArmsPack(renderer: THREE.WebGPURenderer, signal: AbortSignal): Promise<ArmsPack> {
  const [{ owned, release, all, settle }, { GLTFLoader }] = await Promise.all([opener(renderer, signal), import('three/addons/loaders/GLTFLoader.js')]);
  const model = async () => {
    const { scene } = await new GLTFLoader().parseAsync(await bytes(ARMS_MODEL, signal), '');
    let shape: THREE.BufferGeometry | null = null;
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      (mesh.material as THREE.Material).dispose();
      owned.push(mesh.geometry);
      shape = mesh.geometry;
    });
    if (!shape) throw new Error('Arme sans maillage.');
    return shape as THREE.BufferGeometry;
  };
  const [color, relief, shape] = await settle<[Record<keyof typeof ARMS, THREE.Texture>, Record<keyof typeof ARMS_RELIEF, THREE.Texture>, THREE.BufferGeometry]>([all(ARMS, true), all(ARMS_RELIEF, false), model()]);
  return { ...color, ...relief, shape, dispose: release };
}

/** What one core has asked for: each set once, kept until the core goes away. */
export class ScanSource {
  private readonly abort = new AbortController();
  private readonly pending = new Map<string, Promise<{ dispose(): void }>>();
  private readonly renderer: THREE.WebGPURenderer;

  constructor(renderer: THREE.WebGPURenderer) { this.renderer = renderer; }

  readonly forest = (): Promise<ForestPack> => this.once('forest', loadForestPack);
  readonly wood = (): Promise<WoodScans> => this.once('wood', loadWoodScans);
  readonly arms = (): Promise<ArmsPack> => this.once('arms', loadArmsPack);

  private once<T extends { dispose(): void }>(name: string, load: (renderer: THREE.WebGPURenderer, signal: AbortSignal) => Promise<T>): Promise<T> {
    let asked = this.pending.get(name) as Promise<T> | undefined;
    if (!asked) {
      // A failure is not kept: the next scene asks again.
      asked = load(this.renderer, this.abort.signal).catch((error) => { this.pending.delete(name); throw error; });
      this.pending.set(name, asked);
    }
    return asked;
  }

  /** Idempotent. */
  dispose(): void {
    this.abort.abort();
    for (const asked of this.pending.values()) asked.then((pack) => pack.dispose(), () => undefined);
    this.pending.clear();
  }
}
