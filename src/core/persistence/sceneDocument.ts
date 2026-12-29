import { TOOLS, type ToolId } from '../tools.ts';
import type { WindGust } from '../sim/windGust.ts';
import { duplicateObjectPath } from './sceneJson.ts';
/**
 * Logical scene, CPU only. Validate before any GPU allocation.
 * Bounds are the persistence contract for visual settings, not a calibration.
 */
import { carriesTool, presetSupportsPaddle, PRESETS, getPreset, type FlamePreset, type PresetId } from '../presets.ts';
import { createGridSpec, DEFAULT_DOMAIN_STEPS, type DomainSteps, validateDomainSteps, validateDomainScale, GRID_TIERS, type GridTier, type GridSpec } from '../sim/gridSpec.ts';
import { DEFAULT_COMBUSTION, TSL_ONLY_COMBUSTION_KEYS, type CombustionParams, type TslOnlyCombustionKey } from '../sim/combustion.ts';
import type { FlowParams } from '../sim/FlameSolver.ts';
import { DEFAULT_RENDER, type FlameRenderParams, type TslOnlyRenderKey } from '../render/flameShading.ts';

import { decorPositionId, positionableDecor, solidPositionId, type ScenePositions } from './scenePositions.ts';

export const SCENE_DOCUMENT_VERSION = 2 as const;
export const MAX_SCENE_JSON_LENGTH = 16_384;

/**
 * Render keys added after scene documents existed (C75, C76). A key absent from a
 * loaded document takes its neutral value (gains at 0, widths at the engine default),
 * never the recipe value: an old scene keeps its image when a recipe adopts the key.
 * A new scene carries the recipe's values explicitly (createSceneDocument), so the
 * saved document reads back the same.
 */
export const SCENE_RENDER_NEUTRAL: Readonly<Pick<FlameRenderParams, Exclude<TslOnlyRenderKey, 'pyroGlow'>>> = Object.freeze({
  fireGlow: 0, fireGlowRadius: DEFAULT_RENDER.fireGlowRadius, edgeFade: 0, edgeFadeCells: DEFAULT_RENDER.edgeFadeCells, sharpen: 0,
  multiScatter: 0, detailOctaves: DEFAULT_RENDER.detailOctaves, lightUpdateStride: DEFAULT_RENDER.lightUpdateStride, floorShadow: 0,
});

/**
 * C81 combustion keys, same rule as SCENE_RENDER_NEUTRAL: absent from a loaded
 * document = the model off (oxygenDemand 0), never the recipe's value.
 */
export const SCENE_COMBUSTION_NEUTRAL: Readonly<Pick<CombustionParams, TslOnlyCombustionKey>> = Object.freeze({
  oxygenDemand: 0, sootFormation: DEFAULT_COMBUSTION.sootFormation, oxygenMix: 0,
});

export interface WindOrientation {
  bearing: number;
  elevation: number;
}

export interface SceneDocument {
  version: typeof SCENE_DOCUMENT_VERSION;
  preset: PresetId;
  /** Overrides of the recipe, not of the global defaults. */
  combustion: Partial<CombustionParams>;
  flow: Partial<FlowParams>;
  render: Partial<FlameRenderParams>;
  camera: FlamePreset['camera'];
  tier: GridTier;
  selectedTool?: ToolId | 'palette' | 'sorts';
  paddleEquipped?: boolean;
  toolRadii?: Partial<Record<ToolId, number>>;
  carriedPilot?: boolean;
  shortcutsEnabled?: boolean;
  paddleSettings?: { shape: 'barre' | 'palette'; target: [number, number, number]; angle: number };
  gust?: WindGust;
  /** Editor angles in degrees, used when the steady wind is zero. */
  windOrientation?: WindOrientation;
  domainScale?: number;
  domainSteps?: DomainSteps;
  /** Absolute world positions of recipe brush origins and static obstacle anchors. */
  emitters?: ScenePositions;
  obstacles?: ScenePositions;
}

