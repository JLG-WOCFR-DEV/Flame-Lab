/**
 * Gasoline trail painted on the floor (CPU only, no GPU state, no readback).
 * A bounded list of puddles (at most TRAIL_MAX_POINTS) grouped in strokes. A
 * wet puddle catches fire near a flame source; the front then runs along its
 * stroke from puddle to puddle. Burning runs become at most `room` capsule
 * brushes per step. All effects are visual; nothing here models real fuel.
 */
import { createBrush, type FlameBrush, type Vec3 } from './emitters.ts';

export const TRAIL_MAX_POINTS = 96;
/** Seconds a puddle burns before it is spent. */
export const TRAIL_BURN_SECONDS = 3.2;
/** Seconds a burning puddle takes to light its neighbours. */
export const TRAIL_SPREAD_SECONDS = 0.07;
/** Puddles closer than this (× h) touch: the fire crosses between strokes. */
export const TRAIL_TOUCH = 0.04;
/** Longest run of puddles one capsule may cover. */
const RUN_POINTS = 6;

export type PuddleState = 0 | 1 | 2; // wet, burning, spent

export interface Puddle {
  readonly x: number;
  readonly z: number;
  readonly stroke: number;
  state: PuddleState;
  /** Seconds since ignition. */
  burn: number;
}

/** A flame source: a point, or the segment point–b (a log), lighting puddles within `radius` on the floor plane. */
export interface TrailSource { readonly point: Vec3; readonly b?: Vec3; readonly radius: number }

export class FuelTrail {
  readonly points: Puddle[] = [];
  /** Bumped whenever the list or a state changes (the mesh refreshes then). */
  version = 0;
  private stroke = 0;
  private open = false;

  /** Pour at a floor point; `start` opens a new stroke. False when the trail is full or the step is too short. */
  pour(point: Vec3, h: number, start: boolean): boolean {
    if (!point.every(Number.isFinite) || !(h > 0)) return false;
    if (start || !this.open) { this.stroke += 1; this.open = true; }
    const spacing = h * 0.028;
    const last = this.points[this.points.length - 1];
    if (last && last.stroke === this.stroke) {
      const dx = point[0] - last.x, dz = point[2] - last.z, d = Math.hypot(dx, dz);
      if (d < spacing) return false;
      // A fast drag fills the gap so the front can still run along it.
      const steps = Math.min(8, Math.floor(d / spacing));
      for (let i = 1; i <= steps; i += 1) {
        if (!this.push(last.x + dx * i / steps, last.z + dz * i / steps)) return false;
      }
      return true;
    }
    return this.push(point[0], point[2]);
  }

  /** Closes the current stroke (pointer up). */
  end(): void { this.open = false; }

  clear(): void {
    if (this.points.length === 0) return;
    this.points.length = 0;
    this.open = false;
    this.version += 1;
  }

  get burning(): number { return this.points.reduce((n, p) => n + (p.state === 1 ? 1 : 0), 0); }
  get wet(): number { return this.points.reduce((n, p) => n + (p.state === 0 ? 1 : 0), 0); }

