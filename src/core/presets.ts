/**
 * Flame Core v2 recipes as plain data: domain, combustion, flow, look,
 * brushes, obstacles and camera. Everything here is VFX tuning; none of it
 * claims a calibrated physical fire. The domain is `worldHeight` tall,
 * shaped by `aspect` (default 1 : 2 : 1) and centred on the origin at floor
 * level: keep brushes and solids inside the box.
 */
import type { CandleSpec } from './candle.ts';
import type { RescueSpec } from './rescue.ts';
import type { CombustionParams } from './sim/combustion.ts';
import { createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import { WOOD_OXYGEN_LIMIT } from './sim/fireLaws.ts';
import type { FlowParams } from './sim/FlameSolver.ts';
import type { BoundaryFlags } from './sim/multigrid.ts';
import type { SolidShape } from './sim/solids.ts';
import type { FlameRenderParams } from './render/flameShading.ts';
import type { FlameSheetParams } from './render/flameSheets.ts';
import type { AmbienceId } from './render/ambience.ts';
import type { SolidFuelParams } from './sim/solidFuel.ts';
import type { CollapseGroup } from './sim/collapse.ts';
import { FESTIVAL_SCORE } from './show/festival.ts';
import type { ShowScore } from './show/score.ts';
import type { FirstPersonParams } from './tools.ts';
import type { EmberParams } from './embers/emberModel.ts';
import type { BlastSpec, SpinSpec } from './fx/stage.ts';
import type { CrateSpec } from './render/crateLook.ts';
import type { StreamSpec } from './sim/jetStream.ts';

export type PresetId = 'bougie' | 'bois' | 'torche' | 'brasier' | 'lance' | 'fumee' | 'cabane' | 'festival' | 'couloir' | 'arene' | 'tornade' | 'chalumeau' | 'explosion' | 'jet';
/** C55: authored visual meshes for capsule props (src/core/props). */
export type PropModelId = 'buche';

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
  readonly props: readonly { solid: SolidShape; color: string; emissiveHeat?: number; model?: PropModelId }[];
  readonly camera: { position: Vec3; target: Vec3; fov: number };
  /** Scene light power per unit emitted fuel (CPU estimate, no readback). */
  readonly lightGain: number;
  /**
   * C125 gain of the fire's light field on the decor (floor, props, glTF decor),
   * in the units of the raymarch emission: 1 lights a surface as the flame the
   * camera sees would. Default DEFAULT_DECOR_LIGHT; 0 keeps the CPU point light
   * above. Recipe data only: outside the scene document and wasm parity.
   */
  readonly decorLight?: number;
  /**
   * C126 gain of the heat haze: 1 bends the view rays as real air at the
   * simulated temperatures would (n − 1 = 2.9e-4 at ambient); 0 draws none.
   * Default DEFAULT_HEAT_HAZE. Multiplied by the render profile (Détaillé and
   * Ultra only). Recipe data only: outside the scene document and wasm parity.
   */
  readonly heatHaze?: number;
  /**
   * C171.1: a recipe brush that only primes the fire, at full strength for
   * `hold` simulated seconds, then fading to nothing over `fade`. Development
   * variants only (foyer.ts); TSL only, outside the scene document and wasm parity.
   */
  readonly priming?: { readonly id: string; readonly hold: number; readonly fade: number };
  /**
   * C171.4: simulated seconds run in fixed steps before the recipe is shown and
   * after each reset (foyer.ts `temoin-chaud`). Development variants only.
   */
  readonly preheat?: number;
  /** C52 wood reserve of the combustible solids; TSL only, outside wasm parity. */
  readonly solidFuel?: Partial<SolidFuelParams>;
  /** C53 groups that fall when their supports burn (tags of `solids`); needs solidFuel. */
  readonly collapse?: readonly CollapseGroup[];
  /** C62 score played on simulated steps; TSL only, outside wasm parity. */
  readonly show?: ShowScore;
  /**
   * C66 first-person view inside the domain, with the carried flamethrower
   * (tool `porte`). `camera.position` is the eye; recipes without it orbit.
   * TSL only, outside wasm parity.
   */
  readonly firstPerson?: FirstPersonParams;
  /** C77 embers; absent or rate 0 adds no pass. Recipe data only: outside the scene document and wasm parity. */
  readonly embers?: Partial<EmberParams>;
  /** C212 where embers may be born when the recipe's brushes move or come later (they still need burning gas). Default: its brushes. */
  readonly emberSource?: FlameBrush;
  /** C212 brushes that circle the axis on the simulated clock (fx/stage.ts). Recipe data only, like `embers`; TSL only. */
  readonly spin?: SpinSpec;
  /** C212 the recipe's own detonation and the fire it leaves (fx/stage.ts), and the crate it breaks. Recipe data only; TSL only. */
  readonly blast?: BlastSpec;
  readonly crate?: CrateSpec;
  /** C250 a burning stream thrown in shots on the simulated clock (sim/jetStream.ts); needs `embers`, its drops are drawn with them. Recipe data only; TSL only. */
  readonly stream?: StreamSpec;
  /**
   * C171.5: estimated strength of a fire that burns its own wood, [simulated s, 0…1] in order.
   * Measured once in the browser; it drives the sound and the gauges (no GPU readback), never the image.
   */
  readonly burnCurve?: readonly (readonly [number, number])[];
  /** C215: size (m) of the cells `solidFuel` was tuned on; finer grids are brought back to the same fire (onFinerCells). Absent: the settings are read as they are. */
  readonly woodCell?: number;
  /** C243: share of the extra gas given to finer grids (onFinerCells); 1 when absent, 0 for the logs, whose vented flames need none. */
  readonly finerGas?: number;
  /** C176.2: places where a log can be added while the fire burns (logFeed.ts); at most four, combustible capsules. */
  readonly reserveLogs?: readonly SolidShape[];
  /** C178 sculpted smoke (render/smokeLook.ts) drawn by default on this recipe. Recipe data only, like `embers`. */
  readonly smokeLook?: boolean;
  /** C188 luminous sheets (render/flameSheets.ts) drawn by default on this recipe, with its own settings if given. Recipe data only, like `embers`. */
  readonly flameSheets?: boolean | Partial<FlameSheetParams>;
  /** C201 décor (render/ambience.ts) this recipe opens on; absent: the studio. Recipe data only, like `embers`. */
  readonly ambience?: AmbienceId;
  /** C202 candle with a wick that can be blown out and lit again, C207 and wax that melts (candle.ts, candleMelt.ts, render/candleLook.ts). Recipe data only, like `embers`; TSL only. */
  readonly candle?: CandleSpec;
  /** C203 the house can be saved from its fire (rescue.ts); needs `collapse`. Recipe data only, like `embers`; TSL only. */
  readonly rescue?: RescueSpec;
  /** C66 scene light intensities; default hemisphere 0.25 and key 0.35. */
  readonly sceneLight?: { readonly hemisphere: number; readonly key: number; /** C203: colour of the key light (sRGB hex); default: warm white. */ readonly keyColor?: number };
}

