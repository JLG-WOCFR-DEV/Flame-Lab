/**
 * Bounded model-temperature response used by the volume fire shader.
 *
 * Simulation temperature is stored in model units over [0, 12]. Feeding it
 * directly to pow() makes the radiance explode (10^2.4 is roughly 251) before
 * exposure and bloom. This rational soft knee preserves ordering and detail
 * while keeping the shading input below one.
 */

export const FIRE_TEMPERATURE_TRANSFER_METHOD = 'soft-knee-rational-v1' as const;
export const FIRE_TEMPERATURE_SOFT_KNEE = 2;

/** CPU mirror of the shader transfer, kept pure for deterministic tests. */
export function normalizeFireTemperature(
  temperature: number,
  softKnee = FIRE_TEMPERATURE_SOFT_KNEE,
): number {
  if (!Number.isFinite(temperature)) return 0;
  const positiveTemperature = Math.max(0, temperature);
  const safeKnee = Number.isFinite(softKnee) && softKnee > 0
    ? softKnee
    : FIRE_TEMPERATURE_SOFT_KNEE;
  return positiveTemperature / (positiveTemperature + safeKnee);
}

/**
 * Look-only cap on the hottest emission sitting on the domain floor.
 * Stored temperature is unchanged. Cold smoke and low braise stay bright.
 * Rollback in the shader: multiply the fire colour by 1.
 */
export const FIRE_FOOT_ROLLOFF_METHOD = 'hot-core-floor-band-v1' as const;
/** World height where the hot core is still fully capped. */
export const FIRE_FOOT_BAND_START = 0.04;
/**
 * World height where the hot core returns to full radiance.
 * Matches the ground-disk seed, which stays hot for about 1.7 m.
 */
export const FIRE_FOOT_BAND_END = 1.65;
/**
 * temperatureLook below this is left alone. Cold smoke sits near 0.1.
 * Visible fire is often only moderately warm, so the gate has to open
 * before the soft-knee reaches the old 0.58 core.
 */
export const FIRE_FOOT_HOT_START = 0.18;
/** temperatureLook at which the floor cap is fully applied. */
export const FIRE_FOOT_HOT_END = 0.4;
/** fireIntensity below this is left alone (braise, unlit smoke). */
export const FIRE_FOOT_INTENSITY_START = 10;
/** fireIntensity at which the floor cap is fully applied. */
export const FIRE_FOOT_INTENSITY_END = 30;
/** Radiance kept for a fully hot, intense core on the floor. */
export const FIRE_FOOT_FLOOR_GAIN = 0.08;

function unitSmoothstep(edge0: number, edge1: number, value: number): number {
  const span = edge1 - edge0;
  if (!(span > 0)) return value >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (value - edge0) / span));
  return t * t * (3 - 2 * t);
}

/**
 * CPU mirror of the emissive foot cap. Returns 1 when the sample is not a
 * hot core on the floor, including non-finite inputs (do not black out).
 */
export function fireFootEmissionGain(
  heightAboveFloor: number,
  temperatureLook: number,
  fireIntensity = 40,
): number {
  if (!Number.isFinite(heightAboveFloor) || !Number.isFinite(temperatureLook)) return 1;
  if (!Number.isFinite(fireIntensity)) return 1;
  const band = unitSmoothstep(FIRE_FOOT_BAND_START, FIRE_FOOT_BAND_END, heightAboveFloor);
  const hot = unitSmoothstep(FIRE_FOOT_HOT_START, FIRE_FOOT_HOT_END, temperatureLook);
  const fire = unitSmoothstep(
    FIRE_FOOT_INTENSITY_START,
    FIRE_FOOT_INTENSITY_END,
    fireIntensity,
  );
  const capped = FIRE_FOOT_FLOOR_GAIN + (1 - FIRE_FOOT_FLOOR_GAIN) * band;
  return 1 + (capped - 1) * hot * fire;
}

/**
 * Look-only shoulder so a cooling flame tongue stays visible.
 * Hot cores stay on temperatureLook^power. Unlit smoke (intensity under
 * the gate) stays on that curve too. Stored temperature is unchanged.
 * Rollback: treat the shoulder as 0 (FIRE_TONGUE_MEET unused).
 */
