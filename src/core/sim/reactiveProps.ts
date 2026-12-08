/**
 * Reactive props near the fire (CPU only, no GPU state, no readback):
 * - bidons: up to three pressurised canisters that heat up by the fire (and by
 *   burning gasoline at their foot), swell and burst; a burst lights the fuse
 *   of the canisters next to it (chain reaction);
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
export const MAX_BIDONS = 3;
/** Reach of a burst over the other canisters (× h). */
export const CHAIN_REACH = 0.4;

export interface Bidon { readonly x: number; readonly z: number; readonly yaw: number; heat: number; /** Seconds left before a chain burst, or -1. */ fuse: number }
/** Seconds for the bell to use up the air under it. */
export const CLOCHE_SECONDS = 2.6;
/** Bell lift duration (visual). */
export const LIFT_SECONDS = 0.45;

export interface ReactiveState {
  /** Canisters standing; a burst one leaves the list. */
  bidons: Bidon[];
  cloche: 'absent' | 'present' | 'lifting';
  /** 0 fresh air … 1 smothered. */
  smother: number;
  /** Unburnt gas held under the bell (seconds of smothered fire). */
  gas: number;
  lift: number;
  plaque: 'absent' | 'present';
  /** 0 cold … 1 yellow hot. */
  plateHeat: number;
  /** Camera azimuth when the plate was put down (the layout faces that view). */
  plaqueYaw: number;
}

export function createReactiveState(): ReactiveState {
  return { bidons: [], cloche: 'absent', smother: 0, gas: 0, lift: 0, plaque: 'absent', plateHeat: 0, plaqueYaw: 0 };
}

/** Offset `right` along the view's right and `toward` toward the camera (yaw: camera azimuth about the fire). */
function around(c: Vec3, yaw: number, right: number, toward: number): Vec3 {
  const s = Math.sin(yaw), k = Math.cos(yaw);
  return [c[0] + right * k + toward * s, 0, c[2] - right * s + toward * k];
}

/** Default spot of the n-th canister put down by the button: front right, then around. */
export function bidonSpot(c: Vec3, h: number, yaw: number, n: number): Vec3 {
  const spots: readonly [number, number][] = [[0.2, 0.08], [-0.21, 0.07], [0.04, 0.22]];
  const [right, toward] = spots[Math.min(n, spots.length - 1)];
  return around(c, yaw, h * right, h * toward);
}

/** World layout around the fire base `c` for a domain of height `h`; the plate back left. */
export function reactiveLayout(c: Vec3, h: number, plaqueYaw = 0) {
  const plaque = around(c, plaqueYaw, -h * 0.15, -h * 0.13);
  return {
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

  /** Put a canister at a floor point; false when three stand or the spot is taken. */
  placeBidon(point: Vec3, h: number, yaw = 0): boolean {
    const list = this.state.bidons;
    if (list.length >= MAX_BIDONS || !Number.isFinite(point[0]) || !Number.isFinite(point[2])) return false;
    if (list.some(b => Math.hypot(b.x - point[0], b.z - point[2]) < h * 0.08)) return false;
    list.push({ x: point[0], z: point[2], yaw: Number.isFinite(yaw) ? yaw : 0, heat: 0, fuse: -1 });
    this.version += 1;
    return true;
  }

  /**
   * Buttons: `bidon` on adds one canister at the next default spot (c, h
   * needed), off removes them all; `cloche` and `plaque` toggle.
   */
  set(id: ReactivePropId, on: boolean, yaw = 0, c: Vec3 = [0, 0, 0], h = 1): ReactiveEvent | null {
    const s = this.state;
    let event: ReactiveEvent | null = null;
    if (id === 'bidon') {
      if (!on) { if (s.bidons.length) { s.bidons.length = 0; this.version += 1; } }
      else {
        for (let n = 0; n < MAX_BIDONS; n += 1) if (this.placeBidon(bidonSpot(c, h, yaw, n), h, yaw)) break;
      }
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
    if (s.cloche === 'lifting') s.cloche = 'absent';
    for (const b of s.bidons) { b.heat = 0; b.fuse = -1; }
    s.smother = 0; s.gas = 0; s.lift = 0; s.plateHeat = 0;
    this.version += 1;
  }

  clear(): void { Object.assign(this.state, createReactiveState()); this.version += 1; }

  layout(c: Vec3, h: number) { return reactiveLayout(c, h, this.state.plaqueYaw); }

  /**
   * One simulated step. `fire` is the CPU activity estimate (0…2) of the
   * recipe, `c` the fire base. Returns the bell's quench brush (if room) and
   * at most one event for the caller to play (one burst per step; a chain
   * plays over the next steps). `heatAt(x, z)` adds local heat (burning
   * gasoline at a canister's foot). The fire heats a canister by proximity.
   */
  update(dt: number, fire: number, c: Vec3, h: number, room: number, heatAt?: (x: number, z: number) => number): { brushes: FlameBrush[]; event: ReactiveEvent | null } {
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
    let burst = -1;
    s.bidons.forEach((b, i) => {
      const near = Math.max(0, Math.min(1, 1 - (Math.hypot(b.x - c[0], b.z - c[2]) - h * 0.22) / (h * 0.3)));
      const extra = heatAt ? heatAt(b.x, b.z) : 0;
      const local = heat * near + Math.max(0, Number.isFinite(extra) ? extra : 0);
      b.heat = local > 0.15 ? Math.min(1, b.heat + dt * local / BIDON_SECONDS) : Math.max(0, b.heat - dt * 0.04);
      if (b.fuse >= 0) { b.fuse -= dt; b.heat = Math.max(b.heat, 0.85); if (b.fuse <= 0) b.heat = 1; }
      if (b.heat >= 1 && burst < 0) burst = i;
    });
    if (burst >= 0) {
      const [b] = s.bidons.splice(burst, 1);
      this.version += 1;
      event = { kind: 'explosion', point: [b.x, layout.bidonSize[1] * 0.6, b.z], power: 1 };
      // The blast lights the fuse of the canisters within reach, the nearest first.
      for (const other of s.bidons) {
        const d = Math.hypot(other.x - b.x, other.z - b.z);
        if (d <= h * CHAIN_REACH) {
          const fuse = 0.2 + 0.6 * d / (h * CHAIN_REACH);
          other.fuse = other.fuse >= 0 ? Math.min(other.fuse, fuse) : fuse;
        }
      }
    }
    if (s.plaque === 'present') {
      s.plateHeat = Math.max(0, Math.min(1, s.plateHeat + dt * (heat * 0.11 - s.plateHeat * 0.045)));
    }
    return { brushes, event };
  }
}
