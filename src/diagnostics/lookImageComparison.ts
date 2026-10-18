/**
 * CPU protocol for a frozen A/B look image pair.
 * No GPU, no store mutation, no scene schema, no HQ capture API.
 */

import { VOLUME_QUALITY_VALUES, type VolumeCollisionStatus, type VolumeQuality } from '../types.ts';
import {
  LOOK_FINGERPRINT_KEYS,
  LOOK_SNAPSHOT_METHOD,
  type LookFingerprint,
  type LookFingerprintKey,
  type LookSnapshot,
} from './lookSnapshot.ts';
import {
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../volume/renderQualityLimits.ts';

export const FROZEN_LOOK_IMAGE_PAIR_METHOD = 'frozen-look-image-pair-v1' as const;
export const FROZEN_LOOK_IMAGE_PAIR_SCHEMA_VERSION = 1 as const;

export const LOOK_IMAGE_COMPARISON_REFUSAL = {
  backend: 'backend',
  notReady: 'not-ready',
  debugView: 'debug-view',
  pointer: 'pointer',
  collision: 'collision',
  snapshot: 'snapshot-invalid',
  temporal: 'temporal-enabled',
  pointLight: 'point-light-mismatch',
  qualityPolicy: 'quality-policy',
  seed: 'seed',
  canvas: 'canvas',
  camera: 'camera',
  revision: 'revision',
  hash: 'png-hash',
  sidecar: 'sidecar-invalid',
} as const;

export type LookImageComparisonRefusalCode =
  (typeof LOOK_IMAGE_COMPARISON_REFUSAL)[keyof typeof LOOK_IMAGE_COMPARISON_REFUSAL];

export type LookImageComparisonRefusal = {
  ok: false;
  code: LookImageComparisonRefusalCode;
  message: string;
  path?: string;
};

export type UnavailableDatum = {
  available: false;
  reason: string;
};

export type AvailableDatum<T> = {
  available: true;
  value: T;
};

export type OptionalDatum<T> = AvailableDatum<T> | UnavailableDatum;

export type LookImageCameraState = {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  projection: 'perspective' | 'orthographic';
  fovOrSize: number;
  near: number;
  far: number;
};

export type LookImageCanvasState = {
  width: number;
  height: number;
  devicePixelRatio: number;
};

export type LookImageBuildIdentity = {
  method: 'flame-lab-build-identity-v1';
  sourceSha256: string;
  recipeSha256: string;
  buildId: string;
  buildNonce: string;
};

export type CommonLookCaptureQuality = {
  policyRequested: 'auto' | 'fixed';
  policyEffective: 'fixed';
  profileRequested: VolumeQuality;
  profileEffective: VolumeQuality;
  seed: number;
  rayStepsRequested: number;
  rayStepsEffective: number;
  renderScaleRequested: number;
  renderScaleEffective: number;
  denoiseRequested: boolean;
  denoiseEffective: boolean;
  denoiseStrengthRequested: number;
  denoiseStrengthEffective: number;
  denoiseModeRequested: 'gaussian' | 'bilateral';
  denoiseModeEffective: 'gaussian' | 'bilateral';
};

export type FrozenLookImagePairSidecar = {
  method: typeof FROZEN_LOOK_IMAGE_PAIR_METHOD;
  schemaVersion: typeof FROZEN_LOOK_IMAGE_PAIR_SCHEMA_VERSION;
  pairId: string;
  generatedAt: string;
  simulationTimeSeconds: number;
  stateRevisions: {
    engineGeneration: number;
    sceneRevision: number;
    collisionRevision: OptionalDatum<number>;
  };
  camera: LookImageCameraState;
  canvas: LookImageCanvasState;
  seed: number;
  quality: CommonLookCaptureQuality;
  look: {
    a: { requested: LookFingerprint; effective: LookFingerprint };
    b: { requested: LookFingerprint; effective: LookFingerprint };
  };
  neutralized: {
    temporalDenoise: false;
    simulationStepped: false;
    exportResize: false;
    alpha: false;
    vdb: false;
    flipbook: false;
    extraWorker: false;
  };
  png: {
    a: { sha256: string; byteLength: number };
    b: { sha256: string; byteLength: number };
  };
  build: OptionalDatum<LookImageBuildIdentity>;
  environment: {
    os: OptionalDatum<string>;
    gpu: OptionalDatum<string>;
    driver: OptionalDatum<string>;
    browser: OptionalDatum<string>;
  };
};

export type LookImageComparisonRequest = {
  backend: 'volume-3d' | 'planar-2d';
  runtimeReady: boolean;
  debugView: string;
  pointerActive: boolean;
  collisionStatus: VolumeCollisionStatus;
  live: unknown;
  slotA: unknown;
  slotB: unknown;
  qualityProfileRequested: unknown;
  qualityProfileEffective: unknown;
  seed: unknown;
  canvas: unknown;
  camera: unknown;
};

export type LookImageComparisonAdmission = {
  ok: true;
  live: LookFingerprint;
  a: LookFingerprint;
  b: LookFingerprint;
  aEffective: LookFingerprint;
  bEffective: LookFingerprint;
  quality: CommonLookCaptureQuality;
  canvas: LookImageCanvasState;
  camera: LookImageCameraState;
};

export type AssembleFrozenLookImagePairInput = {
  admission: LookImageComparisonAdmission;
  pairId: string;
  generatedAt?: string;
  simulationTimeSeconds: unknown;
  engineGeneration: unknown;
  sceneRevision: unknown;
  collisionRevision: unknown;
  pngA: { sha256: unknown; byteLength: unknown };
  pngB: { sha256: unknown; byteLength: unknown };
  build: unknown;
  environment: {
    os: unknown;
    gpu: unknown;
    driver: unknown;
    browser: unknown;
  };
};

const QUALITY_PROFILES = new Set<VolumeQuality>(VOLUME_QUALITY_VALUES);
const SHA256_HEX = /^[a-f0-9]{64}$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const BOOLEAN_KEYS = [
  'emissionReconstruction',
  'isolateVolumeBackground',
  'denoise',
  'temporalDenoise',
  'sharpen',
  'bloom',
] as const satisfies readonly LookFingerprintKey[];

const INTEGER_BOUNDS: { [Key in LookFingerprintKey]?: readonly [number, number] } = {
  raySteps: [MIN_VOLUME_RAY_STEPS, MAX_VOLUME_RAY_STEPS],
};

const NUMBER_BOUNDS: { [Key in LookFingerprintKey]?: readonly [number, number] } = {
  renderScale: [0.1, 1],
  denoiseStrength: [0, 1],
  temporalDenoiseDamp: [0.5, 0.95],
  sharpenAmount: [0, 1],
  toneLut: [0, 1],
  bloomStrength: [0, 8],
  bloomRadius: [0, 1],
  bloomThreshold: [0, 2],
  fireIntensity: [0, 200],
  volumeEmissionGain: [1, 64],
  studioAmbient: [0, 2],
  embers: [0, 1],
  studioScale: [1, 4],
  flameDetail: [0, 1],
  emissionGamma: [1, 4],
  flameBlueStrength: [0, 1],
  sootStrength: [0, 1],
  glowSpread: [1, 5],
  shadowAbsorption: [0, 20],
  shadowAmbient: [0, 1],
  asymmetry: [-0.99, 0.99],
  powderStrength: [0, 1],
  multiScattering: [0, 1],
  saturation: [0, 4],
  fireHue: [-360, 360],
  blackbodyTemperatureK: [1_200, 4_500],
  exposure: [0.05, 8],
  pointLightIntensity: [0, 100],
  flickerAmount: [0, 1],
  keyLightIntensity: [0, 10_000],
};

const ENUM_VALUES: { [Key in LookFingerprintKey]?: readonly string[] } = {
  qualityPolicy: ['auto', 'fixed'],
  toneMapper: ['aces', 'agx'],
  denoiseMode: ['gaussian', 'bilateral'],
  fireColorMode: ['ramp', 'blackbody'],
  compositeMode: ['legacy', 'transmittance'],
};

const COLOR_KEYS = [
  'fireStartColor',
  'fireMidColor',
  'fireEndColor',
] as const satisfies readonly LookFingerprintKey[];

function refuse(
  code: LookImageComparisonRefusalCode,
  message: string,
  path?: string,
): LookImageComparisonRefusal {
  return path ? { ok: false, code, message, path } : { ok: false, code, message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneFingerprint(values: LookFingerprint['values']): LookFingerprint {
  return {
    method: LOOK_SNAPSHOT_METHOD,
    values: { ...values },
  };
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

function isQualityProfile(value: unknown): value is VolumeQuality {
  return typeof value === 'string' && QUALITY_PROFILES.has(value as VolumeQuality);
}

function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX.test(value);
}

export function validateLookFingerprint(
  raw: unknown,
  path = 'fingerprint',
): LookImageComparisonRefusal | LookFingerprint {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'empreinte absente ou non objet', path);
  }
  if (raw.method !== LOOK_SNAPSHOT_METHOD) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'méthode d’empreinte inconnue', `${path}.method`);
  }
  if (!isRecord(raw.values)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'valeurs d’empreinte absentes', `${path}.values`);
  }
  const values = {} as LookFingerprint['values'];
  for (const key of LOOK_FINGERPRINT_KEYS) {
    if ((key === 'volumeEmissionGain' || key === 'studioAmbient') && !Object.prototype.hasOwnProperty.call(raw.values, key)) {
      values[key] = 1;
      continue;
    }
    if (key === 'toneMapper' && !Object.prototype.hasOwnProperty.call(raw.values, key)) {
      values[key] = 'aces';
      continue;
    }
    if ((key === 'studioScale' || key === 'embers' || key === 'flameDetail' || key === 'emissionGamma' || key === 'flameBlueStrength' || key === 'sootStrength' || key === 'flickerAmount')
      && !Object.prototype.hasOwnProperty.call(raw.values, key)) {
      values[key] = key === 'emissionGamma' || key === 'studioScale' ? 1 : 0;
      continue;
    }
    if ((key === 'emissionReconstruction' || key === 'isolateVolumeBackground') && !Object.prototype.hasOwnProperty.call(raw.values, key)) {
      values[key] = false;
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(raw.values, key)) {
      return refuse(
        LOOK_IMAGE_COMPARISON_REFUSAL.snapshot,
        `clé look requise manquante : ${key}`,
        `${path}.values.${key}`,
      );
    }
    const value = raw.values[key];
    const keyPath = `${path}.values.${key}`;
    if ((BOOLEAN_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== 'boolean') {
        return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, `${key} doit être un booléen`, keyPath);
      }
      values[key] = value as never;
      continue;
    }
    const enums = ENUM_VALUES[key];
    if (enums) {
      if (typeof value !== 'string' || !enums.includes(value)) {
        return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, `${key} n’est pas une enum active`, keyPath);
      }
      values[key] = value as never;
      continue;
    }
    if ((COLOR_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
        return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, `${key} n’est pas une couleur #rrggbb`, keyPath);
      }
      values[key] = value.toLowerCase() as never;
      continue;
    }
    const integerBounds = INTEGER_BOUNDS[key];
    if (integerBounds) {
      if (!finiteNumber(value) || !Number.isInteger(value) || !inRange(value, integerBounds[0], integerBounds[1])) {
        return refuse(
          LOOK_IMAGE_COMPARISON_REFUSAL.snapshot,
          `${key} hors bornes entières du code actif`,
          keyPath,
        );
      }
      values[key] = value as never;
      continue;
    }
    const bounds = NUMBER_BOUNDS[key];
    if (bounds) {
      if (!finiteNumber(value) || !inRange(value, bounds[0], bounds[1])) {
        return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, `${key} n’est pas une valeur finie bornée`, keyPath);
      }
      values[key] = value as never;
      continue;
    }
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, `clé look non validée : ${key}`, keyPath);
  }
  return cloneFingerprint(values);
}

