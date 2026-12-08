/**
 * Reactive props near the fire (CPU only, no GPU state, no readback):
 * - bidon: a pressurised canister that heats up, swells and detonates;
 * - cloche: a glass bell that smothers the fire, then flares back when lifted;
 * - plaque: a steel plate that glows from dull red to yellow and cools slowly.
 * The heat they receive is the CPU activity estimate, not a field readback.
 * All effects are visual; nothing here models a real pressure or temperature.
 */
import { createBrush, type FlameBrush, type Vec3 } from './emitters.ts';

export type ReactivePropId = 'bidon' | 'cloche' | 'plaque';
export type ReactiveEvent = { readonly kind: 'explosion' | 'backdraft'; readonly point: Vec3; readonly power: number };

/** Seconds of steady fire before the canister bursts. */
export const BIDON_SECONDS = 4.5;
/** Seconds for the bell to use up the air under it. */
export const CLOCHE_SECONDS = 2.6;
/** Bell lift duration (visual). */
export const LIFT_SECONDS = 0.45;

export interface ReactiveState {
  bidon: 'absent' | 'present' | 'burst';
  /** 0 cold … 1 bursts. */
  bidonHeat: number;
  cloche: 'absent' | 'present' | 'lifting';
  /** 0 fresh air … 1 smothered. */
  smother: number;
  /** Unburnt gas held under the bell (seconds of smothered fire). */
  gas: number;
  lift: number;
  plaque: 'absent' | 'present';
  /** 0 cold … 1 yellow hot. */
  plateHeat: number;
  /** Camera azimuth when each prop was put down (the layout faces that view). */
  bidonYaw: number;
  plaqueYaw: number;
}

export function createReactiveState(): ReactiveState {
  return { bidon: 'absent', bidonHeat: 0, cloche: 'absent', smother: 0, gas: 0, lift: 0, plaque: 'absent', plateHeat: 0, bidonYaw: 0, plaqueYaw: 0 };
}

/** Offset `right` along the view's right and `toward` toward the camera (yaw: camera azimuth about the fire). */
function around(c: Vec3, yaw: number, right: number, toward: number): Vec3 {
  const s = Math.sin(yaw), k = Math.cos(yaw);
  return [c[0] + right * k + toward * s, 0, c[2] - right * s + toward * k];
}

/** World layout around the fire base `c` for a domain of height `h`; the canister front right, the plate back left. */
export function reactiveLayout(c: Vec3, h: number, bidonYaw = 0, plaqueYaw = 0) {
  const plaque = around(c, plaqueYaw, -h * 0.15, -h * 0.13);
  return {
    bidon: around(c, bidonYaw, h * 0.2, h * 0.08),
    bidonYaw,
    bidonSize: [h * 0.075, h * 0.11, h * 0.045] as Vec3,
    cloche: [c[0], 0, c[2]] as Vec3,
    clocheRadius: h * 0.2,
    clocheHeight: h * 0.42,
    plaque,
    /** Mesh yaw that turns the plate's face (local X) toward the fire. */
    plaqueTurn: Math.atan2(-(c[2] - plaque[2]), c[0] - plaque[0]),
    plaqueSize: [h * 0.012, h * 0.3, h * 0.26] as Vec3,
  };
}

export class ReactiveProps {
  readonly state = createReactiveState();
  /** Bumped when a prop appears, disappears or bursts. */
  version = 0;

