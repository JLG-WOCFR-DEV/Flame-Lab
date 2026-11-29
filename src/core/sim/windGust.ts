export interface WindGust {
  spread?: number; // maximum angular deviation in degrees
  variation?: number; // maximum reduction of the peak, in percent
  durationVariation?: number; // deviation from the nominal active duration, percent
  gapVariation?: number; // deviation from the nominal calm duration, percent
  frequency: number; // pulses per simulated minute
  peak: [number, number, number]; // additional acceleration at the crest
}

// Sample by pulse index so pausing, replaying or changing frame rate keeps the same wind.
function sample(index: number, salt: number): number {
  let bits = Math.imul(index ^ salt, 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000;
}

function pulsePeak(gust: WindGust, index: number): [number, number, number] {
  const [x, y, z] = gust.peak;
  const scale = 1 - (gust.variation ?? 0) / 100 * sample(index, 17939);
  if (!gust.spread) return [x * scale, y * scale, z * scale];

  // Sample a cone around the requested 3D direction, including vertical winds.
  const magnitude = Math.hypot(x, y, z);
  const horizontal = Math.hypot(x, z);
  const ux = horizontal ? -z / horizontal : 1;
  const uz = horizontal ? x / horizontal : 0;
  const cos = 1 - sample(index, 42131) * (1 - Math.cos(gust.spread * Math.PI / 180));
  const azimuth = sample(index, 87121) * 2 * Math.PI;
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const u = sin * Math.cos(azimuth) * magnitude;
  const v = sin * Math.sin(azimuth);
  return [
    scale * (x * cos + ux * u + y * uz * v),
    scale * (y * cos + (z * ux - x * uz) * v),
    scale * (z * cos + uz * u - y * ux * v),
  ];
}

export function windAtTime(base: [number, number, number], gust: WindGust | undefined, seconds: number): [number, number, number] {
  if (!gust) return base;
  let phase = seconds * gust.frequency / 60;
  let index = Math.floor(phase);
  if (gust.durationVariation || gust.gapVariation) {
    // Two pulses per block. Complementary durations keep the mean frequency exact
    // and allow constant-time lookup even when seeking far into a recording.
    const pair = Math.floor(phase / 2);
    let elapsed = phase - 2 * pair;
    let duration = 0.5 + (sample(pair, 56911) - 0.5) * (gust.durationVariation ?? 0) / 100;
    const gap = 0.5 + (sample(pair, 39119) - 0.5) * (gust.gapVariation ?? 0) / 100;
    index = 2 * pair;
    if (elapsed >= duration + gap) {
      elapsed -= duration + gap;
      duration = 1 - duration;
      index++;
    }
    if (elapsed >= duration) return base;
    phase = elapsed / duration;
  }
  const pulse = (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) ** 3;
  const peak = gust.spread || gust.variation ? pulsePeak(gust, index) : gust.peak;
  return [base[0] + peak[0] * pulse, base[1] + peak[1] * pulse, base[2] + peak[2] * pulse];
}