/** C125: gain of the light field for a recipe that sets none. */
export const DEFAULT_DECOR_LIGHT = 1;

/** C126: gain of the heat haze for a recipe that sets none (real air). */
export const DEFAULT_HEAT_HAZE = 1;

export function presetSupportsPaddle(preset: FlamePreset): boolean {
  return !preset.firstPerson && !preset.collapse && !preset.solids.some((solid) => solid.combustible);
}

const OPEN: BoundaryFlags = { topOpen: 1, sidesOpen: 1 };

function logs(): SolidShape[] {
  return [
    { shape: 'capsule', a: [-0.32, 0.07, -0.1], b: [0.3, 0.07, 0.12], radius: 0.065 },
    { shape: 'capsule', a: [-0.28, 0.07, 0.16], b: [0.32, 0.07, -0.12], radius: 0.065 },
    { shape: 'capsule', a: [-0.05, 0.18, -0.3], b: [0.04, 0.17, 0.28], radius: 0.06 },
  ];
}


const LOG = 0.05;

/**
 * C52 log cabin, 1.0 × 0.8 m footprint, ridge at 1.0 m: interleaved wall logs
 * (Ø 10 cm, ends crossing at the corners), a door in the front wall, a side
 * window, two gables, a roof of Ø 8 cm poles and a stone base that never burns.
 * A small log pile against the front wall is the ignition source.
 * C53 tags name the logs used by the collapse groups (cabinCollapse).
 */
function cabin(): SolidShape[] {
  const wood = (a: Vec3, b: Vec3, radius = LOG, tag?: string): SolidShape => ({ shape: 'capsule', a, b, radius, combustible: true, tag });
  const shapes: SolidShape[] = [{ shape: 'box', a: [0, 0.025, 0], b: [0.55, 0.025, 0.45], radius: 0 }];
  const xEnd = 0.51, zEnd = 0.41;
  for (let i = 0; i < 6; i += 1) {
    const y = 0.1 + 0.1 * i;
    // Front wall (z = +0.4): door between x = ±0.15 up to the fourth log.
    const jamb = i >= 2 ? 'jambage' : undefined;
    if (i < 4) shapes.push(wood([-xEnd, y, 0.4], [-0.2, y, 0.4], LOG, jamb), wood([0.2, y, 0.4], [xEnd, y, 0.4], LOG, jamb));
    else shapes.push(wood([-xEnd, y, 0.4], [xEnd, y, 0.4], LOG, i === 4 ? 'linteau' : 'sabliere-avant'));
    shapes.push(wood([-xEnd, y, -0.4], [xEnd, y, -0.4], LOG, i === 5 ? 'sabliere-arriere' : undefined));
    const yz = y + 0.05;
    shapes.push(wood([-0.5, yz, -zEnd], [-0.5, yz, zEnd]));
    // Right wall (x = +0.5): window between z = ±0.12 on the third and fourth logs.
    if (i === 2 || i === 3) shapes.push(wood([0.5, yz, -zEnd], [0.5, yz, -0.17]), wood([0.5, yz, 0.17], [0.5, yz, zEnd]));
    else shapes.push(wood([0.5, yz, -zEnd], [0.5, yz, zEnd]));
  }
  // Gables under the two roof pans.
  for (const [y, half, tag] of [[0.75, 0.31, 'pignon-bas'], [0.85, 0.165, 'pignon-haut']] as const) {
    shapes.push(wood([-0.5, y, -half], [-0.5, y, half], LOG, tag), wood([0.5, y, -half], [0.5, y, half], LOG, tag));
  }
  // Roof pans: poles along x from the eaves (z = ±0.55, y = 0.6) to the ridge.
  for (const side of [1, -1]) {
    for (let k = 0; k < 9; k += 1) {
      const t = k / 9;
      const z = side * (0.55 - 0.55 * t), y = 0.6 + 0.4 * t;
      shapes.push(wood([-0.58, y, z], [0.58, y, z], 0.04, side > 0 ? 'toit-avant' : 'toit-arriere'));
    }
  }
  shapes.push(wood([-0.58, 1.0, 0], [0.58, 1.0, 0], 0.045, 'faitage'));
  // Ignition pile against the front wall, left of the door.
  shapes.push(
    wood([-0.44, 0.04, 0.52], [-0.22, 0.04, 0.52], 0.035),
    wood([-0.42, 0.04, 0.59], [-0.24, 0.04, 0.59], 0.035),
    wood([-0.3, 0.1, 0.5], [-0.35, 0.1, 0.63], 0.03),
  );
  return shapes;
}

/**
 * C53 collapse groups of the cabin. A group falls when the solid wood left in
 * its supports drops below its threshold (C209: 60 to 75 % of the initial wood, so
 * that the roof comes down while the fire is at its height); the lintel takes the front
 * top log with it, which then removes support from the front pan (cascade).
 * Debris: latent logs on the floor, solid and pre-heated once fallen.
 */
function cabinCollapse(): CollapseGroup[] {
  const debris = (a: Vec3, b: Vec3, radius = 0.04): SolidShape => ({ shape: 'capsule', a, b, radius, combustible: true });
  const pan = (side: 1 | -1) => [0.12, 0.2, 0.28].map((z) => debris([-0.4, 0.09, side * z], [0.4, 0.09, side * z]));
  return [
    { id: 'toit-avant', members: ['toit-avant'], supports: ['sabliere-avant', 'pignon-bas', 'pignon-haut'], threshold: 0.75,
      pivot: [0, 0.6, 0.55], axis: [-1, 0, 0], angle: Math.PI / 2, drop: 0.05, debris: pan(1) },
    { id: 'toit-arriere', members: ['toit-arriere'], supports: ['sabliere-arriere', 'pignon-bas', 'pignon-haut'], threshold: 0.7,
      pivot: [0, 0.6, -0.55], axis: [1, 0, 0], angle: Math.PI / 2, drop: 0.05, debris: pan(-1) },
    { id: 'faitage', members: ['faitage'], supports: ['pignon-haut'], threshold: 0.75,
      pivot: [0, 1, 0], axis: [1, 0, 0], angle: 0, drop: 0.9, debris: [debris([-0.42, 0.095, 0], [0.42, 0.095, 0], 0.045)] },
    { id: 'linteau', members: ['linteau', 'sabliere-avant'], supports: ['jambage'], threshold: 0.6,
      pivot: [0, 0.55, 0.4], axis: [0, 0, 1], angle: 0.3, drop: 0.45,
      debris: [debris([-0.1, 0.085, 0.4], [0.1, 0.085, 0.4], 0.035), debris([-0.1, 0.085, 0.52], [0.3, 0.085, 0.52], 0.04)] },
  ];
}