export function validateLookSnapshot(
  raw: unknown,
  path = 'snapshot',
): LookImageComparisonRefusal | LookSnapshot {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'snapshot absent ou non objet', path);
  }
  if (raw.method !== LOOK_SNAPSHOT_METHOD) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'méthode de snapshot inconnue', `${path}.method`);
  }
  if (raw.schemaVersion !== 1) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'schemaVersion de snapshot invalide', `${path}.schemaVersion`);
  }
  if (typeof raw.label !== 'string' || raw.label.length === 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'label de snapshot manquant', `${path}.label`);
  }
  if (typeof raw.capturedAt !== 'string' || raw.capturedAt.length === 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.snapshot, 'capturedAt manquant', `${path}.capturedAt`);
  }
  const fingerprint = validateLookFingerprint(raw.fingerprint, `${path}.fingerprint`);
  if ('ok' in fingerprint && fingerprint.ok === false) return fingerprint;
  return {
    method: LOOK_SNAPSHOT_METHOD,
    schemaVersion: 1,
    label: raw.label.slice(0, 80),
    capturedAt: raw.capturedAt,
    fingerprint: fingerprint as LookFingerprint,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 400) : undefined,
    captureFileName: typeof raw.captureFileName === 'string' ? raw.captureFileName : null,
  };
}

