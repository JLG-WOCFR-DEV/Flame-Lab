/**
 * C244: the camera the fire is filmed with. A real lens has one sharp distance, an iris, a sensor that is
 * exposed for the fire, stray light and noise. Processor only: a few numbers per image, read by
 * render/LensNode.ts. Everything is at the scale of the scene, in metres. Visual effect.
 */

/** Full-frame sensor: height in metres. The focal length follows from the field of view of the camera. */
export const SENSOR_HEIGHT = 0.024;
/** Iris opened for the night. */
export const F_NUMBER = 1.2;
/** Largest blur disc, as a share of the image height: closer than that, one stops the lens down (candle). */
export const MAX_DISC = 0.022;
/** Below this share a blur is under a pixel: the passes are not drawn (tornado, quarry). */
export const MIN_DISC = 0.0012;
/** Grain: photon noise (variance per unit of light) and reading noise (light). */
export const GRAIN = Object.freeze({ photon: 5e-4, read: 0.0011 });
/** Stray light of the glass and of the sensor: gain on the halo of the fire. */
export const GLARE = 0.6;
/** Exponent of the light lost towards the corners, cos θ (4 for a bare lens; a corrected one loses less). */
export const VIGNETTE = 1.6;
/** Pictures per second of the camera: the grain changes that often. */
export const GRAIN_RATE = 24;

/**
 * Diameter of the blur of a point at infinity, as a share of the image height, for a lens focused at `focus` (m).
 * A point at distance d has that diameter × |1 − focus / d| (thin lens).
 */
export function blurAtInfinity(focus: number, fov: number, fNumber = F_NUMBER): number {
  const focal = SENSOR_HEIGHT / 2 / Math.tan(fov * Math.PI / 360);
  if (!(focus > focal * 2)) return MAX_DISC;
  const disc = focal * focal / (fNumber * SENSOR_HEIGHT * (focus - focal));
  return disc < MIN_DISC ? 0 : Math.min(MAX_DISC, disc);
}

/** Share of the image height covered by the blur of a point at `depth` (m). Mirror of LensNode.ts. */
export function blurDisc(depth: number, focus: number, atInfinity: number): number {
  return Math.min(MAX_DISC, atInfinity * Math.abs(1 - focus / Math.max(depth, 1e-3)));
}

/** Exposure the camera settles on: 1 for the fire of the recipe, less for a blaze or a flash, more for embers. */
export function wantedExposure(fire: number, flash: number): number {
  const f = Number.isFinite(fire) ? Math.min(2, Math.max(0, fire)) : 1;
  return Math.max(0.55, Math.min(1.35, 1 / (0.6 + 0.4 * f + 2 * Math.max(0, flash || 0))));
}
/** Seconds the camera takes to close, then to open again. */
export const EXPOSURE_CLOSE = 0.35;
export const EXPOSURE_OPEN = 1.4;
export function stepExposure(now: number, wanted: number, dt: number): number {
  return now + (wanted - now) * (1 - Math.exp(-Math.max(0, dt) / (wanted < now ? EXPOSURE_CLOSE : EXPOSURE_OPEN)));
}

/**
 * Drops the blur when the machine cannot hold the cadence, whatever the cause. One second chance after a long calm;
 * a second failure is final until `rearm` (another recipe, another quality, or the button).
 */
export const SLOW_MS = 1000 / 32;
export const FAST_MS = 1000 / 50;
export const SLOW_HOLD = 3;
export const CALM_HOLD = 30;
/** Profiles that can pay for the blur; the others keep a sharp picture, with its exposure, corners and grain. */
export const blursIn = (profile: string): boolean => profile === 'balanced' || profile === 'detailed' || profile === 'ultra';
/** Seconds of the fade when the blur is dropped or given back. */
export const BLUR_FADE = 0.8;
export class LensGuard {
  private mean = 0;
  private slow = 0;
  private calm = 0;
  private failures = 0;
  blurred = true;

  rearm(): void { this.mean = this.slow = this.calm = this.failures = 0; this.blurred = true; }

  /** Seconds since the last image. A pause of the page (hidden tab, compilation) is not a slow machine. */
  step(dt: number): boolean {
    if (!(dt > 0) || dt > 0.25) return this.blurred;
    const ms = dt * 1000;
    this.mean = this.mean === 0 ? ms : this.mean + (ms - this.mean) * Math.min(1, dt / 0.5);
    this.slow = this.mean > SLOW_MS ? this.slow + dt : 0;
    this.calm = this.mean < FAST_MS ? this.calm + dt : 0;
    if (this.blurred && this.slow >= SLOW_HOLD) { this.blurred = false; this.failures += 1; this.calm = 0; }
    else if (!this.blurred && this.failures < 2 && this.calm >= CALM_HOLD) { this.blurred = true; this.slow = 0; }
    return this.blurred;
  }
}

/** What render/LensNode.ts and the sparks read. */
export interface LensView { readonly focus: number; readonly blur: number; readonly seed: number }

/** The lens of one core: on or off, its exposure, its guard. Holds no GPU resource. */
export class Lens {
  on = false;
  /** False in a profile that spares the graphics card (blursIn). */
  allowed = true;
  exposure = 1;
  /** 1 in full blur; the blur leaves and returns by a fade. */
  private open = 1;
  readonly guard = new LensGuard();

  /** Wall time, once per image of the loop; returns the exposure of the renderer. */
  tick(dt: number, fire: number, flash: number): number {
    if (!this.on) return 1;
    if (this.allowed) this.guard.step(dt);
    this.open = Math.max(0, Math.min(1, this.open + (this.blurred ? dt : -dt) / BLUR_FADE));
    this.exposure = stepExposure(this.exposure, wantedExposure(fire, flash), dt);
    return this.exposure;
  }

  set(on: boolean): number { this.on = on; this.exposure = 1; this.rearm(); return 1; }

  /** Another recipe or another quality: the machine gets its chance again. */
  rearm(allowed = this.allowed): void { this.allowed = allowed; this.guard.rearm(); this.open = allowed ? 1 : 0; }

  /** Whether the background is blurred at present; false when the guard, or the profile, spares it. */
  get blurred(): boolean { return this.on && this.allowed && this.guard.blurred; }

  view(focus: number, fov: number, time: number): LensView {
    return { focus, blur: this.on ? blurAtInfinity(focus, fov) * this.open : 0, seed: Math.floor(Math.max(0, time) * GRAIN_RATE) % 4096 };
  }
}
