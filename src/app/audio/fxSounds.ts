/**
 * Synthesised sounds of the visual effects (CPU, deterministic, no assets):
 * one-shots for a detonation (sub thump + crack + rumble), a backdraft (rising
 * whoosh then thump), a trail catching fire (fwoomp) and a chemical powder
 * (crackle), a log landing on the others (dull knock, bark rustle), a part of the cabin
 * coming down (sub thump, a dozen knocks of wood, a breath of ash), a match (rasp, then the flare); loops for burning gasoline (crackle bed) and steam (sizzle).
 * Every sample is finite and within [-1, 1].
 */

export type FxSound = 'blast' | 'backdraft' | 'ignite' | 'powder' | 'log' | 'crash' | 'match';
export type FxLoop = 'trail' | 'steam';

export const FX_SECONDS: Readonly<Record<FxSound, number>> = { blast: 1.6, backdraft: 1.3, ignite: 0.7, powder: 0.55, log: 0.45, crash: 1.5, match: 0.95 };
export const LOOP_SECONDS = 2;
/** Relative loudness of each sound before the user volume. */
export const FX_GAIN: Readonly<Record<FxSound | FxLoop, number>> = { blast: 0.5, backdraft: 0.45, ignite: 0.32, powder: 0.28, log: 0.34, crash: 0.5, match: 0.26, trail: 0.22, steam: 0.12 };

function random(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296 * 2 - 1; };
}

/** One-pole low-pass at a cutoff that may vary with time (Hz). */
function lowPass(rate: number) {
  let y = 0;
  return (x: number, cutoff: number) => { const a = 1 - Math.exp(-2 * Math.PI * Math.max(10, cutoff) / rate); y += a * (x - y); return y; };
}

function normalise(data: Float32Array, peak = 0.95): Float32Array {
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  const k = max > 0 ? peak / max : 0;
  for (let i = 0; i < data.length; i += 1) data[i] = Number.isFinite(data[i]) ? data[i] * k : 0;
  return data;
}

/** Knocks of the logs of a fall: when (s), pitch (Hz), loudness. */
const KNOCKS = Array.from({ length: 13 }, (_, i): [number, number, number] => {
  const spread = Math.sin(i * 12.9898) * 43758.5453, r = spread - Math.floor(spread);
  return [0.85 * (i / 12) ** 1.5 + 0.03 * r, 105 + 170 * r, 0.75 * Math.exp(-i / 5) + 0.08];
});