function validateCanvas(raw: unknown): LookImageComparisonRefusal | LookImageCanvasState {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.canvas, 'canvas absent', 'canvas');
  }
  const width = raw.width;
  const height = raw.height;
  const devicePixelRatio = raw.devicePixelRatio;
  if (!finiteNumber(width) || !Number.isInteger(width) || width <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.canvas, 'largeur canvas invalide', 'canvas.width');
  }
  if (!finiteNumber(height) || !Number.isInteger(height) || height <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.canvas, 'hauteur canvas invalide', 'canvas.height');
  }
  if (!finiteNumber(devicePixelRatio) || devicePixelRatio <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.canvas, 'DPR canvas invalide', 'canvas.devicePixelRatio');
  }
  return { width, height, devicePixelRatio };
}

function validateVec3(raw: unknown, path: string): LookImageComparisonRefusal | readonly [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every((item) => finiteNumber(item))) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'vecteur caméra non fini', path);
  }
  return [raw[0], raw[1], raw[2]];
}

function validateCamera(raw: unknown): LookImageComparisonRefusal | LookImageCameraState {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'caméra absente', 'camera');
  }
  if (raw.projection !== 'perspective' && raw.projection !== 'orthographic') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'projection caméra inconnue', 'camera.projection');
  }
  const position = validateVec3(raw.position, 'camera.position');
  if ('ok' in position && position.ok === false) return position;
  const target = validateVec3(raw.target, 'camera.target');
  if ('ok' in target && target.ok === false) return target;
  if (!finiteNumber(raw.fovOrSize) || raw.fovOrSize <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'fov/size caméra invalide', 'camera.fovOrSize');
  }
  if (!finiteNumber(raw.near) || raw.near <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'near caméra invalide', 'camera.near');
  }
  if (!finiteNumber(raw.far) || raw.far <= raw.near) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.camera, 'far caméra invalide', 'camera.far');
  }
  return {
    position: position as readonly [number, number, number],
    target: target as readonly [number, number, number],
    projection: raw.projection,
    fovOrSize: raw.fovOrSize,
    near: raw.near,
    far: raw.far,
  };
}

