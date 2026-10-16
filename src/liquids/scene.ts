/** Logical initial conditions only. Loading this document resets dynamic fields. */
export const LIQUID_SCENE_KIND = 'flame-lab-2d-scene' as const;
export const LIQUID_SCENE_VERSION = 2 as const;
export const LIQUID_MODEL = 'planar-liquid-mass-energy-v1' as const;
export const LIQUID_FLOW_MODEL = 'mixture-incompressible-vof-bounded-plic-v1' as const;
export type LiquidMaterial = 'water' | 'fuel';
export type LiquidThermalMode = 'cold' | 'reactive-v1';
export interface Rect { x: number; y: number; width: number; height: number }
export interface LiquidDomain { width: number; height: number; depth: number; nx: number; ny: number }
export interface LiquidScene {
  kind: typeof LIQUID_SCENE_KIND;
  schemaVersion: typeof LIQUID_SCENE_VERSION;
  model: typeof LIQUID_MODEL;
  flowModel: typeof LIQUID_FLOW_MODEL;
  thermalMode: LiquidThermalMode;
  name: string;
  domain: LiquidDomain;
  // Metres, origin bottom left; sides and bottom closed, top open.
  solids: Rect[];
  initial: Array<Rect & { material: LiquidMaterial; temperature: number }>;
  ambientTemperature: number;
}
const object = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}: objet attendu.`);
  return value as Record<string, unknown>;
};
const exactKeys = (value: Record<string, unknown>, keys: string[], label: string): void => {
  if (Object.keys(value).some(key => !keys.includes(key)) || keys.some(key => !(key in value))) {
    throw new Error(`${label}: champs inconnus ou manquants.`);
  }
};
const number = (value: unknown, min: number, max: number, label: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label}: valeur hors limites.`);
  }
  return value;
};
const rectangle = (value: Record<string, unknown>, domain: LiquidDomain): Rect => {
  const x = number(value.x, 0, domain.width, 'x');
  const y = number(value.y, 0, domain.height, 'y');
  const width = number(value.width, 1e-6, domain.width, 'largeur');
  const height = number(value.height, 1e-6, domain.height, 'hauteur');
  if (x + width > domain.width + 1e-10 || y + height > domain.height + 1e-10) {
    throw new Error('Rectangle en dehors du domaine.');
  }
  return { x, y, width, height };
};
const overlaps = (a: Rect, b: Rect): boolean => Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + 1e-10
  && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 1e-10;

