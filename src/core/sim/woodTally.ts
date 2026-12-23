/**
 * C203: what is left of a house of logs, counted on the GPU when somebody asks (`core/wood-tally`,
 * FlameSolver.readTally) and read once, without waiting, outside the frame loop. Nothing in the
 * simulation depends on it: it only tells the player how the rescue is going.
 *
 * One RGBA32F row: a texel per z slice of the wood box, then one per collapse group (its state).
 *   r  sound wood: Σ w·(1 − char) of the cells still standing, debris apart
 *   g  burning cells: they give gas now
 *   b, a  Σ of their x and y in cells of the box, to say where the fire is
 */
import { MAX_COLLAPSE_GROUPS, type CollapseLayout, type GroupState } from './collapse.ts';
import type { Vec3 } from './emitters.ts';

/** Wood given per open face and per second from which a cell counts as burning (full pyrolysis: 0.012 / faces). */
export const TALLY_BURNING = 4e-4;

export interface WoodTally {
  /** Share of the wood of the house that stands and has not charred, 0…1. */
  readonly sound: number;
  readonly burning: number;
  /** Middle of the z slice that burns most, in metres of the scene; null when nothing burns. */
  readonly hottest: Vec3 | null;
  /** Fallen groups, by index. */
  readonly fallen: readonly boolean[];
  /** Simulated second of each fall, by index; null while the group stands. */
  readonly fellAt: readonly (number | null)[];
}

const isDebris = (layout: CollapseLayout, i: number) => layout.groups[i * 4 + 2] > 0;

/** Sound wood at the start: every combustible cell, debris apart. */
export function initialTally(layout: CollapseLayout, woodLoad: number): number {
  let sum = 0;
  for (let i = 0; i < layout.box.occupancy.length; i += 1) if (layout.box.occupancy[i] > 127 && !isDebris(layout, i)) sum += layout.box.occupancy[i] / 255 * woodLoad;
  return sum;
}

/** CPU mirror of `core/wood-tally`; `solid` tells whether a cell of the box stands. */
export function tallyWood(wood: ArrayLike<number>, layout: CollapseLayout, states: readonly GroupState[], solid: (index: number) => boolean): Float32Array {
  const [bx, by, bz] = layout.box.dims, out = new Float32Array((bz + MAX_COLLAPSE_GROUPS) * 4);
  for (let z = 0; z < bz; z += 1) for (let y = 0; y < by; y += 1) for (let x = 0; x < bx; x += 1) {
    const i = x + bx * (y + by * z);
    if (layout.box.occupancy[i] <= 127 || !solid(i)) continue;
    if (!isDebris(layout, i)) out[z * 4] += wood[i * 4] * (1 - wood[i * 4 + 3]);
    if (wood[i * 4 + 2] > TALLY_BURNING) { out[z * 4 + 1] += 1; out[z * 4 + 2] += x; out[z * 4 + 3] += y; }
  }
  states.forEach((state, g) => { out[(bz + g) * 4] = state.collapsed; out[(bz + g) * 4 + 1] = state.time; });
  return out;
}

export function readTallyRow(row: ArrayLike<number>, layout: Pick<CollapseLayout, 'box'>, whole: number, min: Vec3, cellSize: number): WoodTally {
  const { dims: [, , bz], offset } = layout.box;
  let sound = 0, burning = 0, best = -1;
  for (let z = 0; z < bz; z += 1) {
    sound += row[z * 4]; burning += row[z * 4 + 1];
    if (row[z * 4 + 1] > 0 && (best < 0 || row[z * 4 + 1] > row[best * 4 + 1])) best = z;
  }
  const at = (axis: number, cell: number) => min[axis] + (offset[axis] + cell + 0.5) * cellSize;
  return {
    sound: whole > 0 ? Math.min(1, sound / whole) : 0, burning,
    hottest: best < 0 ? null : [at(0, row[best * 4 + 2] / row[best * 4 + 1]), at(1, row[best * 4 + 3] / row[best * 4 + 1]), at(2, best)],
    fallen: Array.from({ length: MAX_COLLAPSE_GROUPS }, (_, g) => row[(bz + g) * 4] > 0.5),
    fellAt: Array.from({ length: MAX_COLLAPSE_GROUPS }, (_, g) => (row[(bz + g) * 4] > 0.5 ? row[(bz + g) * 4 + 1] : null)),
  };
}