function effectiveFingerprint(
  requested: LookFingerprint,
  quality: CommonLookCaptureQuality,
): LookFingerprint {
  return cloneFingerprint({
    ...requested.values,
    qualityPolicy: 'fixed',
    temporalDenoise: false,
    raySteps: quality.rayStepsEffective,
    renderScale: quality.renderScaleEffective,
    denoise: quality.denoiseEffective,
    denoiseStrength: quality.denoiseStrengthEffective,
    denoiseMode: quality.denoiseModeEffective,
  });
}

export function admitLookImageComparison(
  input: LookImageComparisonRequest,
): LookImageComparisonAdmission | LookImageComparisonRefusal {
  if (input.backend !== 'volume-3d') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.backend, 'la comparaison d’images V1 exige Volume3D');
  }
  if (!input.runtimeReady) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.notReady, 'Volume3D n’est pas prêt');
  }
  if (input.debugView !== 'beauty') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.debugView, 'la vue Beauty est exigée');
  }
  if (input.pointerActive) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.pointer, 'un drag ou pointeur actif bloque l’admission');
  }
  if (
    input.collisionStatus === 'building'
    || input.collisionStatus === 'dirty'
    || input.collisionStatus === 'error'
  ) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.collision, 'la collision n’est pas stable (construction/dirty/erreur)');
  }

  const live = validateLookFingerprint(input.live, 'live');
  if ('ok' in live && live.ok === false) return live;
  const slotA = validateLookSnapshot(input.slotA, 'slotA');
  if ('ok' in slotA && slotA.ok === false) return slotA;
  const slotB = validateLookSnapshot(input.slotB, 'slotB');
  if ('ok' in slotB && slotB.ok === false) return slotB;

  const liveFp = live as LookFingerprint;
  const aFp = (slotA as LookSnapshot).fingerprint;
  const bFp = (slotB as LookSnapshot).fingerprint;

  if (liveFp.values.temporalDenoise || aFp.values.temporalDenoise || bFp.values.temporalDenoise) {
    return refuse(
      LOOK_IMAGE_COMPARISON_REFUSAL.temporal,
      'le débruitage temporel doit être coupé sur le live et les deux slots',
    );
  }
  if (liveFp.values.qualityPolicy !== 'fixed') {
    return refuse(
      LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy,
      'la politique de qualité commune V1 est fixed',
    );
  }
  const pointLight = liveFp.values.pointLightIntensity;
  if (
    aFp.values.pointLightIntensity !== pointLight
    || bFp.values.pointLightIntensity !== pointLight
  ) {
    return refuse(
      LOOK_IMAGE_COMPARISON_REFUSAL.pointLight,
      'pointLightIntensity doit être identique live/A/B',
    );
  }
  if (!isQualityProfile(input.qualityProfileRequested) || !isQualityProfile(input.qualityProfileEffective)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy, 'profil de qualité demandé/effectif inconnu');
  }
  if (!finiteNumber(input.seed) || !Number.isInteger(input.seed) || input.seed < 0 || input.seed > 65_535) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.seed, 'seed hors [0, 65535]', 'seed');
  }
  const canvas = validateCanvas(input.canvas);
  if ('ok' in canvas && canvas.ok === false) return canvas;
  const camera = validateCamera(input.camera);
  if ('ok' in camera && camera.ok === false) return camera;

  const quality: CommonLookCaptureQuality = {
    policyRequested: liveFp.values.qualityPolicy,
    policyEffective: 'fixed',
    profileRequested: input.qualityProfileRequested,
    profileEffective: input.qualityProfileEffective,
    seed: input.seed,
    rayStepsRequested: liveFp.values.raySteps,
    rayStepsEffective: liveFp.values.raySteps,
    renderScaleRequested: liveFp.values.renderScale,
    renderScaleEffective: liveFp.values.renderScale,
    denoiseRequested: liveFp.values.denoise,
    denoiseEffective: liveFp.values.denoise,
    denoiseStrengthRequested: liveFp.values.denoiseStrength,
    denoiseStrengthEffective: liveFp.values.denoiseStrength,
    denoiseModeRequested: liveFp.values.denoiseMode,
    denoiseModeEffective: liveFp.values.denoiseMode,
  };

  return {
    ok: true,
    live: cloneFingerprint(liveFp.values),
    a: cloneFingerprint(aFp.values),
    b: cloneFingerprint(bFp.values),
    aEffective: effectiveFingerprint(aFp, quality),
    bEffective: effectiveFingerprint(bFp, quality),
    quality,
    canvas: canvas as LookImageCanvasState,
    camera: camera as LookImageCameraState,
  };
}

