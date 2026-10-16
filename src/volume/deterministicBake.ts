import type { PngSequenceManifest } from './pngSequenceArchive';

export const DETERMINISTIC_BAKE_SCHEMA_VERSION = 1 as const;
export const DETERMINISTIC_BAKE_METHOD = 'deterministic-png-alpha-flipbook-v1' as const;
export const PNG_ALPHA_METHOD = 'black-plate-max-channel-unpremultiply-v1' as const;
export const COVERAGE_PNG_ALPHA_METHOD = 'scene-coverage-transmittance-max-emission-v1' as const;
export type PngAlphaMethod=typeof PNG_ALPHA_METHOD|typeof COVERAGE_PNG_ALPHA_METHOD;
/** The image container schema is unchanged; alpha algorithms are versioned IDs. */
export function parsePngAlphaMethod(value:unknown):PngAlphaMethod|'opaque' {
  if(value===PNG_ALPHA_METHOD||value===COVERAGE_PNG_ALPHA_METHOD||value==='opaque')return value;
  throw new Error('Méthode alpha PNG inconnue.');
}

export interface DeterministicBakeOptions {
  /** In-memory cancellation only; excluded from sanitized options and sidecars. */
  signal?: AbortSignal;
  /** Explicit rollback; alphaMethod in the sidecar records the actual method. */
  legacyAlpha?: boolean;
  /** Transient delivery choice; atlas v1 metadata and scene formats stay unchanged. */
  output?: 'atlas' | 'sequence';
  frameCount?: number;
  fps?: number;
  startTime?: number;
  columns?: number;
  seed?: number;
  alphaThreshold?: number;
  /** Explicit library shoot: opaque stage, downsampled tiles and a PNG master. */
  libraryPlate?: string | null;
  tileSize?: number;
}

export interface SanitizedDeterministicBakeOptions {
  frameCount: number;
  fps: number;
  startTime: number;
  columns: number;
  seed: number;
  alphaThreshold: number;
  libraryPlate: string | null;
  tileSize: number;
}

export interface DeterministicBakeFrame {
  index: number;
  requestedTime: number;
  simulationStep: number;
  simulationTime: number;
}

export interface DeterministicBakeSidecar {
  schemaVersion: typeof DETERMINISTIC_BAKE_SCHEMA_VERSION;
  method: typeof DETERMINISTIC_BAKE_METHOD | 'deterministic-opaque-library-v1';
  alphaMethod: PngAlphaMethod | 'opaque';
  applicationVersion: string;
  generatedAt: string;
  options: SanitizedDeterministicBakeOptions;
  frameSize: readonly [number, number];
  atlasSize: readonly [number, number];
  rows: number;
  camera: {
    position: readonly [number, number, number];
    quaternion: readonly [number, number, number, number];
    fov: number;
  };
  effectiveQuality?: { raySteps: number; renderScale: number; grid: readonly number[] };
  controlsFingerprint: string;
  frames: DeterministicBakeFrame[];
}

export interface DeterministicBakeArtifact {
  blob: Blob;
  fileName: string;
  sidecarFileName: string;
  sidecar: DeterministicBakeSidecar | PngSequenceManifest;
  output?: 'atlas' | 'sequence';
  sequenceManifest?: PngSequenceManifest;
}

const finite = (value: unknown, fallback: number): number => (
  Number.isFinite(value) ? Number(value) : fallback
);

export function sanitizeDeterministicBakeOptions(
  options: DeterministicBakeOptions = {},
): SanitizedDeterministicBakeOptions {
  const frameCount = Math.round(Math.min(256, Math.max(1, finite(options.frameCount, 16))));
  const fps = Math.min(120, Math.max(1, finite(options.fps, 24)));
  return {
    frameCount,
    fps,
    libraryPlate: typeof options.libraryPlate === 'string' && /^#[0-9a-f]{6}$/i.test(options.libraryPlate)
      ? options.libraryPlate : null,
    tileSize: Math.round(Math.min(1024, Math.max(64, finite(options.tileSize, 256)))),
    startTime: Math.min(600, Math.max(0, finite(options.startTime, 0))),
    columns: Math.round(Math.min(frameCount, Math.max(1, finite(
      options.columns,
      Math.ceil(Math.sqrt(frameCount)),
    )))),
    seed: Math.round(finite(options.seed, 0x464c414d)) >>> 0,
    alphaThreshold: Math.min(0.95, Math.max(0, finite(options.alphaThreshold, 0.01))),
  };
}

