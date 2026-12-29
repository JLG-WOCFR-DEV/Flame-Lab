/**
 * C171.1 « Foyer » development variants of the Bois recipe (`?foyer=`), read
 * once by the studio, outside the scene document, autosave and sharing. The
 * historical Bois stays the reference (C37) and is never rewritten.
 *
 * `temoin`: one log, cold, on two stones. A priming brush under its middle
 * burns for a bounded time, then only the wood reserve of C52 (solidFuel.ts)
 * feeds the fire: once the priming is gone, every flame comes from a burning
 * wood cell. `temoin-froid`: the same log without priming (stays cold).
 *
 * `buches` (C171.5): the three logs of Bois, lit under their crossing, burning on
 * their own wood for about four minutes, then down to embers. `buches-chaud`: the same, preheated.
 * `buches-froid` (C213): the same, waiting for a match (lighting.ts).
 *
 * Visual effects only: neither the burn speed nor the flame height claim a
 * physical behaviour.
 */
import type { FlamePreset } from './presets.ts';
import { createBrush, type Vec3 } from './sim/emitters.ts';
import type { SolidShape } from './sim/solids.ts';

export type FoyerMode = 'temoin' | 'temoin-chaud' | 'temoin-froid' | 'buches' | 'buches-chaud' | 'buches-froid';

export const FOYER_MODES: readonly FoyerMode[] = ['temoin', 'temoin-chaud', 'temoin-froid', 'buches', 'buches-chaud', 'buches-froid'];

/**
 * C171.4: `temoin-chaud` opens on a log already burning alone: the same
 * recipe, advanced by this many simulated seconds of fixed steps before it is
 * shown (and again after a reset). Same steps as the live clock: reproducible.
 */
export const FOYER_PREHEAT = 45;

/** Witness log drawn with the C55 model: axis along x, resting on the stones. */
const LOG = { a: [-0.3, 0.11, 0] as Vec3, b: [0.3, 0.11, 0] as Vec3, radius: 0.065 };
/** Two stones under the ends, top at the bottom of the log (y = 0.045). */
const STONES: readonly SolidShape[] = [
  { shape: 'box', a: [-0.21, 0.0225, 0], b: [0.05, 0.0225, 0.075], radius: 0.012 },
  { shape: 'box', a: [0.21, 0.0225, 0], b: [0.05, 0.0225, 0.075], radius: 0.012 },
];

/**
 * C171.3b: on a log that keeps a water trace (woodWetness.ts), the cooling of
 * the water brush shrinks to this share of its radius (and softness): at full
 * size (0.157 m around the impact, the log is 0.065 m thick) one second
 * quenched the far side and 65 % of the fire. The trace keeps the full
 * footprint (FlameCore `depositWater`).
 * C211: on the three logs of the home scene the same share left the fire as it was: with several logs around, the
 * pour puts out its whole place (`hearthScale`), the other logs burn on and light it again later.
 */
export const FOYER_WATER = { quenchScale: 0.35, hearthScale: 1, steamAbove: 0.06, steamReach: 0.25 } as const;

/** Priming: full for `hold` simulated seconds, then gone after `fade` more. */
export const FOYER_PRIMING = { id: 'amorce', hold: 8, fade: 3 } as const;

/**
 * C176.2: places of the logs added to the three of Bois, leaning on their
 * crossing, one from the left, one from the back. Each rests against the others
 * without sharing their wood (barks touch at most), checked in scripts/test-core-foyer.mjs.
 */
export const RESERVE_LOGS: readonly SolidShape[] = [
  { shape: 'capsule', a: [-0.366, 0.055, 0.056], b: [0.054, 0.357, -0.045], radius: 0.052, combustible: true },
  { shape: 'capsule', a: [0.224, 0.069, -0.273], b: [0.032, 0.329, 0.113], radius: 0.052, combustible: true },
];

/** C171.5: release of the three logs over their peak, grid M, every point from 11 s on measured again with the vented fire (journal C243). */
export const LOGS_BURN_CURVE = [[0, 0.9], [11, 0.48], [20, 0.55], [45, 0.7], [60, 0.8], [90, 0.99], [120, 1], [150, 0.89], [180, 0.56], [210, 0.33], [240, 0.15], [270, 0.06], [300, 0.02], [360, 0]] as const;

/** Linear reading of a burn curve at simulated time `time` (held before its first and after its last point). */
export function burnLevel(curve: readonly (readonly [number, number])[], time: number): number {
  let previous = curve[0];
  for (const point of curve) {
    if (time <= point[0]) return point === previous ? point[1]
      : previous[1] + (point[1] - previous[1]) * (time - previous[0]) / (point[0] - previous[0]);
    previous = point;
  }
  return previous[1];
}

/** Strength 0…1 of a priming brush at simulated time `time` (1, then a linear fade, then 0). */
export function primingLevel(priming: { readonly hold: number; readonly fade: number }, time: number): number {
  if (!(time > priming.hold)) return 1;
  return Math.max(0, 1 - (time - priming.hold) / Math.max(priming.fade, 1e-6));
}

/** Cooling of the hot gas the witness log was set with; Bois and its three logs burn taller since C210. */
const FOYER_COOLING = { linearCooling: 4, radiativeCooling: 1.4 } as const;