interface NumberLimit { readonly kind: 'number'; readonly min: number; readonly max: number; readonly integer?: boolean }
interface VectorLimit { readonly kind: 'vec3'; readonly min: number; readonly max: number; readonly nonzero?: boolean }
type Limit = NumberLimit | VectorLimit;
type ParameterLimits<T> = { readonly [K in keyof T]-?: T[K] extends number ? NumberLimit : VectorLimit };
const n = (min: number, max: number, integer = false): NumberLimit => Object.freeze({ kind: 'number', min, max, integer });
const v = (min: number, max: number, nonzero = false): VectorLimit => Object.freeze({ kind: 'vec3', min, max, nonzero });

/** Every core key has an explicit bound; adding a typed core key fails tsc here. */
export const SCENE_PARAMETER_LIMITS = Object.freeze({
  combustion: Object.freeze({
    burnRate: n(0, 100), ignitionHeat: n(0, 4), ignitionWidth: n(0.001, 4),
    heatRelease: n(0, 10), sootYield: n(0, 4), radiativeCooling: n(0, 10),
    linearCooling: n(0, 20), sootOxidation: n(0, 100), sootOxidationHeat: n(0, 4),
    sootOxidationFuelCut: n(0.001, 4), sootDissipation: n(0, 20),
    fuelDissipation: n(0, 20), expansion: n(0, 10),
    // C81/C81b, optional v1 overrides, neutral when absent (oxygenDemand 0 = model off). TSL only.
    oxygenDemand: n(0, 8), sootFormation: n(0, 50), oxygenMix: n(0, 20),
  } satisfies ParameterLimits<CombustionParams>),
  flow: Object.freeze({
    buoyancy: n(0, 50), sootWeight: n(0, 10), vorticity: n(0, 5),
    vorticityFlameBoost: n(0, 10), turbulence: n(0, 50), turbulenceScale: n(0.01, 200),
    turbulenceRise: n(-20, 20), drag: n(0, 20), wind: v(-50, 50),
    // C48 stabilizers: optional v1 overrides, neutral when absent.
    confinementHeatMin: n(0, 4), confinementHeatMax: n(0, 4), confinementSourceCut: n(0, 1),
    confinementFloor: n(0, 5), viscosity: n(0, 0.1), viscosityHeat: n(0, 20),
    spongeSide: n(0, 50), spongeTop: n(0, 50), spongeCells: n(0, 32),
    // C221 plume freedom keys: optional overrides, neutral (0) when absent. TSL only.
    plumeEddy: n(0, 3), plumePulse: n(0, 1),
    // C243 vents of the still sources: same rule, sourceVents 0 is neutral.
    sourceVents: n(0, 1), ventScale: n(0.1, 50),
    // C248: how much a wind stokes the fire, 0 is neutral.
    windFeed: n(0, 4),
    // C249: mixing by the wind, air and fuel; 0, then 21 %, 1, 11 %, 1 and 1 are neutral.
    windMix: n(0, 10), oxygen: n(5, 100), pressure: n(0.2, 2), oxygenLimit: n(5, 21), gasFlow: n(0, 4), gasSoot: n(0, 4),
  } satisfies ParameterLimits<FlowParams>),
  render: Object.freeze({
    exposure: n(0, 20), kelvinBase: n(0, 20_000), kelvinPerHeat: n(0, 10_000),
    heatFloor: n(0, 4), emissionGamma: n(0.1, 8), gasGlow: n(0, 100),
    blueStrength: n(0, 50), blueColor: v(0, 1), blueSootCut: n(0.001, 4),
    sootExtinction: n(0, 200), smokeAlbedo: n(0, 1), anisotropy: n(-0.95, 0.95),
    raySteps: n(48, 128, true), lightSteps: n(1, 64, true), emptySpaceSkip: n(0, 1, true),
    detailAmplitude: n(0, 8), detailScale: n(0.01, 200), detailRise: n(-20, 20),
    lightDirection: v(-1, 1, true), lightColor: v(0, 10), ambientColor: v(0, 10),
    // Optional v1 override; documents predating temporal filtering remain valid.
    renderScale: n(0.5, 1), temporalBlend: n(0, 0.95), bloomStrength: n(0, 5), bloomRadius: n(0, 1), bloomThreshold: n(0, 10),
    // C75, optional v1 overrides, neutral when absent (fireGlow 0, edgeFade 0). TSL only.
    fireGlow: n(0, 4), fireGlowRadius: n(1, 24), edgeFade: n(0, 1, true), edgeFadeCells: n(1, 32),
    // C76, optional v1 override, neutral when absent (sharpen 0). TSL only.
    sharpen: n(0, 2),
    // Hardware-scaling & high-end render keys, neutral when absent. TSL only.
    multiScatter: n(0, 1), detailOctaves: n(0, 2, true), lightUpdateStride: n(1, 4, true), floorShadow: n(0, 1),
    // C221 pyroclastic smoke glow, neutral (0) when absent. TSL only.
    pyroGlow: n(0, 3),
  } satisfies ParameterLimits<FlameRenderParams>),
});