/** Bounded validation is complete before a caller may allocate or mutate a solver. */
export function parseLiquidScene(value: unknown): LiquidScene {
  const root = object(value, 'Scène');
  if (root.kind !== LIQUID_SCENE_KIND || (root.schemaVersion !== 1 && root.schemaVersion !== LIQUID_SCENE_VERSION) || root.model !== LIQUID_MODEL
    || root.flowModel !== LIQUID_FLOW_MODEL) {
    throw new Error('Format ou modèle liquide non pris en charge.');
  }
  const legacy = root.schemaVersion === 1;
  exactKeys(root, ['kind', 'schemaVersion', 'model', 'flowModel', 'name', 'domain', 'solids', 'initial', 'ambientTemperature',
    ...(legacy ? [] : ['thermalMode'])], 'Scène');
  // A v1 document always described the cold lab. Its migration must not
  // silently activate chemistry or modify any initial quantity.
  const thermalMode = legacy ? 'cold' : root.thermalMode;
  if (thermalMode !== 'cold' && thermalMode !== 'reactive-v1') throw new Error('Mode thermique liquide non pris en charge.');
  if (typeof root.name !== 'string' || !root.name.trim() || root.name.length > 120) throw new Error('Nom de scène invalide.');
  const rawDomain = object(root.domain, 'Domaine');
  exactKeys(rawDomain, ['width', 'height', 'depth', 'nx', 'ny'], 'Domaine');
  const domain: LiquidDomain = {
    width: number(rawDomain.width, 0.1, 10, 'Largeur du domaine'),
    height: number(rawDomain.height, 0.1, 10, 'Hauteur du domaine'),
    depth: number(rawDomain.depth, 0.001, 1, 'Profondeur effective'),
    nx: number(rawDomain.nx, 32, 256, 'Résolution X'),
    ny: number(rawDomain.ny, 32, 256, 'Résolution Y'),
  };
  if (![domain.nx, domain.ny].every(n => Number.isInteger(n) && n % 8 === 0)) {
    throw new Error('Résolution entière et multiple de huit requise.');
  }
  if (!Array.isArray(root.solids) || root.solids.length > 32 || !Array.isArray(root.initial) || root.initial.length > 32) {
    throw new Error('Maximum 32 obstacles et 32 volumes initiaux.');
  }
  const solids = root.solids.map(raw => {
    const r = object(raw, 'Obstacle');
    exactKeys(r, ['x', 'y', 'width', 'height'], 'Obstacle');
    const box = rectangle(r, domain);
    // Aligned walls avoid untracked partial solid cells in this first model.
    for (const [coordinate, spacing] of [[box.x, domain.width / domain.nx], [box.width, domain.width / domain.nx],
      [box.y, domain.height / domain.ny], [box.height, domain.height / domain.ny]]) {
      if (Math.abs(coordinate / spacing - Math.round(coordinate / spacing)) > 1e-8) {
        throw new Error('Les parois doivent suivre la grille de simulation.');
      }
    }
    return box;
  });
  const initial = root.initial.map(raw => {
    const r = object(raw, 'Volume initial');
    exactKeys(r, ['x', 'y', 'width', 'height', 'material', 'temperature'], 'Volume initial');
    if (r.material !== 'water' && r.material !== 'fuel') throw new Error('Matière inconnue.');
    return { ...rectangle(r, domain), material: r.material as LiquidMaterial,
      temperature: number(r.temperature, 293.15, 1200, 'Température') };
  });
  for (let i = 0; i < initial.length; i++) {
    if (solids.some(solid => overlaps(initial[i], solid)) || initial.slice(0, i).some(other => overlaps(initial[i], other))) {
      throw new Error('Un volume initial chevauche un solide ou un autre liquide.');
    }
  }
  return { kind: LIQUID_SCENE_KIND, schemaVersion: LIQUID_SCENE_VERSION, model: LIQUID_MODEL,
    flowModel: LIQUID_FLOW_MODEL, thermalMode,
    name: root.name.trim(), domain, solids, initial,
    ambientTemperature: number(root.ambientTemperature, 293.15, 373.15, 'Température ambiante') };
}

export function decodeLiquidScene(text: string): LiquidScene {
  if (text.length > 128 * 1024) throw new Error('Scène trop volumineuse.');
  return parseLiquidScene(JSON.parse(text));
}

export function createBasinScene(): LiquidScene {
  return parseLiquidScene({ kind: LIQUID_SCENE_KIND, schemaVersion: LIQUID_SCENE_VERSION, model: LIQUID_MODEL,
    flowModel: LIQUID_FLOW_MODEL, thermalMode: 'cold',
    name: 'Bac vide', domain: { width: 2, height: 1.5, depth: 0.1, nx: 128, ny: 96 },
    ambientTemperature: 293.15,
    solids: [
      { x: 0.375, y: 0.125, width: 1.25, height: 0.03125 },
      { x: 0.375, y: 0.15625, width: 0.03125, height: 0.40625 },
      { x: 1.59375, y: 0.15625, width: 0.03125, height: 0.40625 },
    ], initial: [] });
}

export const FINITE_FUEL_5ML_SCENE_NAME = 'Carburant dans un bac · 5 mL';

/** Built-in logical example matching finite-fuel-5ml.json; no dynamic fields. */
export function createFiniteFuel5mlScene(): LiquidScene {
  const basin = createBasinScene();
  return parseLiquidScene({
    ...basin,
    name: FINITE_FUEL_5ML_SCENE_NAME,
    thermalMode: 'reactive-v1',
    domain: { ...basin.domain, nx: 64, ny: 48 },
    initial: [{ x: 0.875, y: 0.15625, width: 0.25, height: 0.0002,
      material: 'fuel', temperature: 293.15 }],
  });
}

/** Protects asynchronous file reads from overwriting reset or a newer import. */
export class LiquidImportRevision {
  private revision = 0;
  begin(): number { return ++this.revision; }
  invalidate(): void { ++this.revision; }
  isCurrent(revision: number): boolean { return revision === this.revision; }
}