function validateRevision(value: unknown, path: string): LookImageComparisonRefusal | number {
  if (!finiteNumber(value) || !Number.isInteger(value) || value < 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.revision, 'révision d’état invalide (pas un hash de champs)', path);
  }
  return value;
}

function optionalString(value: unknown, missingReason: string): OptionalDatum<string> {
  if (typeof value === 'string' && value.trim().length > 0) {
    return { available: true, value: value.trim() };
  }
  if (isRecord(value) && value.available === false && typeof value.reason === 'string') {
    return { available: false, reason: value.reason };
  }
  return { available: false, reason: missingReason };
}

function optionalBuild(value: unknown): LookImageComparisonRefusal | OptionalDatum<LookImageBuildIdentity> {
  if (value == null) {
    return { available: false, reason: 'build-identity-unloaded' };
  }
  if (isRecord(value) && value.available === false && typeof value.reason === 'string') {
    return { available: false, reason: value.reason };
  }
  const record = isRecord(value) && value.available === true && isRecord(value.value)
    ? value.value
    : isRecord(value) ? value : null;
  if (!record) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'identité de build mal formée', 'build');
  }
  if (record.method !== 'flame-lab-build-identity-v1') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'méthode d’identité de build inconnue', 'build.method');
  }
  for (const key of ['sourceSha256', 'recipeSha256'] as const) {
    if (!isSha256Hex(record[key])) {
      return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.hash, `${key} n’est pas un SHA-256`, `build.${key}`);
    }
  }
  if (typeof record.buildId !== 'string' || record.buildId.length === 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'buildId manquant', 'build.buildId');
  }
  if (typeof record.buildNonce !== 'string' || record.buildNonce.length === 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'buildNonce manquant', 'build.buildNonce');
  }
  return {
    available: true,
    value: {
      method: 'flame-lab-build-identity-v1',
      sourceSha256: record.sourceSha256 as string,
      recipeSha256: record.recipeSha256 as string,
      buildId: record.buildId,
      buildNonce: record.buildNonce,
    },
  };
}