/**
 * C66 corridor, inner section 2.4 × 2.6 m, open at both ends (x): side walls,
 * a partition at mid-length with a 1 × 2.05 m doorway, posts along the walls,
 * two ceiling pipes, a crate and a drum. Nothing here burns. Original layout.
 * The ceiling is the closed top of the domain (its mesh sits just above).
 */
function corridor(): { solid: SolidShape; color: string }[] {
  const box = (a: Vec3, b: Vec3, color: string) => ({ solid: { shape: 'box' as const, a, b, radius: 0 }, color });
  const pipe = (y: number, z: number, radius: number) => ({
    solid: { shape: 'capsule' as const, a: [-3.2, y, z] as Vec3, b: [3.2, y, z] as Vec3, radius }, color: '#5a4636',
  });
  const wall = '#3b3d40', post = '#2c2f33';
  return [
    box([0, 1.3, 1.25], [3.2, 1.3, 0.05], wall),
    box([0, 1.3, -1.25], [3.2, 1.3, 0.05], wall),
    // Partition at x = 0.5, doorway z ∈ [−0.7, 0.3] up to 2.05 m.
    box([0.5, 1.3, -0.95], [0.06, 1.3, 0.25], '#34373b'),
    box([0.5, 1.3, 0.75], [0.06, 1.3, 0.45], '#34373b'),
    box([0.5, 2.325, -0.2], [0.06, 0.275, 0.5], '#34373b'),
    ...[-2.1, -1, 1.5, 2.5].flatMap((x) => [box([x, 1.3, 1.13], [0.07, 1.3, 0.07], post), box([x, 1.3, -1.13], [0.07, 1.3, 0.07], post)]),
    pipe(2.32, 0.95, 0.08),
    pipe(2.12, 0.72, 0.05),
    box([-1.6, 0.35, -0.8], [0.35, 0.35, 0.35], '#4a4237'),
    { solid: { shape: 'capsule', a: [1.9, 0, 0.7], b: [1.9, 0.62, 0.7], radius: 0.26 }, color: '#34433a' },
  ];
}

/**
 * C68 arena, a dark courtyard 4.2 × 4.2 m for the spells: four stone pillars
 * near the corners (2.4 m) and two stone braziers on the side axis (x = ±1.75).
 * Nothing here burns. The centre is clear: a 2.5 m wall of flames, a 0.6 m
 * ring and a whirl fit without touching a solid. The slab is a mesh just
 * under the floor of the domain, not a solid: a solid slab would lift the
 * ground of the spells. Original layout.
 */
function arena(): { solid: SolidShape; color: string; emissiveHeat?: number }[] {
  const stone = '#4a4744', bowl = '#3e3a36';
  const pillars = [[-1.45, -1.45], [1.45, -1.45], [-1.45, 1.45], [1.45, 1.45]].map(([x, z]) => ({
    solid: { shape: 'box' as const, a: [x, 1.2, z] as Vec3, b: [0.16, 1.2, 0.16] as Vec3, radius: 0 }, color: stone,
  }));
  const braziers = [-1.75, 1.75].flatMap((x) => [
    { solid: { shape: 'capsule' as const, a: [x, 0, 0] as Vec3, b: [x, 0.5, 0] as Vec3, radius: 0.07 }, color: stone },
    { solid: { shape: 'box' as const, a: [x, 0.56, 0] as Vec3, b: [0.16, 0.05, 0.16] as Vec3, radius: 0 }, color: bowl, emissiveHeat: 0.2 },
  ]);
  return [...pillars, ...braziers];
}

/** C68: the two weak brazier fires, the arena's only permanent brushes (2 of 8: 6 slots stay for spells). */
const ARENA_FIRES = [-1.75, 1.75].map((x, index) => createBrush(`brasero-${index}`, {
  kind: 'fuel', shape: 'sphere', a: [x, 0.7, 0], radius: 0.07, softness: 0.04, fuelRate: 3, heat: 0.9, flicker: 0.6,
}));