export const SCENE_CAMERA_LIMITS = Object.freeze({
  coordinate: v(-1_000, 1_000), fov: n(10, 100),
  /** Distance relative to recipe height; stays inside the core's far plane. */
  minDistanceInHeights: 0.01, maxDistanceInHeights: 50,
});

export class SceneDocumentError extends Error {
  readonly code?: 'duplicate-key';
  readonly path?: string;

  constructor(message: string, duplicatePath?: string) {
    super(message);
    this.name = 'SceneDocumentError';
    if (duplicatePath !== undefined) {
      this.code = 'duplicate-key';
      this.path = duplicatePath;
    }
  }
}

function fail(path: string, message: string): never {
  throw new SceneDocumentError(`Scène invalide — ${path} : ${message}`);
}

/** Strict own data properties: no inherited fields, accessors or symbols. */
function record(value: unknown, path: string, allowed: readonly string[], required: readonly string[] = [], maximum = Infinity): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail(path, 'objet attendu.');
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length > maximum) fail(path, 'nombre de positions hors bornes.');
  for (const key of keys) {
    if (typeof key !== 'string' || !allowed.includes(key)) fail(path, `champ inconnu « ${String(key)} ».`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (!('value' in descriptor) || !descriptor.enumerable) fail(`${path}.${key}`, 'propriété de données attendue.');
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${path}.${key}`, 'champ requis.');
  }
  return value as Record<string, unknown>;
}

function number(value: unknown, limit: NumberLimit | VectorLimit, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'nombre fini attendu.');
  if (value < limit.min || value > limit.max) fail(path, `valeur hors bornes [${limit.min}, ${limit.max}].`);
  if (limit.kind === 'number' && limit.integer && !Number.isInteger(value)) fail(path, 'entier attendu.');
  return value;
}

function vector(value: unknown, limit: VectorLimit | ((axis: number) => NumberLimit), path: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) fail(path, 'tableau de trois nombres attendu.');
  for (const key of Reflect.ownKeys(value)) {
    if (!['0', '1', '2', 'length'].includes(key as string)) fail(path, 'champ de tableau inconnu.');
    if (!('value' in Object.getOwnPropertyDescriptor(value, key)!)) fail(path, 'propriété de données attendue.');
  }
  // Explicit indexing also rejects sparse arrays (undefined is not a number).
  const component = (axis: number) => {
    const parsed = number(value[axis], typeof limit === 'function' ? limit(axis) : limit, `${path}[${axis}]`);
    return typeof limit === 'function' && parsed === 0 ? 0 : parsed;
  };
  const out: [number, number, number] = [component(0), component(1), component(2)];
  if (typeof limit !== 'function' && limit.nonzero && Math.hypot(...out) < 1e-6) fail(path, 'direction non nulle requise.');
  return out;
}

function positions(value: unknown, path: string, ids: readonly string[], maximum: number, grid: GridSpec): ScenePositions | undefined {
  const source = record(value, path, ids, [], maximum);
  const keys = Object.keys(source).sort();
  if (!keys.length) return undefined;
  return Object.fromEntries(keys.map(id => [id, vector(source[id], axis => {
    const extent = grid.worldSize[axis];
    return axis === 1 ? n(0, extent) : n(-extent / 2, extent / 2);
  }, `${path}.${id}`)]));
}

function patch<T>(value: unknown, limits: ParameterLimits<T>, path: string, absent: Readonly<Record<string, number>> = {}): Partial<T> {
  const rules = limits as Record<string, Limit>;
  const source = record(value, path, Object.keys(rules));
  const out: Record<string, number | [number, number, number]> = {};
  // Rule order is stable, regardless of the input's property order.
  for (const [key, limit] of Object.entries(rules)) {
    if (!Object.hasOwn(source, key)) {
      if (Object.hasOwn(absent, key)) out[key] = absent[key];
      continue;
    }
    out[key] = limit.kind === 'vec3' ? vector(source[key], limit, `${path}.${key}`) : number(source[key], limit, `${path}.${key}`);
  }
  return out as Partial<T>;
}

/**
 * Validate unknown input and return a detached, canonical document. Never allocates GPU resources.
 * Canonical: the render keys of SCENE_RENDER_NEUTRAL and the combustion keys of
 * SCENE_COMBUSTION_NEUTRAL are always explicit (absent = neutral).
 */
export function validateSceneDocument(value: unknown): SceneDocument {
  const keys = ['version', 'preset', 'combustion', 'flow', 'render', 'camera', 'tier'];
  const source = record(value, 'document', [...keys, 'domainScale', 'domainSteps', 'gust', 'windOrientation', 'toolRadii', 'carriedPilot', 'paddleSettings', 'shortcutsEnabled', 'selectedTool', 'paddleEquipped', 'emitters', 'obstacles'], keys);
  if (source.version !== 1 && source.version !== SCENE_DOCUMENT_VERSION) fail('version', 'version inconnue ; version 1 ou 2 attendue.');
  if (source.version === 1) {
    for (const key of ['emitters', 'obstacles']) {
      if (Object.hasOwn(source, key)) fail('document', `champ inconnu « ${key} ».`);
    }
  }
  if (typeof source.preset !== 'string' || !PRESETS.some((preset) => preset.id === source.preset)) fail('preset', 'recette inconnue.');
  if (!GRID_TIERS.includes(source.tier as GridTier)) fail('tier', 'qualité inconnue ; S, M, L ou XL attendu.');
  const tools: Pick<SceneDocument, 'toolRadii' | 'carriedPilot' | 'paddleSettings' | 'shortcutsEnabled' | 'selectedTool' | 'paddleEquipped'> = {};
  const recipe = getPreset(source.preset as PresetId);
  if ('selectedTool' in source) {
    const id = source.selectedTool;
    if (!(TOOLS.some(tool => tool.id === id) || id === 'porte' && carriesTool(recipe) ||
        id === 'sorts' && !recipe.firstPerson || id === 'palette' && presetSupportsPaddle(recipe))) {
      fail('selectedTool', 'outil indisponible pour cette recette.');
    }
    tools.selectedTool = id as SceneDocument['selectedTool'];
  }
  if ('paddleEquipped' in source) {
    if (typeof source.paddleEquipped !== 'boolean' || (source.paddleEquipped &&
        (!presetSupportsPaddle(recipe) || !['souffle', 'eau'].includes(String(source.selectedTool))))) {
      fail('paddleEquipped', 'combinaison d’outils inconnue.');
    }
    if (source.paddleEquipped) tools.paddleEquipped = true;
  }
  if ('toolRadii' in source) {
    const keys = ['lance', 'souffle', 'eau', 'etincelle', 'explosion', 'gaz'] as const;
    const radii = record(source.toolRadii, 'toolRadii', keys);
    for (const key of keys) {
      if (!(key in radii)) continue;
      const radius = number(radii[key], n(0.5, 2), 'toolRadii.' + key);
      if (![0.5, 0.75, 1, 1.5, 2].includes(radius)) fail('toolRadii', 'rayon inconnu.');
      if (radius !== 1) (tools.toolRadii ??= {})[key] = radius;
    }
  }
  if ('carriedPilot' in source) {
    if (typeof source.carriedPilot !== 'boolean') fail('carriedPilot', 'booléen attendu.');
    if (!source.carriedPilot) tools.carriedPilot = false;
  }
  if ('shortcutsEnabled' in source) {
    if (typeof source.shortcutsEnabled !== 'boolean') fail('shortcutsEnabled', 'booléen attendu.');
    if (!source.shortcutsEnabled) tools.shortcutsEnabled = false;
  }
  if ('paddleSettings' in source) {
    const keys = ['shape', 'target', 'angle'];
    const data = record(source.paddleSettings, 'paddleSettings', keys, keys);
    if (data.shape !== 'palette' && data.shape !== 'barre') fail('paddleSettings.shape', 'pièce inconnue.');
    tools.paddleSettings = { shape: data.shape as 'palette' | 'barre',
      target: vector(data.target, SCENE_CAMERA_LIMITS.coordinate, 'paddleSettings.target'),
      angle: number(data.angle, n(-Math.PI / 3, Math.PI / 3), 'paddleSettings.angle') };
  }
  let gust: WindGust | undefined;
  if ('gust' in source) {
    const data = record(source.gust, 'gust', ['frequency', 'peak', 'spread', 'variation', 'durationVariation', 'gapVariation'], ['frequency', 'peak']);
    const frequency = number(data.frequency, n(1, 120), 'gust.frequency');
    const peak = vector(data.peak, v(-50, 50), 'gust.peak');
    if (Math.hypot(...peak) > 50 + 1e-10) fail('gust.peak', 'intensité maximale de 50 m/s².');
    const spread = 'spread' in data ? number(data.spread, n(0, 180), 'gust.spread') : 0;
    const variation = 'variation' in data ? number(data.variation, n(0, 100), 'gust.variation') : 0;
    const durationVariation = 'durationVariation' in data ? number(data.durationVariation, n(0, 90), 'gust.durationVariation') : 0;
    const gapVariation = 'gapVariation' in data ? number(data.gapVariation, n(0, 90), 'gust.gapVariation') : 0;
    if (peak.some(component => component !== 0)) gust = { frequency, peak, ...(spread ? { spread } : {}), ...(variation ? { variation } : {}),
      ...(durationVariation ? { durationVariation } : {}), ...(gapVariation ? { gapVariation } : {}) };
  }
  let windOrientation: WindOrientation | undefined;
  if ('windOrientation' in source) {
    const keys = ['bearing', 'elevation'];
    const data = record(source.windOrientation, 'windOrientation', keys, keys);
    windOrientation = {
      bearing: number(data.bearing, n(0, 360), 'windOrientation.bearing'),
      elevation: number(data.elevation, n(-90, 90), 'windOrientation.elevation'),
    };
  }
  let steps = DEFAULT_DOMAIN_STEPS;
  if ('domainSteps' in source) {
    try { steps = validateDomainSteps(source.domainSteps); }
    catch { fail('domainSteps', 'dimensions du domaine inconnues.'); }
  }
  let scale = 1;
  if ('domainScale' in source) {
    try { scale = validateDomainScale(source.domainScale); }
    catch { fail('domainScale', 'taille du domaine inconnue.'); }
  }
  if (getPreset(source.preset as PresetId).show && steps.some(step => step < 0)) {
    fail('domainSteps', 'le spectacle requiert les dimensions minimales de sa recette.');
  }
  const camera = record(source.camera, 'camera', ['position', 'target', 'fov'], ['position', 'target', 'fov']);
  const position = vector(camera.position, SCENE_CAMERA_LIMITS.coordinate, 'camera.position');
  const target = vector(camera.target, SCENE_CAMERA_LIMITS.coordinate, 'camera.target');
  const fov = number(camera.fov, SCENE_CAMERA_LIMITS.fov, 'camera.fov');
  const preset = getPreset(source.preset as PresetId);
  const distance = Math.hypot(...position.map((component, index) => component - target[index])) / preset.worldHeight;
  if (distance < SCENE_CAMERA_LIMITS.minDistanceInHeights || distance > SCENE_CAMERA_LIMITS.maxDistanceInHeights) {
    fail('camera', 'distance de visée hors bornes [0.01, 50] hauteurs de recette.');
  }
  const document: SceneDocument = {
    version: SCENE_DOCUMENT_VERSION, preset: preset.id,
    combustion: patch<CombustionParams>(source.combustion, SCENE_PARAMETER_LIMITS.combustion, 'combustion', SCENE_COMBUSTION_NEUTRAL),
    flow: patch<FlowParams>(source.flow, SCENE_PARAMETER_LIMITS.flow, 'flow'),
    render: patch<FlameRenderParams>(source.render, SCENE_PARAMETER_LIMITS.render, 'render', SCENE_RENDER_NEUTRAL),
    camera: { position, target, fov }, tier: source.tier as GridTier,
    ...tools,
    ...(gust ? { gust } : {}),
    ...(windOrientation ? { windOrientation } : {}),
    ...(steps.some(step => step !== 0) ? { domainSteps: steps } : {}),
    ...(scale === 1 ? {} : { domainScale: scale }),
  };
  if ('emitters' in source || 'obstacles' in source) {
    const grid = createGridSpec(document.tier, preset.worldHeight * scale, preset.aspect, steps);
    const decor = positionableDecor(preset.id);
    const solids = preset.solids.map((_, index) => solidPositionId(index));
    if (decor) solids.push(decorPositionId(decor));
    const emitters = 'emitters' in source ? positions(source.emitters, 'emitters', preset.brushes.map(brush => brush.id), 8, grid) : undefined;
    const obstacles = 'obstacles' in source ? positions(source.obstacles, 'obstacles', solids, 64, grid) : undefined;
    if (emitters) document.emitters = emitters;
    if (obstacles) document.obstacles = obstacles;
  }
  return document;
}

/**
 * Empty overrides preserve the selected recipe. No GPU/core instance needed.
 * The keys of SCENE_RENDER_NEUTRAL and SCENE_COMBUSTION_NEUTRAL carry the
 * recipe's values: a saved new scene reads back with the look it was made with.
 */
export function createSceneDocument(preset: PresetId = 'bois', tier: GridTier = 'M'): SceneDocument {
  const recipe = getPreset(preset);
  const look = { ...DEFAULT_RENDER, ...recipe.render };
  const burn = { ...DEFAULT_COMBUSTION, ...recipe.combustion };
  return validateSceneDocument({ version: SCENE_DOCUMENT_VERSION, preset, tier,
    combustion: Object.fromEntries(TSL_ONLY_COMBUSTION_KEYS.map((key) => [key, burn[key]])), flow: {},
    render: Object.fromEntries((Object.keys(SCENE_RENDER_NEUTRAL) as (keyof typeof SCENE_RENDER_NEUTRAL)[]).map((key) => [key, look[key]])), camera: recipe.camera });
}

export function parseSceneDocument(json: string): SceneDocument {
  if (typeof json !== 'string' || json.length > MAX_SCENE_JSON_LENGTH) fail('JSON', 'texte absent ou trop volumineux (16 384 caractères maximum).');
  let value: unknown;
  let duplicate: string | undefined;
  try {
    duplicate = duplicateObjectPath(json);
    value = JSON.parse(json) as unknown;
  }
  catch { fail('JSON', 'document corrompu ou JSON mal formé.'); }
  if (duplicate !== undefined) {
    throw new SceneDocumentError('Scène invalide — ' + duplicate + ' : clé JSON dupliquée.', duplicate);
  }
  return validateSceneDocument(value);
}

export function serializeSceneDocument(value: unknown): string {
  return JSON.stringify(validateSceneDocument(value));
}
