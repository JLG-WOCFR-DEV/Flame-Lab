/**
 * C239: lazy Basis Universal (.ktx2) loader for HD showcase scenes.
 * Loaded ONLY after a showcase scene opens in Détaillé or Ultra: zero extra bytes
 * or worker pools are created on the studio's default landing view or in Équilibré.
 *
 * Every asset under public/basis/ and public/scene-library/hd/ is referenced via a
 * literal '/...' string so scripts/check-v2-scope.mjs keeps the v2 closure exact.
 */
import * as THREE from 'three/webgpu';
import type { RenderProfileId } from '../../core/renderProfiles.ts';
import type { ShowcasePbrSet, ShowcaseTextureMap } from '../../core/render/showcaseLook.ts';

export type HdTextureSlot = 'bark' | 'oakLeaf' | 'stone' | 'timber';

// Served under the build base (relative builds, artifact hosting); '/' in dev and Node tests.
const withBase = (path: string) => `${import.meta.env?.BASE_URL ?? '/'}${path.slice(1)}`;

export const BASIS_TRANSCODER_PATH = withBase('/basis/');
export const BASIS_TRANSCODER_ASSETS: readonly string[] = [
  withBase('/basis/basis_transcoder.js'),
  withBase('/basis/basis_transcoder.wasm'),
];

interface HdSlotManifest {
  readonly albedo: string;
  readonly normal: string;
  readonly orm?: string;
  readonly clamp: boolean;
}

export const HD_TEXTURE_MANIFEST: Readonly<Record<HdTextureSlot, HdSlotManifest>> = {
  bark: {
    albedo: withBase('/scene-library/hd/bark-albedo.ktx2'),
    normal: withBase('/scene-library/hd/bark-normal.ktx2'),
    orm: withBase('/scene-library/hd/bark-orm.ktx2'),
    clamp: false,
  },
  oakLeaf: {
    albedo: withBase('/scene-library/hd/oak-leaf-albedo.ktx2'),
    normal: withBase('/scene-library/hd/oak-leaf-normal.ktx2'),
    clamp: true,
  },
  stone: {
    albedo: withBase('/scene-library/hd/stone-albedo.ktx2'),
    normal: withBase('/scene-library/hd/stone-normal.ktx2'),
    orm: withBase('/scene-library/hd/stone-orm.ktx2'),
    clamp: false,
  },
  timber: {
    albedo: withBase('/scene-library/hd/timber-albedo.ktx2'),
    normal: withBase('/scene-library/hd/timber-normal.ktx2'),
    orm: withBase('/scene-library/hd/timber-orm.ktx2'),
    clamp: false,
  },
};

/** Pure CPU helper: HD .ktx2 textures stream only on Détaillé and Ultra. */
export function shouldLoadHdTextures(profile: RenderProfileId | undefined): boolean {
  return profile === 'detailed' || profile === 'ultra';
}

export interface LoadedHdTextures {
  readonly map: ShowcaseTextureMap;
  readonly list: readonly THREE.Texture[];
  dispose(): void;
}

export function disposeHdTextures(loaded: LoadedHdTextures | null | undefined): void {
  loaded?.dispose();
}

/**
 * Fetch and transcode the requested .ktx2 PBR slots using Three's KTX2Loader.
 * Aborts cleanly, releases partial GPU textures on failure/cancel, and disposes
 * the transcoder worker pool immediately after finishing.
 */
export async function loadHdTextureSet(
  renderer: THREE.WebGPURenderer,
  slots: readonly HdTextureSlot[],
  signal?: AbortSignal,
): Promise<LoadedHdTextures> {
  signal?.throwIfAborted();
  const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
  signal?.throwIfAborted();
  const loader = new KTX2Loader();
  loader.setTranscoderPath(BASIS_TRANSCODER_PATH);
  loader.detectSupport(renderer);

  const owned: THREE.Texture[] = [];
  const disposeAll = () => {
    for (const tex of owned.splice(0)) tex.dispose();
  };

  try {
    const loadOne = async (url: string, srgb: boolean, clampEdges: boolean): Promise<THREE.Texture> => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`Texture HD indisponible (${response.status}) : ${url}`);
      const buffer = await response.arrayBuffer();
      signal?.throwIfAborted();
      const tex = await new Promise<THREE.CompressedTexture>((resolve, reject) => {
        loader.parse(buffer, resolve, reject);
      });
      if (signal?.aborted) {
        tex.dispose();
        signal.throwIfAborted();
      }
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = clampEdges ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      owned.push(tex);
      return tex;
    };

    const result: Partial<Record<HdTextureSlot, ShowcasePbrSet>> = {};
    for (const slot of slots) {
      const entry = HD_TEXTURE_MANIFEST[slot];
      const albedo = await loadOne(entry.albedo, true, entry.clamp);
      const normal = await loadOne(entry.normal, false, entry.clamp);
      const orm = entry.orm ? await loadOne(entry.orm, false, entry.clamp) : undefined;
      result[slot] = orm ? { albedo, normal, orm } : { albedo, normal };
    }

    let disposed = false;
    return {
      map: result,
      list: owned,
      dispose() {
        if (disposed) return;
        disposed = true;
        disposeAll();
      },
    };
  } catch (error) {
    disposeAll();
    throw error;
  } finally {
    loader.dispose();
  }
}