export function createDeterministicBakeFrames(
  options: SanitizedDeterministicBakeOptions,
  simulationStepSeconds: number,
): DeterministicBakeFrame[] {
  const dt = Math.max(1e-6, finite(simulationStepSeconds, 1 / 120));
  return Array.from({ length: options.frameCount }, (_, index) => {
    const requestedTime = options.startTime + index / options.fps;
    const simulationStep = Math.max(0, Math.round(requestedTime / dt));
    return {
      index,
      requestedTime,
      simulationStep,
      simulationTime: simulationStep * dt,
    };
  });
}

/** Explicit export-only CPU readback transform; never call from the frame loop. */
export function deriveStraightAlphaPixels(
  source: Uint8ClampedArray,
  alphaThreshold = 0.01,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(source.length);
  const threshold = Math.min(0.95, Math.max(0, finite(alphaThreshold, 0.01)));
  for (let offset = 0; offset < source.length; offset += 4) {
    const maximum = Math.max(source[offset], source[offset + 1], source[offset + 2]) / 255;
    const alpha = maximum <= threshold
      ? 0
      : Math.min(1, (maximum - threshold) / (1 - threshold));
    const scale = maximum > 1e-6 ? 1 / maximum : 0;
    output[offset] = source[offset] * scale;
    output[offset + 1] = source[offset + 1] * scale;
    output[offset + 2] = source[offset + 2] * scale;
    output[offset + 3] = Math.round(alpha * 255);
  }
  return output;
}

/** Coverage preserves dark solids/smoke; LDR emissive support keeps fire visible. */
export function deriveCoveredStraightAlphaPixels(source:Uint8ClampedArray,coverage:Uint8Array,alphaThreshold=.01):Uint8ClampedArray {
  if(source.length%4!==0||coverage.length!==source.length/4)throw new Error('Couverture alpha de taille incompatible.');
  const output=new Uint8ClampedArray(source.length),threshold=Math.min(.95,Math.max(0,finite(alphaThreshold,.01)));
  for(let offset=0;offset<source.length;offset+=4){
    const maximum=Math.max(source[offset],source[offset+1],source[offset+2])/255;
    const alpha=Math.max(coverage[offset/4]/255,maximum>threshold?maximum:0);
    const scale=alpha>0?1/alpha:0;
    for(let k=0;k<3;k++)output[offset+k]=source[offset+k]*scale;
    output[offset+3]=Math.round(alpha*255);
  }
  return output;
}

export function createDeterministicBakeSidecar(input: {
  applicationVersion: string;
  options: SanitizedDeterministicBakeOptions;
  frameSize: readonly [number, number];
  camera: DeterministicBakeSidecar['camera'];
  effectiveQuality?: { raySteps: number; renderScale: number; grid: readonly number[] };
  controlsFingerprint: string;
  frames: DeterministicBakeFrame[];
  generatedAt?: string;
  alphaMethod?: PngAlphaMethod;
}): DeterministicBakeSidecar {
  const rows = Math.ceil(input.options.frameCount / input.options.columns);
  return {
    schemaVersion: DETERMINISTIC_BAKE_SCHEMA_VERSION,
    method: input.options.libraryPlate ? 'deterministic-opaque-library-v1' : DETERMINISTIC_BAKE_METHOD,
    alphaMethod: parsePngAlphaMethod(input.options.libraryPlate ? 'opaque' : (input.alphaMethod??PNG_ALPHA_METHOD)),
    applicationVersion: input.applicationVersion,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    options: input.options,
    frameSize: [...input.frameSize],
    atlasSize: [
      input.frameSize[0] * input.options.columns,
      input.frameSize[1] * rows,
    ],
    rows,
    camera: {
      position: [...input.camera.position],
      quaternion: [...input.camera.quaternion],
      fov: input.camera.fov,
    },
    ...(input.effectiveQuality ? { effectiveQuality: input.effectiveQuality } : {}),
    controlsFingerprint: input.controlsFingerprint,
    frames: input.frames.map((frame) => ({ ...frame })),
  };
}
