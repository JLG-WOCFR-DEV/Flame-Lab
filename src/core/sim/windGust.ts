export interface WindGust {
  frequency: number; // pulses per simulated minute
  peak: [number, number, number]; // additional acceleration at the crest
}

export function windAtTime(base: [number, number, number], gust: WindGust | undefined, seconds: number): [number, number, number] {
  if (!gust) return base;
  const phase = seconds * gust.frequency / 60;
  const pulse = (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) ** 3;
  return [base[0] + gust.peak[0] * pulse, base[1] + gust.peak[1] * pulse, base[2] + gust.peak[2] * pulse];
}
