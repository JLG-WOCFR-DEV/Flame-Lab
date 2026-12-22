/**
 * C176.2: logs added to a burning hearth, one at a time, without a reset.
 *
 * The places are fixed and prepared with the recipe (`FlamePreset.reserveLogs`):
 * the wood box, the wetness grids and the meshes cover them from the start, so
 * adding a log writes only its own cells (`core/wood-add`, FlameSolver.ts) and
 * never touches the coals, the char or the water of the others.
 *
 * Deterministic and CPU only, counted in simulated steps: a pause holds the
 * log in the air. Once every place is taken, the oldest added log gives its
 * place to a fresh one. A fresh log is cold: it only burns if the hearth is
 * still hot enough to light it. Visual effects only.
 */

/** Fall of a log: height above its place (m) and simulated duration (s). */
export const LOG_DROP = { height: 0.5, seconds: 0.32 } as const;

/**
 * Estimated release of one added log over the peak of the three logs, against
 * the time since it landed (s): the mean of logs added at 60, 120 and 180 s, the end
 * from those of 60 and 120 s (browser, grid M, spread vapour, journal C188). It drives the
 * sound and the gauges, never the image.
 */
export const ADDED_LOG_CURVE = [[0, 0], [10, 0.14], [20, 0.2], [45, 0.24], [90, 0.27], [130, 0.24], [170, 0.13], [210, 0.03], [260, 0]] as const;

/**
 * Estimated strength under which the hearth no longer lights a fresh log:
 * one added at 180 s (0.37) catches, one added at 240 s (0.04) never does, even
 * with the bellows (journal C176.2). In between is not measured.
 */
export const LOG_LIGHTS_ABOVE = 0.12;

export class LogFeed {
  readonly capacity: number;
  private placed = 0;
  private next = 0;
  private age = -1;
  private readonly landedAt: number[] = [];

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 0) throw new RangeError('Nombre de bûches de réserve invalide.');
    this.capacity = capacity;
  }

  /** Places holding an added log, always the first ones. */
  get count(): number { return this.placed; }
  /** Place of the log in the air, or −1. */
  get falling(): number { return this.age < 0 ? -1 : this.next; }

  /** Drop a log; false while another one is in the air or without any place. */
  request(): boolean {
    if (this.capacity === 0 || this.age >= 0) return false;
    this.age = 0;
    return true;
  }

  /** One simulated step; the place where a log landed on this very step, or −1. `lit`: it lands on a hearth able to light it. */
  step(dt: number, simulationTime: number, lit = true): number {
    if (this.age < 0) return -1;
    this.age += dt;
    if (this.age < LOG_DROP.seconds) return -1;
    const slot = this.next;
    this.age = -1;
    this.placed = Math.max(this.placed, slot + 1);
    this.landedAt[slot] = lit ? simulationTime : Infinity;
    this.next = (slot + 1) % this.capacity;
    return slot;
  }

  /** Height of the falling log above its place (m). */
  get height(): number {
    if (this.age < 0) return 0;
    const t = Math.min(1, this.age / LOG_DROP.seconds);
    return LOG_DROP.height * (1 - t * t);
  }

  reset(): void {
    this.placed = 0;
    this.next = 0;
    this.age = -1;
    this.landedAt.length = 0;
  }

  /** Landing time of each added log (s), Infinity for one that never catches. */
  landings(): readonly number[] { return this.landedAt; }
}
