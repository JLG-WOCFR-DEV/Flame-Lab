/** Live VFX input envelope, indexed only by simulated time. */
export const FLAMETHROWER_ENVELOPE_METHOD = 'smooth-flamethrower-v1' as const;
export const FLAMETHROWER_ATTACK_SECONDS = .15;
export const FLAMETHROWER_RELEASE_SECONDS = .3;
export const FLAMETHROWER_SPARK_INTERVAL = .06;
export interface FlamethrowerGesture {
  strokeId: string;
  startedAt: number;
  startGain: number;
  releasedAt: number | null;
  releaseGain: number;
  nextSparkAt: number;
  sparkSerial: number;
}
const unit = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
const smooth = (value: number) => { const t = unit(value); return t * t * (3 - 2 * t); };
export function flamethrowerStrength(gesture: FlamethrowerGesture | null | undefined, time: number): number {
  if (!gesture) return 1;
  const now = Number.isFinite(time) ? time : gesture.startedAt;
  if (gesture.releasedAt !== null) {
    return unit(gesture.releaseGain) * (1 - smooth((now - gesture.releasedAt) / FLAMETHROWER_RELEASE_SECONDS));
  }
  return unit(gesture.startGain) + (1 - unit(gesture.startGain)) * smooth((now - gesture.startedAt) / FLAMETHROWER_ATTACK_SECONDS);
}
export function beginFlamethrowerGesture(strokeId: string, time: number, previous?: FlamethrowerGesture | null): FlamethrowerGesture {
  return { strokeId, startedAt: time, startGain: previous ? flamethrowerStrength(previous, time) : 0,
    releasedAt: null, releaseGain: 0, nextSparkAt: time + FLAMETHROWER_SPARK_INTERVAL, sparkSerial: 0 };
}
export function releaseFlamethrowerGesture(gesture: FlamethrowerGesture, time: number): FlamethrowerGesture {
  return gesture.releasedAt === null
    ? { ...gesture, releasedAt: time, releaseGain: flamethrowerStrength(gesture, time) }
    : gesture;
}