export function synthFx(kind: FxSound, rate: number): Float32Array {
  const n = Math.ceil(rate * FX_SECONDS[kind]);
  const out = new Float32Array(n);
  const noise = random(kind === 'blast' ? 0xb1a57 : kind === 'backdraft' ? 0xbac7d : kind === 'ignite' ? 0x16417e : kind === 'log' ? 0x10611 : kind === 'crash' ? 0xc4a54 : kind === 'match' ? 0x3a7c4 : 0x90d3e);
  const low = lowPass(rate), low2 = lowPass(rate);
  let phase = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
    const w = noise();
    let v = 0;
    if (kind === 'blast') {
      // Sub sweep 80 → 28 Hz, a sharp crack, then a rumbling tail.
      phase += 2 * Math.PI * (28 + 52 * Math.exp(-t / 0.18)) / rate;
      v = Math.sin(phase) * Math.min(1, t / 0.004) * Math.exp(-t / 0.42) * 1.1
        + w * Math.exp(-t / 0.03) * 0.8
        + low(w, 260) * Math.min(1, t / 0.02) * Math.exp(-t / 0.55) * 2.2;
    } else if (kind === 'backdraft') {
      // Air rushing in (rising cutoff and swell), then the flare's thump at 0.5 s.
      const rise = Math.min(1, t / 0.5);
      const swell = t < 0.5 ? rise * rise : Math.exp(-(t - 0.5) / 0.3);
      v = low(w, 150 + 2400 * rise * (t < 0.5 ? 1 : Math.exp(-(t - 0.5) / 0.25))) * swell * 2.4;
      if (t >= 0.5) { const u = t - 0.5; phase += 2 * Math.PI * (32 + 40 * Math.exp(-u / 0.12)) / rate; v += Math.sin(phase) * Math.min(1, u / 0.005) * Math.exp(-u / 0.3) * 0.9; }
    } else if (kind === 'ignite') {
      // « Fwoomp »: a quick low swell of filtered noise with a soft body.
      phase += 2 * Math.PI * 62 / rate;
      const env = Math.min(1, t / 0.05) * Math.exp(-t / 0.22);
      v = (low(w, 300 + 1500 * Math.min(1, t / 0.12)) * 2 + Math.sin(phase) * 0.35) * env;
    } else if (kind === 'log') {
      // Wood on wood: two damped low modes, a second softer contact, a short rustle of bark.
      const knock = (u: number, gain: number) => (u < 0 ? 0 : gain * Math.min(1, u / 0.002)
        * (Math.sin(2 * Math.PI * 142 * u) * Math.exp(-u / 0.05) + 0.6 * Math.sin(2 * Math.PI * 318 * u) * Math.exp(-u / 0.022)));
      v = knock(t, 1) + knock(t - 0.11, 0.45) + (low(w, 1800) - low2(w, 350)) * 0.5 * Math.exp(-t / 0.07);
    } else if (kind === 'crash') {
      // The roof lands: one heavy thump, then logs that knock on each other ever more softly, and the ash that settles.
      phase += 2 * Math.PI * (34 + 40 * Math.exp(-t / 0.07)) / rate;
      v = Math.sin(phase) * Math.min(1, t / 0.003) * Math.exp(-t / 0.2) * 1.1 + (low(w, 900) - low2(w, 140)) * Math.min(1, t / 0.05) * Math.exp(-t / 0.4) * 0.9;
      for (const [at, tone, gain] of KNOCKS) {
        const u = t - at;
        if (u >= 0 && u < 0.3) v += gain * Math.min(1, u / 0.0015) * (Math.sin(2 * Math.PI * tone * u) * Math.exp(-u / 0.035) + 0.5 * Math.sin(2 * Math.PI * tone * 2.31 * u) * Math.exp(-u / 0.014));
      }
    } else if (kind === 'match') {
      // The head rasps on the box for a fifth of a second, in fast grains, then flares: a bright hiss that softens.
      const rasp = t < 0.2 ? (0.45 + 0.55 * Math.abs(Math.sin(2 * Math.PI * 46 * t))) * Math.min(1, t / 0.02) * (0.5 + 2.5 * t) : 0;
      const u = t - 0.17, flare = u > 0 ? Math.min(1, u / 0.03) * Math.exp(-u / 0.17) : 0;
      v = (w - low(w, 1900)) * rasp * 0.8 + low2(w, 5200 * Math.exp(-Math.max(0, u) / 0.3) + 500) * flare * 1.9;
    } else {
      // Powder: sparse bright crackles over a soft hiss.
      const crackle = Math.abs(w) > 0.985 ? w * 3 : 0;
      v = (low2(crackle, 4000) * 3 + (w - low(w, 2500)) * 0.25) * Math.min(1, t / 0.01) * Math.exp(-t / 0.2);
    }
    out[i] = v;
  }
  // Short fade at both ends: no click.
  const fade = Math.min(n, Math.ceil(rate * 0.004));
  for (let i = 0; i < fade; i += 1) { out[i] *= i / fade; out[n - 1 - i] *= i / fade; }
  return normalise(out);
}

/** Seamless loops: the end crossfades into the start. */
export function synthLoop(kind: FxLoop, rate: number): Float32Array {
  const n = Math.ceil(rate * LOOP_SECONDS);
  const raw = new Float32Array(n + Math.ceil(rate * 0.1));
  const noise = random(kind === 'trail' ? 0x7a11 : 0x57ea);
  const low = lowPass(rate), low2 = lowPass(rate);
  let pop = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const w = noise();
    if (kind === 'trail') {
      // Roaring bed (low noise) with crackles: brief decaying pops.
      if (Math.abs(w) > 0.997) pop = w;
      pop *= 0.992;
      raw[i] = low(w, 500) * 1.6 + low2(pop, 3000) * 2;
    } else {
      // Sizzle: bright noise, flickering, with tiny ticks.
      const bright = w - low(w, 3500);
      const flicker = 0.6 + 0.4 * Math.abs(low2(noise(), 8));
      raw[i] = bright * flicker * (Math.abs(w) > 0.995 ? 3 : 1);
    }
  }
  const out = raw.slice(0, n);
  const tail = raw.length - n;
  for (let i = 0; i < tail; i += 1) { const k = i / tail; out[i] = out[i] * k + raw[n + i] * (1 - k); }
  return normalise(out, 0.8);
}