export const PRESETS: readonly FlamePreset[] = [
  {
    id: 'bougie',
    label: 'Bougie',
    description: 'Flamme calme, base bleue, pointe fine.',
    // 1.25 mm cells in M: the blue base spans several cells above the wax.
    worldHeight: 0.16,
    boundary: OPEN,
    // C202, C207: slower gas and more expansion swell the flame in its middle, a real teardrop.
    combustion: { burnRate: 28, heatRelease: 2.6, sootYield: 0.1, sootOxidation: 35, sootOxidationFuelCut: 4, sootDissipation: 2, linearCooling: 7.5, radiativeCooling: 1.6, fuelDissipation: 1, expansion: 1.6 },
    flow: { buoyancy: 0.7, turbulence: 0.025, vorticity: 0.025, vorticityFlameBoost: 0.2, turbulenceScale: 35, turbulenceRise: 0.04, drag: 2, sootWeight: 0 },
    render: { exposure: 7, gasGlow: 20, emissionGamma: 0.95, kelvinBase: 1500, kelvinPerHeat: 350, blueStrength: 40, blueSootCut: 0.01, blueColor: [0.04, 0.22, 1], sootExtinction: 40, detailAmplitude: 0.15, detailScale: 55, detailRise: 0.05, raySteps: 128, bloomStrength: 0.25, bloomThreshold: 0.8 },
    brushes: [
      // Two visual source zones: a cool blue cup around the wick, then the luminous body on its upper part.
      createBrush('base-meche', { kind: 'fuel', shape: 'capsule', a: [0, 0.0565, 0], b: [0.0004, 0.06, 0.0001], radius: 0.003, softness: 0.002, fuelRate: 5, heat: 0.42, speed: 0.08, velocityResponse: 10, direction: [0, 1, 0], flicker: 0.04 }),
      createBrush('meche', { kind: 'fuel', shape: 'capsule', a: [0.0008, 0.0615, 0.0002], b: [0.0017, 0.065, 0.0005], radius: 0.0025, softness: 0.003, fuelRate: 21, heat: 0.5, speed: 0.06, velocityResponse: 6, direction: [0, 1, 0], flicker: 0.04 }),
    ],
    solids: [
      // C202: a hair lower than the drawn wax, so the light of the fire is read above the pool.
      { shape: 'capsule', a: [0, 0, 0], b: [0, 0.0305, 0], radius: 0.022 },
    ],
    props: [
      { solid: { shape: 'capsule', a: [0, -0.02, 0], b: [0, 0.035, 0], radius: 0.022 }, color: '#efe6d6' },
    ],
    candle: {
      radius: 0.022, rim: 0.0565, pool: 0.0535,
    },
    camera: { position: [0.113, 0.112, 0.181], target: [0, 0.061, 0], fov: 32 },
    lightGain: 1200,
    decorLight: 10,
    heatHaze: 1,
  },
  {
    id: 'bois',
    label: 'Feu de bois',
    description: 'Trois bûches, langues de flamme et fumée.',
    worldHeight: 1.8,
    boundary: OPEN,
    // C25: shorter tongues and lighter smoke keep the fire below the 1.8 m lid.
    // C27: drag 1 with buoyancy 9.5 settles the updraft within ~1 s (same height),
    // and faster fuel dissipation stops unburnt fuel from slowly growing the fire.
    // C210: the hot gas cools slower (4 and 1.4 before): taller, brighter flames, asked by the user.
    // C221: denser soot that oxidises higher up so billowing pyroclastic smoke wraps the rising tongues.
    combustion: { burnRate: 18, heatRelease: 2.22, linearCooling: 2.85, radiativeCooling: 1.08, sootYield: 0.42, sootOxidation: 3.1, sootDissipation: 0.72, fuelDissipation: 1.25 },
    // C48/C49: the vorticity gate (hot gas only, off at the logs and near the floor)
    // keeps every perturbed trajectory from growing late, in TSL and wasm.
    // C221: dual-scale billowing eddies and slow lulls/surges (plumeFreedom.ts, TSL only).
    flow: {
      buoyancy: 8.8, turbulence: 12.8, vorticity: 0.15, turbulenceScale: 1.9, drag: 0.98,
      confinementHeatMin: 0.3, confinementHeatMax: 1.2, confinementSourceCut: 1, confinementFloor: 0.05,
      plumeEddy: 0.85, plumePulse: 0.65,
      // C243: the flame of the reference hearth. Gas let out everywhere wrapped the logs in a bubble; by vents it stands in tongues.
      sourceVents: 1, ventScale: 3,
      // C248: a wind only laid the fire down and shrank it; it now stokes it too.
      windFeed: 1.2,
      oxygenLimit: WOOD_OXYGEN_LIMIT,
    },
    // C17: paired 0.75 → 0.5 → 0.75 measurements isolate the volume pixel cost.
    // C75: smoke lit by the fire, open faces faded at render; halo 0.45 → 0.2 (it veiled the edges).
    // C210: a wood fire as nine films show it (journal C210): eddies wide enough to fold and part the tongues
    // (flow), thin yellow skins, dark gaps (flameSheets below). The film leaves the sharpening out, see syncFrame.
    // C221: internally-lit billowing pyroclastic smoke (pyroGlow) with wider glow gather.
    render: { renderScale: 0.5, bloomStrength: 0.04, bloomThreshold: 0.8, sootExtinction: 13.5, smokeAlbedo: 0.4, fireGlow: 0.25, fireGlowRadius: 16, pyroGlow: 1.35, edgeFade: 1, sharpen: 1, kelvinPerHeat: 1250, blueStrength: 0.75, blueSootCut: 0.35, blueColor: [0.1, 0.17, 1] },
    brushes: logs().map((log, index) => createBrush(`buche-${index}`, {
      kind: 'fuel', shape: 'capsule', a: log.a, b: log.b, radius: log.radius + 0.03, softness: 0.04,
      fuelRate: 5, heat: 0.9, flicker: 0.6,
    })),
    solids: logs(),
    props: logs().map((solid) => ({ solid, color: '#3b2a1f', emissiveHeat: 0.25, model: 'buche' as const })),
    camera: { position: [1.78, 0.92, 2.25], target: [0, 0.66, 0], fov: 40 },
    lightGain: 26,
    decorLight: 70,
    heatHaze: 3.0,
    // C77/C221: livelier, hotter embers rising through the billowing tongues.
    embers: { rate: 95, lifeMin: 1.1, lifeMax: 3.4, heatMin: 1450, heatMax: 1950, radius: 0.0024, intensity: 34, flutter: 17, kick: 0.95, shutter: 1 / 110 },
    // C210: less soot asked and fuel less dark than by default, or the tongues hang above the logs.
    // C221: slight luminous body kept under the silky skins while preserving dark gaps.
    // C243: the veils of the three logs of the hearth (foyer.ts), gold and seen through.
    flameSheets: { body: 0, strength: 14, width: 0.075, soot: 0.22, fuel: 2.4, contrast: 1.4, pivot: 1.1, blue: 1, soften: 0.008 },
  },
  {
    id: 'torche',
    label: 'Torche',
    description: 'Une source compacte et vive.',
    // C25: 1 m domain (7.8 mm cells in M) resolves tongues on the 10 cm flame.
    worldHeight: 1,
    boundary: OPEN,
    combustion: { burnRate: 26, heatRelease: 2.4, sootYield: 0.25, sootOxidation: 5, sootOxidationFuelCut: 0.3, sootDissipation: 0.8, linearCooling: 4.5, radiativeCooling: 1.4 },
    flow: { buoyancy: 5, turbulence: 10, vorticity: 1, turbulenceScale: 14, drag: 0.3 },
    render: { exposure: 3.2, emissionGamma: 2.8, blueStrength: 1.2, blueSootCut: 0.18, detailAmplitude: 1.6, detailScale: 26, detailRise: 1.4, gasGlow: 0.8, bloomStrength: 0.2, fireGlow: 0.25, edgeFade: 1, sharpen: 1 },
    brushes: [createBrush('tete', { kind: 'fuel', shape: 'sphere', a: [0, 0.16, 0], radius: 0.05, softness: 0.02, fuelRate: 12, heat: 1, flicker: 0.7 })],
    solids: [{ shape: 'capsule', a: [0, 0, 0], b: [0, 0.12, 0], radius: 0.018 }],
    props: [{ solid: { shape: 'capsule', a: [0, -0.05, 0], b: [0, 0.12, 0], radius: 0.018 }, color: '#5a3d26' }],
    camera: { position: [1.15, 0.58, 1.5], target: [0, 0.43, 0], fov: 40 },
    lightGain: 160,
    decorLight: 30,
    heatHaze: 1.5,
    // Whole body kept, wide and hotter skin: with the common settings the foot went dull and a second bright
    // ball shone at mid-height, where the plume cools through the heat of the skin (journal C188).
    flameSheets: { body: 1, strength: 4, heat: 0.95, width: 0.16 },
  },
  {
    id: 'brasier',
    label: 'Brasier',
    description: 'Grand feu de nappe, fumée noire.',
    worldHeight: 3.6,
    aspect: [1.18, 2, 1.18],
    boundary: OPEN,
    // C221: heavier pyroclastic smoke plume with internal glow, free eddies and embers.
    // C243: smaller eddies fold the sheet of fire into tongues that lean on each other; it keeps its heat higher.
    // Vents only made it burst in balls (journal C243).
    combustion: { burnRate: 7, heatRelease: 2.8, linearCooling: 1.7, radiativeCooling: 0.8, sootYield: 0.62, sootOxidation: 2.4, sootDissipation: 0.62 },
    // Almost without drag, a wind settled in the box and laid the fire flat in Détaillé and Ultra: that of Bois holds it upright.
    flow: { buoyancy: 8, drag: 0.98, turbulence: 12.8, vorticity: 0.4, turbulenceScale: 2.3, sootWeight: 0.25, plumeEddy: 1.0, plumePulse: 0.65, windFeed: 1.2,
      // C249: without it the wind only stretched the sheet of fire, which left the box as a hollow ring.
      windMix: 1.35 },
    // C76 reprise: sharpening at 0.5, its flicker grew faster than its sharpness at 1 and the base yellowed.
    // C210: as Bois, with some body left: the pool burns thick under its black smoke.
    render: { exposure: 1.55, sootExtinction: 15, smokeAlbedo: 0.4, ambientColor: [0.022, 0.025, 0.032], detailAmplitude: 1, bloomStrength: 0.04, fireGlow: 0.15, fireGlowRadius: 16, pyroGlow: 1.85, edgeFade: 1, sharpen: 0.5, kelvinPerHeat: 1250, blueStrength: 0.5, blueSootCut: 0.35, blueColor: [0.1, 0.17, 1] },
    brushes: [createBrush('nappe', { kind: 'fuel', shape: 'box', a: [0, 0.02, 0], b: [0.45, 0.015, 0.45], radius: 0.02, softness: 0.06, fuelRate: 9, heat: 0.8, flicker: 0.8, fuelEdgeNoise: 0.14, fuelFalloff: 0.15, fuelFalloffCompensation: 0.14 / 0.15 })],
    solids: [],
    props: [],
    camera: { position: [3.3, 1.7, 4], target: [0, 1.25, 0], fov: 42 },
    lightGain: 8,
    decorLight: 1,
    heatHaze: 3.6,
    embers: { rate: 130, lifeMin: 1.2, lifeMax: 3.6, heatMin: 1400, heatMax: 1900, radius: 0.0032, intensity: 32, flutter: 15, kick: 1.1, shutter: 1 / 110 },
    flameSheets: { body: 0, strength: 28, width: 0.075, soot: 0.22, fuel: 3.5, contrast: 1.4, pivot: 0.8, blue: 1, soften: 0.016 },
  },
  {
    id: 'lance',
    label: 'Lance-flammes',
    description: 'Jet horizontal qui s’embrase et monte.',
    worldHeight: 3,
    aspect: [2, 1.5, 1.25],
    boundary: OPEN,
    combustion: { burnRate: 12, heatRelease: 2.6, sootYield: 0.45, ignitionHeat: 0.25, linearCooling: 3.2, radiativeCooling: 1.2, sootDissipation: 1.8, fuelDissipation: 0.6, expansion: 0.25 },
    flow: { buoyancy: 5, turbulence: 9, vorticity: 0.6, turbulenceScale: 4, turbulenceRise: 0.5, drag: 1.1, sootWeight: 0.2 },
    render: { exposure: 3.2, sootExtinction: 12, gasGlow: 1.2, detailAmplitude: 0.9, detailScale: 7, bloomStrength: 0.2, fireGlow: 0.2, edgeFade: 1, sharpen: 1 },
    brushes: [createBrush('buse', { kind: 'fuel', shape: 'capsule', a: [-1.15, 0.34, 0], b: [-1.02, 0.36, 0], radius: 0.085, softness: 0.04, fuelRate: 24, heat: 0.9, speed: 5, velocityResponse: 40, direction: [1, 0.12, 0], flicker: 0.45 })],
    solids: [],
    props: [],
    camera: { position: [0.5, 1.4, 4.8], target: [0.05, 1.05, 0], fov: 42 },
    lightGain: 20,
    decorLight: 1.5,
    heatHaze: 2,
  },
  {
    id: 'fumee',
    label: 'Fumée',
    smokeLook: true,
    description: 'Feu couvant, panache épais.',
    worldHeight: 2.8,
    boundary: OPEN,
    combustion: { burnRate: 4, heatRelease: 1.4, sootYield: 1.6, sootOxidation: 0.4, sootDissipation: 0.45, linearCooling: 3 },
    flow: { buoyancy: 2, turbulence: 3.5, vorticity: 0.5, turbulenceScale: 2.5, sootWeight: 0.08, turbulenceRise: 0.45, drag: 0.45 },
    render: { exposure: 1.2, sootExtinction: 8, smokeAlbedo: 0.65, ambientColor: [0.06, 0.065, 0.08], lightColor: [0.7, 0.73, 0.8], detailAmplitude: 0.8, detailScale: 5.5, fireGlow: 0.25, edgeFade: 1, sharpen: 1 },
    brushes: [createBrush('foyer', { kind: 'fuel', shape: 'sphere', a: [0, 0.08, 0], radius: 0.16, softness: 0.08, fuelRate: 3, heat: 0.7, flicker: 0.7 })],
    solids: [],
    props: [],
    camera: { position: [2.8, 1.6, 3.6], target: [0, 1.15, 0], fov: 44 },
    lightGain: 10,
    decorLight: 10,
    heatHaze: 1,
  },
  {
    id: 'cabane',
    label: 'Cabane',
    description: 'Cabane en rondins : le feu gagne les murs puis le toit, le bois noircit.',
    // C52: 2.68 cm cells in M; the logs span 3–4 cells. Visual spread only.
    worldHeight: 3,
    aspect: [2, 3, 2],
    boundary: OPEN,
    combustion: { burnRate: 14, heatRelease: 2.2, sootYield: 0.45, sootDissipation: 0.6, linearCooling: 3, radiativeCooling: 1.2, fuelDissipation: 1 },
    flow: {
      buoyancy: 7, turbulence: 7, vorticity: 0.1, windFeed: 1.2, oxygenLimit: WOOD_OXYGEN_LIMIT, turbulenceScale: 3, drag: 0.8, sootWeight: 0.2,
      confinementHeatMin: 0.3, confinementHeatMax: 1.2, confinementSourceCut: 1, confinementFloor: 0.05,
    },
    render: { exposure: 1.6, sootExtinction: 12, smokeAlbedo: 0.5, ambientColor: [0.03, 0.032, 0.04], renderScale: 0.5, bloomStrength: 0.04, bloomThreshold: 0.8, fireGlow: 0.2, edgeFade: 1, sharpen: 1, kelvinPerHeat: 1250, blueStrength: 0.75, blueSootCut: 0.35, blueColor: [0.1, 0.17, 1] },
    brushes: [createBrush('allumage', { kind: 'fuel', shape: 'sphere', a: [-0.32, 0.07, 0.55], radius: 0.08, softness: 0.05, fuelRate: 4, heat: 0.9, flicker: 0.6 })],
    solids: cabin(),
    props: cabin().map((solid) => ({ solid, color: solid.combustible ? '#7a5a3a' : '#5d5a55' })),
    camera: { position: [1.8, 0.95, 2.3], target: [0, 0.58, 0], fov: 38 },
    lightGain: 26,
    decorLight: 60,
    heatHaze: 3.2,
    woodCell: 3 / 112,
    // C243: the logs blow by vents two hands wide: separate tongues along the roof.
    solidFuel: { soakRate: 0.12, vapourVents: 1, vapourVentScale: 2 },
    collapse: cabinCollapse(),
    ambience: 'clairiere',
    // C210: the image only. Stronger eddies kept the house from catching.
    flameSheets: { body: 0, strength: 26, width: 0.075, soot: 0.22, fuel: 2.4, contrast: 1.4, pivot: 1.1, blue: 1, soften: 0.008 },
    sceneLight: { hemisphere: 1.1, key: 2.2, keyColor: 0x9db4ff },
    // Every firebrand lands where the camera of the recipe sees it.
    rescue: {
      // C209: once lost, the roof comes down, then the front.
      ruin: [{ group: 'faitage', after: 0.4 }, { group: 'toit-avant', after: 0.9 }, { group: 'toit-arriere', after: 2.4 }, { group: 'linteau', after: 3.9 }],
      pile: { id: 'allumage', hold: 35, fade: 10 },
      brands: [
        { at: 5, point: [0.3, 0.76, 0.4] }, { at: 13, point: [0.59, 0.2, 0.2] }, { at: 21, point: [-0.24, 0.94, 0.16] }, { at: 29, point: [0.36, 0.18, 0.48] },
        { at: 36, point: [0.42, 0.93, 0.18] },
      ],
    },
    // Candidates mostly drawn in the burning wood: more fire, more embers.
    // A slow draught and thick smoke: longer, brighter lives than the open fire's.
    embers: { rate: 420, lifeMin: 1.4, lifeMax: 4, cooling: 0.3, kick: 1.3, fall: 0.18, intensity: 30, radius: 0.0022 },
  },
  {
    id: 'festival',
    label: 'Festival',
    description: 'Un spectacle de flammes écrit sur le temps. Effets visuels.',
    // C62: Lance box, 3.75 cm cells in M. One combustion for every tableau.
    worldHeight: 3,
    aspect: [2, 1.5, 1.25],
    boundary: OPEN,
    combustion: { burnRate: 7, heatRelease: 2.6, sootYield: 0.2, ignitionHeat: 0.25, linearCooling: 3.2, radiativeCooling: 1.2, sootDissipation: 1.8, fuelDissipation: 0.6, expansion: 0.25 },
    flow: { buoyancy: 5, turbulence: 9, vorticity: 0.6, turbulenceScale: 4, turbulenceRise: 0.5, drag: 1.1, sootWeight: 0.2 },
    render: { exposure: 3.2, sootExtinction: 12, gasGlow: 1.2, detailAmplitude: 0.9, detailScale: 7, bloomStrength: 0.2, fireGlow: 0.2, edgeFade: 1, sharpen: 1 },
    brushes: [],
    solids: [],
    props: [],
    camera: { position: [0, 0.95, 4.6], target: [0, 0.8, 0], fov: 42 },
    lightGain: 20,
    decorLight: 1.5,
    heatHaze: 2,
    show: FESTIVAL_SCORE,
  },
  {
    id: 'couloir',
    label: 'Couloir',
    description: 'Un couloir sombre à parcourir, lance-flammes en main. Effets visuels.',
    // C66: 4.06 cm cells in M (144 × 64 × 64), 5.85 × 2.6 × 2.6 m. Closed ceiling,
    // walls as solids, both ends open so the smoke leaves. No permanent brush.
    worldHeight: 2.6,
    aspect: [6, 2.5, 2.5],
    boundary: { topOpen: 0, sidesOpen: 1 },
    // C66 browser tuning (journal C66): exit 18 m/s, burn rate 7, buoyancy 3, turbulence 3
    // and drag 0.6 bring the burning cells of a straight jet 3 to 4 m out, in M.
    combustion: { burnRate: 7, heatRelease: 2.6, sootYield: 0.4, ignitionHeat: 0.25, linearCooling: 3.2, radiativeCooling: 1.2, sootDissipation: 1.2, fuelDissipation: 0.6, expansion: 0.25 },
    flow: { buoyancy: 3, turbulence: 3, vorticity: 0.6, turbulenceScale: 4, turbulenceRise: 0.5, drag: 0.6, sootWeight: 0.2 },
    render: {
      exposure: 3.2, sootExtinction: 12, gasGlow: 1.2, detailAmplitude: 0.9, detailScale: 7, bloomStrength: 0.2,
      ambientColor: [0.004, 0.004, 0.005], lightColor: [0.05, 0.05, 0.06], renderScale: 0.5,
      // C75: only the two open ends fade (walled faces and the closed ceiling never do); a short
      // band, the eye can stand 25 cm from an end.
      fireGlow: 0.2, edgeFade: 1, edgeFadeCells: 6, sharpen: 1,
    },
    brushes: [],
    solids: corridor().map((prop) => prop.solid),
    props: [
      ...corridor().map((prop, index) => index < 2
        // Wall meshes run past the open ends of the domain.
        ? { ...prop, solid: { ...prop.solid, b: [3.8, 1.3, 0.05] as Vec3 } }
        : prop),
      { solid: { shape: 'box', a: [0, 2.65, 0], b: [3.8, 0.05, 1.3], radius: 0 }, color: '#2a2b2d' },
    ],
    camera: { position: [-2.4, 1.5, -0.2], target: [-1.4, 1.45, -0.2], fov: 70 },
    lightGain: 160,
    decorLight: 60,
    heatHaze: 1.5,
    sceneLight: { hemisphere: 0.03, key: 0.02 },
    firstPerson: { radius: 0.25, walkSpeed: 1.6, turnRate: 1.6, lookYaw: 1.2, lookPitch: 0.7 },
  },
  {
    id: 'arene',
    label: 'Arène',
    description: 'Une cour sombre pour lancer les sorts du grimoire. Effets visuels.',
    // C68: 4.375 cm cells in M (96 × 64 × 96), 4.2 × 2.8 × 4.2 m, the corridor's cell budget.
    // Open top and sides: the smoke leaves the courtyard. Buoyancy 6.5 (the Brasier's) lets a
    // whirl rise, where the corridor's 3 kept it at 0.71 m (journal C67).
    worldHeight: 2.8,
    aspect: [3, 2, 3],
    boundary: OPEN,
    combustion: { burnRate: 10, heatRelease: 2.4, sootYield: 0.3, ignitionHeat: 0.25, sootOxidation: 3, sootDissipation: 1, linearCooling: 3.2, radiativeCooling: 1.2, fuelDissipation: 0.8 },
    flow: { buoyancy: 6.5, turbulence: 6, vorticity: 0.5, turbulenceScale: 3, drag: 0.6, sootWeight: 0.2 },
    render: {
      exposure: 2.4, sootExtinction: 12, smokeAlbedo: 0.45, gasGlow: 1, detailAmplitude: 0.9, detailScale: 6, bloomStrength: 0.2,
      ambientColor: [0.008, 0.008, 0.011], lightColor: [0.1, 0.1, 0.12], renderScale: 0.5, fireGlow: 0.2, edgeFade: 1, sharpen: 1,
    },
    brushes: ARENA_FIRES,
    solids: arena().map((prop) => prop.solid),
    props: [
      ...arena(),
      { solid: { shape: 'box', a: [0, -0.04, 0], b: [2.4, 0.04, 2.4], radius: 0 }, color: '#2e2c2a' },
    ],
    camera: { position: [0, 2.3, 5.6], target: [0, 0.8, 0], fov: 42 },
    lightGain: 80,
    decorLight: 100,
    heatHaze: 2,
    sceneLight: { hemisphere: 0.06, key: 0.05 },
  },
  {
    id: 'tornade',
    label: 'Tornade',
    description: 'Tourbillon de feu : deux foyers tournent autour d’une colonne aspirée vers le haut.',
    worldHeight: 4,
    aspect: [1.3, 2.2, 1.3],
    boundary: OPEN,
    combustion: { burnRate: 5, heatRelease: 2.3, sootYield: 0.4, sootOxidation: 1.6, sootDissipation: 0.9, linearCooling: 0.9, radiativeCooling: 0.5, fuelDissipation: 0.3 },
    flow: { buoyancy: 7, turbulence: 16, vorticity: 1.5, turbulenceScale: 4.5, drag: 0.6, sootWeight: 0.1 },
    render: { exposure: 1.6, sootExtinction: 9, smokeAlbedo: 0.4, gasGlow: 0.8, detailAmplitude: 1, detailScale: 6, bloomStrength: 0.12, bloomThreshold: 0.8, fireGlow: 0.2, edgeFade: 1, sharpen: 0.8, kelvinPerHeat: 1000 },
    // C212: two hearths circle the axis, three winds turn the air and press it inward, a draught pulls it up:
    // the flame is a braided column with visible helical bands. Weaker draught or freer swirl throws discs of fire.
    brushes: [
      ...[1, -1].map((s, i) => createBrush(`foyer-${i}`, { kind: 'fuel', shape: 'capsule', a: [s * 0.34, 0.06, s * -0.1], b: [s * 0.306, 0.1, s * 0.1], radius: 0.085, softness: 0.051, fuelRate: 42, heat: 1, speed: 6, velocityResponse: 10, direction: [s * -0.4, 1.3, s * 0.8], flicker: 0.4 })),
      ...[0, 1, 2].map((i) => {
        const angle = i * 2 * Math.PI / 3 + 0.5, x = Math.cos(angle), z = Math.sin(angle);
        return createBrush(`spirale-${i}`, { kind: 'force', shape: 'capsule', a: [x * 0.34, 0.1, z * 0.34], b: [x * 0.34, 3.4, z * 0.34], radius: 0.22, softness: 0.22, direction: [-z - 0.9 * x, 0.6, x - 0.9 * z], strength: 12, flicker: 0 });
      }),
      createBrush('aspiration', { kind: 'force', shape: 'capsule', a: [0, 0.3, 0], b: [0, 3.4, 0], radius: 0.2, softness: 0.2, direction: [0, 1, 0], strength: 28, flicker: 0 }),
    ],
    spin: { ids: ['foyer-0', 'foyer-1'], turns: 1.8 },
    solids: [],
    props: [],
    camera: { position: [5, 2, 5.9], target: [0, 1.5, 0], fov: 42 },
    lightGain: 12,
    decorLight: 9,
    heatHaze: 2,
    ambience: 'plaine',
    sceneLight: { hemisphere: 1.1, key: 2.2, keyColor: 0x9db4ff },
    flameSheets: { body: 0.15, strength: 8, width: 0.1, soot: 0.12, fuel: 1.5, contrast: 1.4, pivot: 1, blue: 0.5 },
    embers: { rate: 260, lifeMin: 1.2, lifeMax: 3.4, kick: 2, fall: 0.2, radius: 0.004, intensity: 26 },
    emberSource: createBrush('braises', { kind: 'fuel', shape: 'capsule', a: [0, 0.15, 0], b: [0, 1.2, 0], radius: 0.4, softness: 0.05 }),
  },
  {
    id: 'chalumeau',
    label: 'Chalumeau',
    description: 'Dard bleu rapide et propre, presque sans suie.',
    worldHeight: 0.8,
    aspect: [1.6, 2, 1],
    boundary: OPEN,
    combustion: { burnRate: 40, heatRelease: 2.8, sootYield: 0.04, sootOxidation: 8, sootDissipation: 2, linearCooling: 5, radiativeCooling: 1.6, ignitionHeat: 0.2 },
    flow: { buoyancy: 3, turbulence: 6, vorticity: 0.6, turbulenceScale: 18, drag: 0.4 },
    render: { exposure: 3, emissionGamma: 2.6, blueStrength: 3.5, blueSootCut: 0.3, blueColor: [0.2, 0.42, 1], gasGlow: 1.4, detailAmplitude: 1.2, detailScale: 30, bloomStrength: 0.3, fireGlow: 0.15, edgeFade: 1, sharpen: 1 },
    brushes: [createBrush('dard', { kind: 'fuel', shape: 'capsule', a: [-0.28, 0.2, 0], b: [-0.25, 0.21, 0], radius: 0.022, softness: 0.012, fuelRate: 30, heat: 1, speed: 4, velocityResponse: 60, direction: [1, 0.3, 0], flicker: 0.15 })],
    solids: [{ shape: 'capsule', a: [-0.42, 0.17, 0], b: [-0.29, 0.2, 0], radius: 0.014 }],
    props: [{ solid: { shape: 'capsule', a: [-0.5, 0.15, 0], b: [-0.29, 0.2, 0], radius: 0.014 }, color: '#8a8d93' }],
    camera: { position: [0.3, 0.42, 1.25], target: [0, 0.3, 0], fov: 40 },
    lightGain: 90,
    decorLight: 20,
    heatHaze: 1.5,
  },
  {
    id: 'explosion',
    label: 'Explosion',
    smokeLook: true,
    description: 'Une caisse et sa mèche : appuyez sur Détoner (X) pour la boule de feu.',
    worldHeight: 5,
    aspect: [1.5, 2, 1.5],
    boundary: OPEN,
    combustion: { burnRate: 5, heatRelease: 2.4, sootYield: 1.4, sootOxidation: 0.5, sootDissipation: 0.6, linearCooling: 0.65, radiativeCooling: 0.4, fuelDissipation: 0.4, expansion: 0.5 },
    flow: { buoyancy: 2.6, turbulence: 20, vorticity: 1.8, turbulenceScale: 2.6, drag: 0.8, sootWeight: 0 },
    render: { exposure: 1.4, emissionGamma: 3, sootExtinction: 36, smokeAlbedo: 0.3, ambientColor: [0.02, 0.022, 0.03], gasGlow: 0.6, detailAmplitude: 2, detailScale: 4, bloomStrength: 0.2, fireGlow: 0.5, edgeFade: 1, sharpen: 0.8, kelvinPerHeat: 900 },
    brushes: [createBrush('meche', { kind: 'fuel', shape: 'sphere', a: [0, 0.72, 0], radius: 0.05, softness: 0.03, fuelRate: 6, heat: 0.9, flicker: 0.7 })],
    // C212: a fireball that rises and folds, the boards it throws, and the fire it leaves.
    blast: {
      seconds: 0.55, radius: 0.5, fuel: 22, heat: 1.1, lift: 40, push: 110, grow: 0.7,
      after: [createBrush('reste', { kind: 'fuel', shape: 'sphere', a: [0, 0.08, 0], radius: 0.24, softness: 0.12, fuelRate: 5, heat: 0.9, flicker: 0.7 })],
    },
    crate: { side: 0.62 },
    solids: [],
    props: [],
    camera: { position: [5.2, 2.2, 6.3], target: [0, 1.7, 0], fov: 44 },
    lightGain: 10,
    decorLight: 12,
    heatHaze: 3,
    ambience: 'carriere',
    sceneLight: { hemisphere: 0.8, key: 1.3, keyColor: 0xa9b6ea },
    embers: { rate: 400, lifeMin: 1.2, lifeMax: 3.6, kick: 4, fall: 0.5, radius: 0.005, intensity: 26 },
    emberSource: createBrush('braises', { kind: 'fuel', shape: 'sphere', a: [0, 0.9, 0], radius: 0.8, softness: 0.05 }),
  },
  {
    id: 'jet',
    label: 'Grand jet',
    description: 'Un lance-flammes dans les mains : maintenez pour tirer, bougez pour balayer.',
    // C250, C251: 6.25 cm cells in M (112 × 64 × 96), 7 × 4 × 6 m: room to sweep from one side to the other.
    worldHeight: 4,
    aspect: [7.45, 4.015, 6.3],
    boundary: OPEN,
    combustion: { burnRate: 4, heatRelease: 2.65, sootYield: 1.3, sootOxidation: 1.2, sootDissipation: 0.9, ignitionHeat: 0.25, linearCooling: 2.1, radiativeCooling: 1.1, fuelDissipation: 0.4, expansion: 0.3 },
    flow: { buoyancy: 5.4, turbulence: 19, vorticity: 1.35, turbulenceScale: 1.55, turbulenceRise: 0.5, drag: 0.7, sootWeight: 0.1 },
    render: { exposure: 1.15, sootExtinction: 14, smokeAlbedo: 0.3, gasGlow: 0.6, detailAmplitude: 0.3, detailScale: 3, bloomStrength: 0.12, bloomThreshold: 0.8, fireGlow: 0.2, edgeFade: 1, edgeFadeCells: 12, sharpen: 1, kelvinPerHeat: 1050 },
    brushes: [],
    stream: { nozzle: [-2.7, 1.2, 0], yaw: 0, pitch: 0.24, speed: 8.7, drag: 0.35, radius: 0.045, spread: 0.12, fuel: 32, heat: 1.1, grip: 18, shot: [5.5, 2.5], sway: 0.03, splash: { radius: 0.3, fuel: 14 } },
    solids: [],
    props: [],
    camera: { position: [-3.5, 1.7, 6.7], target: [0, 1.45, 0], fov: 42 },
    lightGain: 12,
    decorLight: 9,
    heatHaze: 2,
    ambience: 'carriere',
    sceneLight: { hemisphere: 0.8, key: 1.3, keyColor: 0xa9b6ea },
    embers: { rate: 200, lifeMin: 0.8, lifeMax: 2.4, kick: 2, fall: 0.5, radius: 0.004, intensity: 26 },
    emberSource: createBrush('braises', { kind: 'fuel', shape: 'capsule', a: [-1.2, 1.6, 0], b: [2.7, 0.8, 0], radius: 0.4, softness: 0.05 }),
  },
];

/** C66, C251: the recipe puts a weapon in the hands, the tool it opens with. */
export const carriesTool = (preset: FlamePreset): boolean => Boolean(preset.firstPerson || preset.stream);

export function getPreset(id: PresetId): FlamePreset {
  const preset = PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new RangeError(`Recette inconnue : ${id}`);
  return preset;
}
