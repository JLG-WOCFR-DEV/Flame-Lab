/**
 * Flame Core v2 recipes as plain data: domain, combustion, flow, look,
 * brushes, obstacles and camera. Everything here is VFX tuning; none of it
 * claims a calibrated physical fire. The domain is `worldHeight` tall,
 * shaped by `aspect` (default 1 : 2 : 1) and centred on the origin at floor
 * level: keep brushes and solids inside the box.
 */
import type { CombustionParams } from './sim/combustion.ts';
import { createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import type { FlowParams } from './sim/FlameSolver.ts';
import type { BoundaryFlags } from './sim/multigrid.ts';
import type { SolidShape } from './sim/solids.ts';
import type { FlameRenderParams } from './render/flameShading.ts';

export type PresetId = 'bougie' | 'bois' | 'torche' | 'brasier' | 'lance' | 'fumee';

export interface FlamePreset {
  readonly id: PresetId;
  readonly label: string;
  readonly description: string;
  /** Domain height in metres. */
  readonly worldHeight: number;
  /** Relative box extents x : y : z (default 1 : 2 : 1). */
  readonly aspect?: readonly [number, number, number];
  readonly boundary: BoundaryFlags;
  readonly combustion: Partial<CombustionParams>;
  readonly flow: Partial<FlowParams>;
  readonly render: Partial<FlameRenderParams>;
  readonly brushes: readonly FlameBrush[];
  readonly solids: readonly SolidShape[];
  /** Visible meshes for the solids (same shapes), with a colour. */
  readonly props: readonly { solid: SolidShape; color: string; emissiveHeat?: number }[];
  readonly camera: { position: Vec3; target: Vec3; fov: number };
  /** Scene light power per unit emitted fuel (CPU estimate, no readback). */
  readonly lightGain: number;
}

const OPEN: BoundaryFlags = { topOpen: 1, sidesOpen: 1 };

function logs(): SolidShape[] {
  return [
    { shape: 'capsule', a: [-0.32, 0.07, -0.1], b: [0.3, 0.07, 0.12], radius: 0.065 },
    { shape: 'capsule', a: [-0.28, 0.07, 0.16], b: [0.32, 0.07, -0.12], radius: 0.065 },
    { shape: 'capsule', a: [-0.05, 0.18, -0.3], b: [0.04, 0.17, 0.28], radius: 0.06 },
  ];
}

export const PRESETS: readonly FlamePreset[] = [
  {
    id: 'bougie',
    label: 'Bougie',
    description: 'Flamme calme, base bleue, pointe fine.',
    worldHeight: 0.32,
    boundary: OPEN,
    combustion: { burnRate: 22, heatRelease: 2.6, sootYield: 0.35, sootOxidation: 6, linearCooling: 0.9, radiativeCooling: 0.6, expansion: 1.6 },
    flow: { buoyancy: 4.5, turbulence: 0.25, vorticity: 0.08, vorticityFlameBoost: 0.5, turbulenceScale: 30, drag: 0.4 },
    render: { exposure: 2.2, blueStrength: 0.02, sootExtinction: 60, detailAmplitude: 0.35, detailScale: 60, raySteps: 112 },
    brushes: [
      createBrush('meche', { kind: 'fuel', shape: 'capsule', a: [0, 0.05, 0], b: [0, 0.062, 0], radius: 0.0035, softness: 0.004, fuelRate: 260, heat: 1.1, speed: 0.12, velocityResponse: 6, direction: [0, 1, 0], flicker: 0.12 }),
    ],
    solids: [
      { shape: 'capsule', a: [0, 0, 0], b: [0, 0.035, 0], radius: 0.022 },
    ],
    props: [
      { solid: { shape: 'capsule', a: [0, -0.02, 0], b: [0, 0.035, 0], radius: 0.022 }, color: '#efe6d6' },
    ],
    camera: { position: [0.22, 0.11, 0.3], target: [0, 0.09, 0], fov: 35 },
    lightGain: 900,
  },
  {
    id: 'bois',
    label: 'Feu de bois',
    description: 'Trois bûches, langues de flamme et fumée.',
    worldHeight: 1.8,
    boundary: OPEN,
    combustion: { burnRate: 12, heatRelease: 2.2 },
    flow: { buoyancy: 5.5, turbulence: 6, vorticity: 0.4, turbulenceScale: 3.5 },
    render: {},
    brushes: logs().map((log, index) => createBrush(`buche-${index}`, {
      kind: 'fuel', shape: 'capsule', a: log.a, b: log.b, radius: log.radius + 0.03, softness: 0.04,
      fuelRate: 5, heat: 0.9, flicker: 0.6,
    })),
    solids: logs(),
    props: logs().map((solid) => ({ solid, color: '#3b2a1f', emissiveHeat: 0.25 })),
    camera: { position: [1.5, 0.75, 1.9], target: [0, 0.55, 0], fov: 40 },
    lightGain: 26,
  },
  {
    id: 'torche',
    label: 'Torche',
    description: 'Une source compacte et vive.',
    worldHeight: 1.2,
    boundary: OPEN,
    combustion: { burnRate: 16, heatRelease: 2.4, sootYield: 0.45 },
    flow: { buoyancy: 6, turbulence: 4, vorticity: 0.35, turbulenceScale: 5 },
    render: { exposure: 1.5 },
    brushes: [createBrush('tete', { kind: 'fuel', shape: 'sphere', a: [0, 0.16, 0], radius: 0.05, softness: 0.03, fuelRate: 18, heat: 1, flicker: 0.5 })],
    solids: [{ shape: 'capsule', a: [0, 0, 0], b: [0, 0.12, 0], radius: 0.018 }],
    props: [{ solid: { shape: 'capsule', a: [0, -0.05, 0], b: [0, 0.12, 0], radius: 0.018 }, color: '#5a3d26' }],
    camera: { position: [0.9, 0.5, 1.2], target: [0, 0.4, 0], fov: 40 },
    lightGain: 160,
  },
  {
    id: 'brasier',
    label: 'Brasier',
    description: 'Grand feu de nappe, fumée noire.',
    worldHeight: 3.2,
    boundary: OPEN,
    combustion: { burnRate: 7, heatRelease: 2.1, sootYield: 0.55, sootOxidation: 3, sootDissipation: 0.06 },
    flow: { buoyancy: 6.5, turbulence: 9, vorticity: 0.5, turbulenceScale: 2, sootWeight: 0.3 },
    render: { exposure: 1.25, sootExtinction: 14 },
    brushes: [createBrush('nappe', { kind: 'fuel', shape: 'box', a: [0, 0.02, 0], b: [0.45, 0.015, 0.45], radius: 0.02, softness: 0.06, fuelRate: 9, heat: 0.8, flicker: 0.8 })],
    solids: [],
    props: [],
    camera: { position: [3, 1.4, 3.6], target: [0, 1.1, 0], fov: 42 },
    lightGain: 8,
  },
  {
    id: 'lance',
    label: 'Lance-flammes',
    description: 'Jet horizontal qui s’embrase et monte.',
    worldHeight: 1.6,
    aspect: [2, 1.25, 1],
    boundary: OPEN,
    combustion: { burnRate: 10, heatRelease: 2.3, sootYield: 0.5, ignitionHeat: 0.25 },
    flow: { buoyancy: 5, turbulence: 7, vorticity: 0.45, turbulenceScale: 3 },
    render: { exposure: 1.3 },
    brushes: [createBrush('buse', { kind: 'fuel', shape: 'capsule', a: [-1.15, 0.3, 0], b: [-1.08, 0.3, 0], radius: 0.04, softness: 0.03, fuelRate: 45, heat: 0.9, speed: 7, velocityResponse: 40, direction: [1, 0.12, 0], flicker: 0.3 })],
    solids: [],
    props: [],
    camera: { position: [0.2, 0.9, 3.2], target: [0, 0.6, 0], fov: 45 },
    lightGain: 40,
  },
  {
    id: 'fumee',
    label: 'Fumée',
    description: 'Feu couvant, panache épais.',
    worldHeight: 2.4,
    boundary: OPEN,
    combustion: { burnRate: 4, heatRelease: 1.4, sootYield: 1.6, sootOxidation: 0.4, sootDissipation: 0.04 },
    flow: { buoyancy: 3.5, turbulence: 5, vorticity: 0.5, turbulenceScale: 2.5, sootWeight: 0.2 },
    render: { exposure: 1.2, sootExtinction: 10, smokeAlbedo: 0.75 },
    brushes: [createBrush('foyer', { kind: 'fuel', shape: 'sphere', a: [0, 0.08, 0], radius: 0.16, softness: 0.08, fuelRate: 3, heat: 0.7, flicker: 0.7 })],
    solids: [],
    props: [],
    camera: { position: [2.2, 1.1, 2.8], target: [0, 0.9, 0], fov: 42 },
    lightGain: 12,
  },
];

export function getPreset(id: PresetId): FlamePreset {
  const preset = PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new RangeError(`Recette inconnue : ${id}`);
  return preset;
}