/** The variant of `bois` for `mode`; any other recipe is returned unchanged. */
export function foyerPreset(recipe: FlamePreset, mode: FoyerMode): FlamePreset {
  if (recipe.id !== 'bois' || recipe.priming || recipe.solidFuel) return recipe;
  if (mode === 'buches' || mode === 'buches-chaud' || mode === 'buches-froid') return threeLogs(recipe, mode === 'buches-chaud');
  // Vents belong to a brush that plays the wood; here the wood has its own gas.
  const base: FlamePreset = { ...recipe, combustion: { ...recipe.combustion, ...FOYER_COOLING }, flow: { ...recipe.flow, sourceVents: 0 } };
  const drawn: SolidShape = { shape: 'capsule', ...LOG, combustible: true };
  const primed = mode !== 'temoin-froid';
  return {
    ...base,
    description: 'Une bûche froide sur deux pierres, amorcée puis livrée à son bois. Essai de développement.',
    brushes: primed ? [createBrush(FOYER_PRIMING.id, {
      kind: 'fuel', shape: 'capsule', a: [-0.1, 0.03, 0], b: [0.1, 0.03, 0], radius: 0.045, softness: 0.03,
      fuelRate: 10, heat: 0.95, flicker: 0.6,
    })] : [],
    ...(primed ? { priming: FOYER_PRIMING } : {}),
    ...(mode === 'temoin-chaud' ? { preheat: FOYER_PREHEAT } : {}),
    // C171.1: the capsule of the drawn log, caps half a radius past the sawn ends.
    // Shortened to the ends, it left the sawn faces with no wood under them (journal).
    solids: [drawn, ...STONES],
    props: [
      { solid: drawn, color: '#3b2a1f', model: 'buche' as const },
      ...STONES.map((solid) => ({ solid, color: '#5d5a55' })),
    ],
    // Cells of 1.4 cm in M (Cabane: 2.7 cm): with the conduction of C52, the cold core
    // drains the surface faster than the flame heats it and the log never holds.
    // C171.4: charred wood keeps 5 % of the cooling of fresh wood: a glowing reserve.
    // C176.3: bellows stokes hot exposed embers locally without touching historical Bois.
    solidFuel: { conduction: 3e-5, heatUpRate: 0.8, pyrolysisRate: 0.008, fuelYield: 600, charCooling: 0.05, bellowsBoost: 1.4, bellowsMinTheta: 0.28, bellowsPyrolysisGain: 0.8 },
  };
}

/**
 * C171.5: the three logs of the historical Bois, same places, same C55 model, now
 * burning on their own reserve. A priming brush under the crossing lights them.
 */
function threeLogs(base: FlamePreset, preheated: boolean): FlamePreset {
  const solids = base.solids.map((solid) => ({ ...solid, combustible: true }));
  return {
    ...base,
    description: 'Les trois bûches amorcées sous leur croisement, puis livrées à leur bois. Essai de développement.',
    // C243: a light priming. Its gas burns under the logs, sooty and amber; the wood carries the fire from the second second on.
    brushes: [createBrush(FOYER_PRIMING.id, {
      kind: 'fuel', shape: 'capsule', a: [-0.12, 0.05, 0.01], b: [0.12, 0.05, 0.01], radius: 0.1, softness: 0.05,
      fuelRate: 5, heat: 0.95, flicker: 0.6,
    })],
    priming: FOYER_PRIMING,
    burnCurve: LOGS_BURN_CURVE,
    // C210/C221: the film and the cooling of Bois, kept crisp above the logs with pyroclastic smoke glow.
    // C243: after an hour-long film of birch logs in a hearth. Gold rather than orange, hardly any halo, a blue foot against
    // the wood, veils one sees the logs through. Lower flames light the hearth less: 190 (65 before) keeps the stones readable.
    decorLight: 190,
    heatHaze: 3.4,
    render: { ...base.render, pyroGlow: 0.85, sootExtinction: 12, kelvinPerHeat: 1250, bloomStrength: 0.04, blueStrength: 0.75, blueSootCut: 0.35, blueColor: [0.1, 0.17, 1], smokeAlbedo: 0.15 },
    // C243: shorter flames, each on its own vent (solidFuel.ts VENTS), instead of one column over the logs.
    combustion: { ...base.combustion, linearCooling: 4.2, radiativeCooling: 1.5 },
    // C243: the boost of the eddies dug holes three cells wide in the strongest flame and drew it out into a column.
    flow: { ...base.flow, vorticity: 0.15, sourceVents: 0 },
    // C240: livelier velocity-streaked sparks on ?foyer=buches only (C37 Bois untouched).
    embers: { ...base.embers, rate: 135, radius: 0.0031, intensity: 68, shutter: 1 / 42, kick: 1.15, heatMin: 1550, heatMax: 2150 },
    flameSheets: { body: 0, strength: 17, width: 0.075, soot: 0.22, fuel: 2.4, contrast: 1.4, pivot: 1.1, blue: 1, soften: 0.008, even: 1 },
    ambience: 'clairiere',
    ...(preheated ? { preheat: FOYER_PREHEAT } : {}),
    solids,
    reserveLogs: RESERVE_LOGS,
    props: solids.map((solid) => ({ solid, color: '#3b2a1f', model: 'buche' as const })),
    // C188: the gas leaves the wood over 2 cm instead of one layer of cells (the grain of the flames was
    // born there). It bathes the logs more, so the wood takes later and slower than on the single log:
    // with its settings the three logs caught as one block in 20 s (journal C188). C210: the taller fire
    // bathes them more still, so they heat slower (0.35, 0.5 before) to keep fresh wood at the peak. C243: 0.6, for flames that touch less of the wood.
    woodCell: 1.8 / 128,
    finerGas: 0,
    solidFuel: { conduction: 3e-5, heatUpRate: 0.6, ignitionHeat: 0.75, pyrolysisRate: 0.006, fuelYield: 2200, charCooling: 0.05, bellowsBoost: 1.4, bellowsMinTheta: 0.28, bellowsPyrolysisGain: 0.8, vapourSpread: 0.0255, vapourFlicker: 0.6, vapourVents: 1, vapourChoke: 0.03 },
  };
}