function validatePngSide(
  raw: { sha256: unknown; byteLength: unknown },
  path: string,
): LookImageComparisonRefusal | { sha256: string; byteLength: number } {
  if (!isSha256Hex(raw.sha256)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.hash, 'hash PNG SHA-256 invalide', `${path}.sha256`);
  }
  if (!finiteNumber(raw.byteLength) || !Number.isInteger(raw.byteLength) || raw.byteLength <= 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.hash, 'taille PNG invalide', `${path}.byteLength`);
  }
  return { sha256: raw.sha256, byteLength: raw.byteLength };
}

export function assembleFrozenLookImagePair(
  input: AssembleFrozenLookImagePairInput,
): FrozenLookImagePairSidecar | LookImageComparisonRefusal {
  if (!input.admission?.ok) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'admission absente');
  }
  if (typeof input.pairId !== 'string' || input.pairId.length === 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'pairId manquant', 'pairId');
  }
  if (!finiteNumber(input.simulationTimeSeconds) || input.simulationTimeSeconds < 0) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'temps simulé invalide', 'simulationTimeSeconds');
  }
  const engineGeneration = validateRevision(input.engineGeneration, 'stateRevisions.engineGeneration');
  if (typeof engineGeneration !== 'number') return engineGeneration;
  const sceneRevision = validateRevision(input.sceneRevision, 'stateRevisions.sceneRevision');
  if (typeof sceneRevision !== 'number') return sceneRevision;
  let collisionRevision: OptionalDatum<number>;
  if (input.collisionRevision == null) {
    collisionRevision = { available: false, reason: 'collision-disabled' };
  } else if (isRecord(input.collisionRevision) && input.collisionRevision.available === false) {
    collisionRevision = {
      available: false,
      reason: typeof input.collisionRevision.reason === 'string'
        ? input.collisionRevision.reason
        : 'collision-revision-unavailable',
    };
  } else if (isRecord(input.collisionRevision) && input.collisionRevision.available === true) {
    const revision = validateRevision(input.collisionRevision.value, 'stateRevisions.collisionRevision');
    if (typeof revision !== 'number') return revision;
    collisionRevision = { available: true, value: revision };
  } else {
    const revision = validateRevision(input.collisionRevision, 'stateRevisions.collisionRevision');
    if (typeof revision !== 'number') return revision;
    collisionRevision = { available: true, value: revision };
  }
  const pngA = validatePngSide(input.pngA, 'png.a');
  if ('ok' in pngA && pngA.ok === false) return pngA;
  const pngB = validatePngSide(input.pngB, 'png.b');
  if ('ok' in pngB && pngB.ok === false) return pngB;
  const build = optionalBuild(input.build);
  if ('ok' in build && build.ok === false) return build;

  return {
    method: FROZEN_LOOK_IMAGE_PAIR_METHOD,
    schemaVersion: FROZEN_LOOK_IMAGE_PAIR_SCHEMA_VERSION,
    pairId: input.pairId,
    generatedAt: typeof input.generatedAt === 'string' && input.generatedAt.length > 0
      ? input.generatedAt
      : new Date().toISOString(),
    simulationTimeSeconds: input.simulationTimeSeconds,
    stateRevisions: {
      engineGeneration,
      sceneRevision,
      collisionRevision,
    },
    camera: input.admission.camera,
    canvas: input.admission.canvas,
    seed: input.admission.quality.seed,
    quality: input.admission.quality,
    look: {
      a: {
        requested: cloneFingerprint(input.admission.a.values),
        effective: cloneFingerprint(input.admission.aEffective.values),
      },
      b: {
        requested: cloneFingerprint(input.admission.b.values),
        effective: cloneFingerprint(input.admission.bEffective.values),
      },
    },
    neutralized: {
      temporalDenoise: false,
      simulationStepped: false,
      exportResize: false,
      alpha: false,
      vdb: false,
      flipbook: false,
      extraWorker: false,
    },
    png: {
      a: pngA as { sha256: string; byteLength: number },
      b: pngB as { sha256: string; byteLength: number },
    },
    build: build as OptionalDatum<LookImageBuildIdentity>,
    environment: {
      os: optionalString(input.environment.os, 'os-unavailable'),
      gpu: optionalString(input.environment.gpu, 'gpu-unavailable'),
      driver: optionalString(input.environment.driver, 'driver-unavailable'),
      browser: optionalString(input.environment.browser, 'browser-unavailable'),
    },
  };
}