  /**
   * One simulated step: ignite wet puddles near the sources, run the front
   * along each stroke, burn out, and return at most `room` capsules.
   */
  update(dt: number, sources: readonly TrailSource[], h: number, room: number): FlameBrush[] {
    const points = this.points;
    if (!(dt > 0) || points.length === 0) return [];
    let changed = false;
    for (const p of points) {
      if (p.state !== 0) continue;
      for (const s of sources) {
        if (s.point[1] <= h * 0.35 && floorDistance(p, s) <= s.radius) { p.state = 1; p.burn = 0; changed = true; break; }
      }
    }
    // The front: a puddle burning long enough lights its stroke neighbours and
    // any wet puddle it touches, so crossing or joined strokes carry the fire
    // (at most 96², bounded).
    const touch = h * TRAIL_TOUCH;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      if (p.state !== 1 || p.burn < TRAIL_SPREAD_SECONDS) continue;
      for (let j = 0; j < points.length; j += 1) {
        const q = points[j];
        if (q.state !== 0) continue;
        const linked = (j === i - 1 || j === i + 1) && q.stroke === p.stroke;
        if (linked || Math.hypot(q.x - p.x, q.z - p.z) <= touch) { q.state = 1; q.burn = -dt; changed = true; }
      }
    }
    for (const p of points) {
      if (p.state !== 1) continue;
      p.burn += dt;
      if (p.burn >= TRAIL_BURN_SECONDS) { p.state = 2; changed = true; }
    }
    if (changed) this.version += 1;
    return this.brushes(h, Math.max(0, Math.floor(room)));
  }

  private brushes(h: number, room: number): FlameBrush[] {
    if (room === 0) return [];
    const runs: { from: number; to: number; heat: number }[] = [];
    let from = -1, heat = 0;
    const close = (to: number) => { if (from >= 0) runs.push({ from, to, heat: heat / (to - from + 1) }); from = -1; heat = 0; };
    for (let i = 0; i < this.points.length; i += 1) {
      const p = this.points[i];
      if (p.state !== 1) { close(i - 1); continue; }
      if (from >= 0 && (p.stroke !== this.points[from].stroke || i - from >= RUN_POINTS)) close(i - 1);
      if (from < 0) from = i;
      heat += intensity(p.burn);
    }
    close(this.points.length - 1);
    runs.sort((a, b) => (b.to - b.from) - (a.to - a.from) || b.heat - a.heat);
    const y = h * 0.012;
    return runs.slice(0, room).map((run, k) => {
      const a = this.points[run.from], b = this.points[run.to];
      return createBrush(`essence-${k}`, {
        kind: 'fuel', shape: 'capsule', a: [a.x, y, a.z], b: [b.x, y, b.z],
        radius: h * 0.02, softness: h * 0.02, fuelRate: 22 * run.heat, heat: 0.9 * run.heat,
        speed: h * 0.25, velocityResponse: 2, flicker: 0.7,
      });
    });
  }

  private push(x: number, z: number): boolean {
    if (this.points.length >= TRAIL_MAX_POINTS) return false;
    this.points.push({ x, z, stroke: this.stroke, state: 0, burn: 0 });
    this.version += 1;
    return true;
  }
}

/** Distance on the floor plane from a puddle to a point or segment source. */
export function floorDistance(p: { x: number; z: number }, s: TrailSource): number {
  const ax = s.point[0], az = s.point[2];
  if (!s.b) return Math.hypot(p.x - ax, p.z - az);
  const dx = s.b[0] - ax, dz = s.b[2] - az, d2 = dx * dx + dz * dz;
  const t = d2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / d2)) : 0;
  return Math.hypot(p.x - ax - t * dx, p.z - az - t * dz);
}

/** Flare-up, steady burn, then the puddle dies down. */
export function intensity(burn: number): number {
  if (!(burn > 0)) return 0;
  const t = burn / TRAIL_BURN_SECONDS;
  return Math.min(1, burn / 0.2) * (t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3));
}

/** Floor hit inside the footprint; a near miss (within a fifth of the floor) snaps just inside the border, a far one is refused. */
export function clampToFloor(x: number, z: number, minX: number, minZ: number, sizeX: number, sizeZ: number): [number, number, number] | null {
  const reach = 0.2, inset = 0.02;
  if (x < minX - sizeX * reach || x > minX + sizeX * (1 + reach) || z < minZ - sizeZ * reach || z > minZ + sizeZ * (1 + reach)) return null;
  const cx = Math.min(minX + sizeX * (1 - inset), Math.max(minX + sizeX * inset, x));
  const cz = Math.min(minZ + sizeZ * (1 - inset), Math.max(minZ + sizeZ * inset, z));
  return [cx, 0, cz];
}
