/** Deterministic light animation, not a combustion or temperature model. */
export const FLAME_FLICKER_METHOD = 'simulation-time-flame-light-v1' as const;
export const FLAME_FLICKER_AMPLITUDE = .18;

export function sanitizeFlickerAmount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function noiseValue(index: number, slot: number): number {
  let bits = Math.imul(index | 0, 0x45d9f3b) ^ Math.imul(slot + 1, 0x27d4eb2d);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0xffffffff * 2 - 1;
}

/** Pure: same simulated time, emitter slot and activity give the same sample. */
export function flickerGain(simulationTime: number, slot: number, activity: number) {
  const time = Number.isFinite(simulationTime) ? Math.max(0, simulationTime) : 0;
  const emitterSlot = Number.isFinite(slot) ? Math.max(0, Math.floor(slot)) : 0;
  const active = sanitizeFlickerAmount(activity);
  const phase = (emitterSlot + 1) * 2.399963229728653;
  const position = time * 3;
  const index = Math.floor(position), fraction = position - index;
  const smooth = fraction * fraction * (3 - 2 * fraction);
  const low = noiseValue(index, emitterSlot), high = noiseValue(index + 1, emitterSlot);
  const wave = .34 * Math.sin(time * Math.PI * 2 * 7.3 + phase)
    + .23 * Math.sin(time * Math.PI * 2 * 11.9 + phase * 1.7)
    + .16 * Math.sin(time * Math.PI * 2 * 17.7 + phase * 2.3)
    + .27 * (low + (high - low) * smooth);
  const signal = Math.min(1, Math.max(-1, wave)) * active;
  return { gain: 1 + FLAME_FLICKER_AMPLITUDE * signal, tint: .5 + signal * .5 };
}