function validateStoredQuality(raw: unknown): LookImageComparisonRefusal | CommonLookCaptureQuality {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'qualité sidecar absente', 'quality');
  }
  if (raw.policyEffective !== 'fixed') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy, 'policyEffective doit être fixed', 'quality.policyEffective');
  }
  if (raw.policyRequested !== 'auto' && raw.policyRequested !== 'fixed') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy, 'policyRequested inconnue', 'quality.policyRequested');
  }
  if (!isQualityProfile(raw.profileRequested) || !isQualityProfile(raw.profileEffective)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy, 'profil sidecar inconnu', 'quality.profileEffective');
  }
  if (!finiteNumber(raw.seed) || !Number.isInteger(raw.seed) || raw.seed < 0 || raw.seed > 65_535) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.seed, 'seed sidecar invalide', 'quality.seed');
  }
  if (!finiteNumber(raw.rayStepsEffective) || !Number.isInteger(raw.rayStepsEffective)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'rayStepsEffective invalide', 'quality.rayStepsEffective');
  }
  if (!finiteNumber(raw.renderScaleEffective)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'renderScaleEffective invalide', 'quality.renderScaleEffective');
  }
  if (typeof raw.denoiseEffective !== 'boolean' || typeof raw.denoiseRequested !== 'boolean') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'débruitage spatial sidecar invalide', 'quality.denoise');
  }
  if (!finiteNumber(raw.denoiseStrengthEffective) || !finiteNumber(raw.denoiseStrengthRequested)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'denoiseStrength sidecar invalide', 'quality.denoiseStrength');
  }
  if (raw.denoiseModeEffective !== 'gaussian' && raw.denoiseModeEffective !== 'bilateral') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'denoiseModeEffective invalide', 'quality.denoiseModeEffective');
  }
  if (raw.denoiseModeRequested !== 'gaussian' && raw.denoiseModeRequested !== 'bilateral') {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'denoiseModeRequested invalide', 'quality.denoiseModeRequested');
  }
  if (!finiteNumber(raw.rayStepsRequested) || !finiteNumber(raw.renderScaleRequested)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'qualité demandée incomplète', 'quality');
  }
  return {
    policyRequested: raw.policyRequested,
    policyEffective: 'fixed',
    profileRequested: raw.profileRequested,
    profileEffective: raw.profileEffective,
    seed: raw.seed,
    rayStepsRequested: raw.rayStepsRequested,
    rayStepsEffective: raw.rayStepsEffective,
    renderScaleRequested: raw.renderScaleRequested,
    renderScaleEffective: raw.renderScaleEffective,
    denoiseRequested: raw.denoiseRequested,
    denoiseEffective: raw.denoiseEffective,
    denoiseStrengthRequested: raw.denoiseStrengthRequested,
    denoiseStrengthEffective: raw.denoiseStrengthEffective,
    denoiseModeRequested: raw.denoiseModeRequested,
    denoiseModeEffective: raw.denoiseModeEffective,
  };
}

