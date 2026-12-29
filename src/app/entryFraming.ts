import type { CameraPose } from '../core/engine/FlameEngine.ts';
import { getPreset, type PresetId } from '../core/presets.ts';

type Vec3 = readonly [number, number, number];

/**
 * C169.4: hearths framed at entry from their envelope, the wood and its visible
 * flames. C210: the tongues of Bois reach 1 m (median), on its brushes as on its own logs.
 * C203: the house too, whole on a phone. C214: on a wide screen (`wideTop`) the controls leave more
 * height: it goes to the flames, the wood keeps the size it had.
 * C212: the whirl and the fireball, which stand on no wood: `foot` is the half width kept in view. Other recipes keep their camera.
 */
const ENVELOPES: Partial<Record<PresetId, { flameTop: number; wideTop: number; foot?: number }>> = {
  bois: { flameTop: 1.05, wideTop: 1.155 },
  cabane: { flameTop: 1.35, wideTop: 1.47 },
  tornade: { flameTop: 3.75, wideTop: 4.06, foot: 0.6 },
  explosion: { flameTop: 4, wideTop: 4.82, foot: 1 },
};

/** C250: a stream seven metres long does not fit across a phone or a square window: there it is seen from behind the weapon. Wide screens keep the camera of the recipe. */
const PORTRAIT: Partial<Record<PresetId, CameraPose>> = { jet: { position: [-6, 2.5, 0.95], target: [1.6, 1.6, -0.5], fov: 44 } };

/** Wood width aimed for, as a fraction of the canvas: 42–55 % on a wide screen, 70–88 % in portrait. */
export const ENTRY_WOOD_WIDTH = { wide: 0.48, portrait: 0.79 } as const;

/** Canvas in CSS pixels; `top` and `bottom` bound the free band (under the header, above the bar). */
export interface FramingArea {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly bottom: number;
  /** Fraction of the height by which the core shifts the image up (setFramingOffset). */
  readonly offset: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };

/** Screen fractions (0 at left/top) of world points, as the core draws them with its framing offset. */
export function projectFractions(eye: Vec3, target: Vec3, fov: number, aspect: number, offset: number, points: readonly Vec3[]) {
  const forward = unit(sub(target, eye));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const t = Math.tan(fov * Math.PI / 360);
  return points.map((point) => {
    const rel = sub(point, eye);
    const z = dot(rel, forward);
    return [0.5 + dot(rel, right) / (z * t * aspect) / 2, 0.5 - dot(rel, up) / (z * t) / 2 - offset] as const;
  });
}

/** Points of the wood surface: capsule ends pushed out by their radius along the axes. */
export function woodPoints(preset: PresetId): Vec3[] {
  const axes: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const foot = ENVELOPES[preset]?.foot;
  if (foot) return [-foot, foot].flatMap((x) => [-foot, foot].map((z): Vec3 => [x, 0, z]));
  return getPreset(preset).solids.flatMap((solid) => [solid.a, solid.b]
    .flatMap((end) => axes.map((axis): Vec3 => [end[0] + axis[0] * solid.radius, end[1] + axis[1] * solid.radius, end[2] + axis[2] * solid.radius])));
}

/** True when the recipe has an entry envelope (wood + flames). */
export function hasEntryFraming(preset: PresetId): boolean {
  return PORTRAIT[preset] !== undefined || ENVELOPES[preset] !== undefined && woodPoints(preset).length > 0 && !getPreset(preset).firstPerson;
}

/**
 * Entry camera: same direction and field of view as the recipe camera, distance
 * and height chosen so the wood fills the aimed width unless the flames would
 * leave the free band, in which case the flames win. Null without an envelope.
 */
export function entryCamera(preset: PresetId, camera: CameraPose, area: FramingArea): CameraPose | null {
  const upright = PORTRAIT[preset];
  if (upright) return area.width > 0 && area.width < area.height * 1.4 ? upright : null;
  const envelope = ENVELOPES[preset];
  if (!envelope || !hasEntryFraming(preset) || area.width <= 0 || area.height <= 0) return null;
  const wood = woodPoints(preset);
  const min = [0, 1, 2].map((i) => Math.min(...wood.map((p) => p[i])));
  const max = [0, 1, 2].map((i) => Math.max(...wood.map((p) => p[i])));
  // The tongues gather towards the middle: their tips sit within half the wood's footprint.
  const middle = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const half = [(max[0] - min[0]) / 4, (max[2] - min[2]) / 4];
  const aspect = area.width / area.height;
  const flameTop = aspect >= 1 ? envelope.wideTop : envelope.flameTop;
  const flames: Vec3[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) flames.push([middle[0] + sx * half[0], flameTop, middle[1] + sz * half[1]]);
  const all = [...wood, ...flames];
  const aimed = aspect >= 1 ? ENTRY_WOOD_WIDTH.wide : ENTRY_WOOD_WIDTH.portrait;
  const bandTop = area.top / area.height + 0.03;
  const bandBottom = area.bottom / area.height - 0.02;
  if (!(bandBottom > bandTop)) return null;
  const direction = unit(sub(camera.position, camera.target));
  const pose = (distance: number, height: number) => {
    const target: Vec3 = [middle[0], height, middle[1]];
    return { target, eye: [target[0] + direction[0] * distance, target[1] + direction[1] * distance, target[2] + direction[2] * distance] as Vec3 };
  };
  const extent = (distance: number, height: number, points: readonly Vec3[]) => {
    const { eye, target } = pose(distance, height);
    const f = projectFractions(eye, target, camera.fov, aspect, area.offset, points);
    return { left: Math.min(...f.map((p) => p[0])), right: Math.max(...f.map((p) => p[0])),
      top: Math.min(...f.map((p) => p[1])), bottom: Math.max(...f.map((p) => p[1])) };
  };
  // Height of the target that centres the envelope in the band (the image moves down as it rises).
  const centred = (distance: number) => {
    let low = -2, high = 4;
    for (let i = 0; i < 48; i++) {
      const mid = (low + high) / 2, e = extent(distance, mid, all);
      if ((e.top + e.bottom) / 2 < (bandTop + bandBottom) / 2) low = mid; else high = mid;
    }
    return (low + high) / 2;
  };
  // Smallest distance meeting a condition that only gets easier with distance.
  const nearest = (fits: (distance: number) => boolean) => {
    let low = 0.2, high = 40;
    if (!fits(high)) return high;
    for (let i = 0; i < 48; i++) { const mid = (low + high) / 2; if (fits(mid)) high = mid; else low = mid; }
    return high;
  };
  const widthFits = (d: number) => { const e = extent(d, centred(d), wood); return e.right - e.left <= aimed; };
  const flamesFit = (d: number) => { const e = extent(d, centred(d), all); return e.bottom - e.top <= bandBottom - bandTop && e.left >= 0.02 && e.right <= 0.98; };
  const distance = Math.max(nearest(widthFits), nearest(flamesFit));
  const { eye, target } = pose(distance, centred(distance));
  return { position: [...eye], target: [...target], fov: camera.fov };
}