export const FIRE_TONGUE_METHOD = 'cool-tongue-shoulder-v1' as const;
/** temperatureLook below this is cold soot: no shoulder. */
export const FIRE_TONGUE_LOOK_START = 0.14;
/** temperatureLook where the shoulder is fully open. */
export const FIRE_TONGUE_LOOK_OPEN = 0.22;
/**
 * Look where the linear shoulder meets look^power for a lit fire.
 * Above this the hot core is unchanged.
 */
export const FIRE_TONGUE_MEET = 0.48;
/** fireIntensity below this gets no tongue (unlit smoke presets). */
export const FIRE_TONGUE_INTENSITY_START = 8;
/** fireIntensity at which the tongue shoulder is fully applied. */
export const FIRE_TONGUE_INTENSITY_END = 24;

/**
 * CPU mirror of the emissive fire weight. Non-finite inputs return 0
 * so a bad sample does not light the volume.
 */
export function fireTongueRadiance(
  temperatureLook: number,
  power: number,
  fireIntensity = 40,
): number {
  if (!Number.isFinite(temperatureLook) || !Number.isFinite(power) || !Number.isFinite(fireIntensity)) {
    return 0;
  }
  const look = Math.min(1, Math.max(0, temperatureLook));
  const safePower = power > 0 ? power : 1;
  const crushed = look ** safePower;
  const window = unitSmoothstep(FIRE_TONGUE_LOOK_START, FIRE_TONGUE_LOOK_OPEN, look);
  const intensity = unitSmoothstep(
    FIRE_TONGUE_INTENSITY_START,
    FIRE_TONGUE_INTENSITY_END,
    fireIntensity,
  );
  const slope = FIRE_TONGUE_MEET ** (Math.max(safePower, 1) - 1) * intensity;
  const shoulder = look * slope * window;
  return Math.max(crushed, shoulder);
}

/**
 * Look-only gap under a hot unlit plume so a column is not painted on the plate.
 * Cold smoke and any lit fire stay at full density. Stored fields are unchanged.
 * Rollback: return 1.
 */
export const SMOKE_COLUMN_GAP_METHOD = 'buoyant-smoke-floor-gap-v1' as const;
/** World height where the hot unlit plume is still held down. */
export const SMOKE_COLUMN_GAP_START = 0.05;
/** World height where that plume is back to full density. */
export const SMOKE_COLUMN_GAP_END = 0.7;
/** Density kept on the plate for a fully hot, unlit column. */
export const SMOKE_COLUMN_FLOOR_GAIN = 0.12;
/** temperatureLook below this is a cold sheet (fumée froide) and is left alone. */
export const SMOKE_COLUMN_HOT_START = 0.55;
/** temperatureLook at which the floor gap is fully applied. */
export const SMOKE_COLUMN_HOT_END = 0.72;
/** fireIntensity below this is unlit smoke. */
export const SMOKE_COLUMN_INTENSITY_START = 1;
/** fireIntensity at which the gap is gone (braise, torche, foyer). */
export const SMOKE_COLUMN_INTENSITY_END = 8;

/**
 * CPU mirror of the smoke-density floor gap. Non-finite inputs keep full
 * density so a bad sample does not punch a hole.
 */
export function smokeColumnFloorGain(
  heightAboveFloor: number,
  temperatureLook: number,
  fireIntensity = 0,
): number {
  if (!Number.isFinite(heightAboveFloor) || !Number.isFinite(temperatureLook)) return 1;
  if (!Number.isFinite(fireIntensity)) return 1;
  const band = unitSmoothstep(SMOKE_COLUMN_GAP_START, SMOKE_COLUMN_GAP_END, heightAboveFloor);
  const hot = unitSmoothstep(SMOKE_COLUMN_HOT_START, SMOKE_COLUMN_HOT_END, temperatureLook);
  const unlit = 1 - unitSmoothstep(
    SMOKE_COLUMN_INTENSITY_START,
    SMOKE_COLUMN_INTENSITY_END,
    fireIntensity,
  );
  const lifted = SMOKE_COLUMN_FLOOR_GAIN + (1 - SMOKE_COLUMN_FLOOR_GAIN) * band;
  return 1 + (lifted - 1) * hot * unlit;
}