export function parseFrozenLookImagePair(
  raw: unknown,
): FrozenLookImagePairSidecar | LookImageComparisonRefusal {
  if (!isRecord(raw)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'sidecar absent');
  }
  if (raw.method !== FROZEN_LOOK_IMAGE_PAIR_METHOD) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'méthode sidecar inconnue', 'method');
  }
  if (raw.schemaVersion !== FROZEN_LOOK_IMAGE_PAIR_SCHEMA_VERSION) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'schemaVersion sidecar inconnue', 'schemaVersion');
  }
  if (!isRecord(raw.look) || !isRecord(raw.look.a) || !isRecord(raw.look.b)
    || !isRecord(raw.png) || !isRecord(raw.png.a) || !isRecord(raw.png.b)
    || !isRecord(raw.stateRevisions) || !isRecord(raw.environment) || !isRecord(raw.neutralized)) {
    return refuse(LOOK_IMAGE_COMPARISON_REFUSAL.sidecar, 'structure sidecar incomplète');
  }
  const aRequested = validateLookFingerprint(raw.look.a.requested, 'look.a.requested');
  if ('ok' in aRequested && aRequested.ok === false) return aRequested;
  const aEffective = validateLookFingerprint(raw.look.a.effective, 'look.a.effective');
  if ('ok' in aEffective && aEffective.ok === false) return aEffective;
  const bRequested = validateLookFingerprint(raw.look.b.requested, 'look.b.requested');
  if ('ok' in bRequested && bRequested.ok === false) return bRequested;
  const bEffective = validateLookFingerprint(raw.look.b.effective, 'look.b.effective');
  if ('ok' in bEffective && bEffective.ok === false) return bEffective;
  const quality = validateStoredQuality(raw.quality);
  if ('ok' in quality && quality.ok === false) return quality;
  const canvas = validateCanvas(raw.canvas);
  if ('ok' in canvas && canvas.ok === false) return canvas;
  const camera = validateCamera(raw.camera);
  if ('ok' in camera && camera.ok === false) return camera;
  const admission: LookImageComparisonAdmission = {
    ok: true,
    live: cloneFingerprint((aRequested as LookFingerprint).values),
    a: aRequested as LookFingerprint,
    b: bRequested as LookFingerprint,
    aEffective: aEffective as LookFingerprint,
    bEffective: bEffective as LookFingerprint,
    quality: quality as CommonLookCaptureQuality,
    canvas: canvas as LookImageCanvasState,
    camera: camera as LookImageCameraState,
  };
  return assembleFrozenLookImagePair({
    admission,
    pairId: typeof raw.pairId === 'string' ? raw.pairId : '',
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : undefined,
    simulationTimeSeconds: raw.simulationTimeSeconds,
    engineGeneration: raw.stateRevisions.engineGeneration,
    sceneRevision: raw.stateRevisions.sceneRevision,
    collisionRevision: raw.stateRevisions.collisionRevision,
    pngA: {
      sha256: raw.png.a.sha256,
      byteLength: raw.png.a.byteLength,
    },
    pngB: {
      sha256: raw.png.b.sha256,
      byteLength: raw.png.b.byteLength,
    },
    build: raw.build,
    environment: {
      os: raw.environment.os,
      gpu: raw.environment.gpu,
      driver: raw.environment.driver,
      browser: raw.environment.browser,
    },
  });
}

export function isLookImageComparisonRefusal(
  value: LookImageComparisonAdmission | FrozenLookImagePairSidecar | LookImageComparisonRefusal,
): value is LookImageComparisonRefusal {
  return 'ok' in value && value.ok === false;
}

export function describeLookImageComparisonGate(input: {
  slotA: unknown;
  slotB: unknown;
  admitted?: LookImageComparisonAdmission | LookImageComparisonRefusal | null;
}): string | null {
  if (!input.slotA || !input.slotB) {
    return 'Mémorisez les looks A et B avant de comparer les images.';
  }
  if (input.admitted && isLookImageComparisonRefusal(input.admitted)) {
    return input.admitted.message;
  }
  return null;
}