  set(id: ReactivePropId, on: boolean, yaw = 0): ReactiveEvent | null {
    const s = this.state;
    let event: ReactiveEvent | null = null;
    if (id === 'bidon') {
      const next = on ? 'present' : 'absent';
      if (s.bidon !== next) { s.bidon = next; s.bidonHeat = 0; this.version += 1; if (on) s.bidonYaw = Number.isFinite(yaw) ? yaw : 0; }
    } else if (id === 'plaque') {
      const next = on ? 'present' : 'absent';
      if (s.plaque !== next) { s.plaque = next; s.plateHeat = 0; this.version += 1; if (on) s.plaqueYaw = Number.isFinite(yaw) ? yaw : 0; }
    } else if (on && s.cloche === 'absent') {
      s.cloche = 'present'; s.smother = 0; s.gas = 0; s.lift = 0; this.version += 1;
    } else if (!on && s.cloche === 'present') {
      // Lifting lets the air back onto the hot gas: the flare is the visual backdraft.
      s.cloche = 'lifting'; s.lift = 0; this.version += 1;
      const power = Math.min(1, s.gas / 3);
      if (power > 0.15) event = { kind: 'backdraft', point: [0, 0, 0], power };
      s.gas = 0;
    }
    return event;
  }

  reset(): void {
    const s = this.state;
    if (s.bidon === 'burst') s.bidon = 'present';
    if (s.cloche === 'lifting') s.cloche = 'absent';
    s.bidonHeat = 0; s.smother = 0; s.gas = 0; s.lift = 0; s.plateHeat = 0;
    this.version += 1;
  }

  clear(): void { Object.assign(this.state, createReactiveState()); this.version += 1; }

  layout(c: Vec3, h: number) { return reactiveLayout(c, h, this.state.bidonYaw, this.state.plaqueYaw); }

  /**
   * One simulated step. `fire` is the CPU activity estimate (0…2) of the
   * recipe, `c` the fire base. Returns the bell's quench brush (if room) and
   * at most one event for the caller to play. `bidonBoost` adds the heat of
   * burning gasoline at the canister's foot.
   */
  update(dt: number, fire: number, c: Vec3, h: number, room: number, bidonBoost = 0): { brushes: FlameBrush[]; event: ReactiveEvent | null } {
    const s = this.state;
    const brushes: FlameBrush[] = [];
    let event: ReactiveEvent | null = null;
    if (!(dt > 0)) return { brushes, event };
    const heat = Math.max(0, Math.min(1.5, Number.isFinite(fire) ? fire : 0)) * (1 - 0.85 * s.smother);
    const layout = this.layout(c, h);
    if (s.cloche === 'present') {
      s.smother = Math.min(1, s.smother + dt / CLOCHE_SECONDS);
      s.gas = Math.min(6, s.gas + dt * s.smother * Math.min(1, fire));
      if (room > 0) {
        brushes.push(createBrush('cloche-etouffe', {
          kind: 'quench', shape: 'capsule', a: [c[0], h * 0.03, c[2]], b: [c[0], layout.clocheHeight * 0.85, c[2]],
          radius: layout.clocheRadius * 0.85, softness: h * 0.05, strength: 18 * s.smother ** 1.5,
        }));
      }
    } else if (s.cloche === 'lifting') {
      s.lift += dt / LIFT_SECONDS;
      s.smother = Math.max(0, s.smother - dt * 3);
      if (s.lift >= 1) { s.cloche = 'absent'; s.lift = 0; s.smother = 0; this.version += 1; }
    } else s.smother = Math.max(0, s.smother - dt * 3);
    if (s.bidon === 'present') {
      const local = heat + Math.max(0, Number.isFinite(bidonBoost) ? bidonBoost : 0);
      s.bidonHeat = local > 0.15 ? Math.min(1, s.bidonHeat + dt * local / BIDON_SECONDS) : Math.max(0, s.bidonHeat - dt * 0.04);
      if (s.bidonHeat >= 1) {
        s.bidon = 'burst'; this.version += 1;
        const p = layout.bidon;
        event = { kind: 'explosion', point: [p[0], layout.bidonSize[1] * 0.6, p[2]], power: 1 };
      }
    }
    if (s.plaque === 'present') {
      s.plateHeat = Math.max(0, Math.min(1, s.plateHeat + dt * (heat * 0.11 - s.plateHeat * 0.045)));
    }
    return { brushes, event };
  }
}
