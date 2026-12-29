/**
 * Synthesised sounds of the visual effects (CPU, deterministic, no assets):
 * one-shots for a detonation (sub thump + crack + rumble), a backdraft (rising
 * whoosh then thump), a trail catching fire (fwoomp) and a chemical powder
 * (crackle), a log landing on the others (dull knock, bark rustle), a part of the cabin
 * coming down (sub thump, a dozen knocks of wood, a breath of ash), a match (rasp, then the flare), a spark (three dry snaps), a pocket of sap (a sharp crack, its splinters, a puff of gas); loops for burning gasoline (crackle bed), steam (sizzle),
 * C216 the breath (air that sways) and the water of the can (drops that patter and plink).
 * C251 the weapon in hand: the thump of the jet that catches, the valve that shuts, the pilot that breathes.
 * Every sample is finite and within [-1, 1].
 */

export type FxSound = 'blast' | 'backdraft' | 'ignite' | 'powder' | 'log' | 'crash' | 'match' | 'spark' | 'sap' | 'jet' | 'cut';
export type FxLoop = 'trail' | 'steam' | 'breath' | 'pour' | 'pilot';
export const FX_LOOPS: readonly FxLoop[] = ['trail', 'steam', 'breath', 'pour', 'pilot'];

export const FX_SECONDS: Readonly<Record<FxSound, number>> = { blast: 1.6, backdraft: 1.3, ignite: 0.7, powder: 0.55, log: 0.45, crash: 1.5, match: 0.95, spark: 0.16, sap: 0.42, jet: 1.1, cut: 0.6 };
/** The breath and the water are longer: the ear finds the repeat of a slow sway at once. */
export const LOOP_SECONDS: Readonly<Record<FxLoop, number>> = { trail: 2, steam: 2, breath: 5, pour: 4, pilot: 4 };
/**
 * Relative loudness of each sound before the user volume. C216: set by measure against the resting fire
 * (`npm run c216:ecoute:browser`): gestures just above it, impacts well above, explosions on top.
 */
export const FX_GAIN: Readonly<Record<FxSound | FxLoop, number>> = { blast: 0.65, backdraft: 0.5, ignite: 0.36, powder: 0.6, log: 0.5, crash: 0.6, match: 0.22, spark: 0.5, sap: 0.5, trail: 0.22, steam: 0.13, breath: 0.2, pour: 0.4, jet: 0.6, cut: 0.3, pilot: 0.1 };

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

/** Crack of a pocket of sap and its splinters: when (s), pitch (Hz), loudness. */
const CRACKS: readonly [number, number, number][] = [[0.002, 980, 1], [0.031, 1720, 0.3], [0.074, 1340, 0.42], [0.138, 2100, 0.16]];
/** Snaps of a spark: when (s), loudness. */
const SNAPS: readonly [number, number][] = [[0.005, 1], [0.038, 0.6], [0.061, 0.35]];

export function synthFx(kind: FxSound, rate: number): Float32Array {
  const n = Math.ceil(rate * FX_SECONDS[kind]);
  const out = new Float32Array(n);
  const noise = random(kind === 'blast' ? 0xb1a57 : kind === 'backdraft' ? 0xbac7d : kind === 'ignite' ? 0x16417e : kind === 'log' ? 0x10611 : kind === 'crash' ? 0xc4a54 : kind === 'match' ? 0x3a7c4 : kind === 'spark' ? 0x5a4c : kind === 'sap' ? 0x5a9 : kind === 'jet' ? 0x1e7 : kind === 'cut' ? 0xc07 : 0x90d3e);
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
    } else if (kind === 'spark') {
      // Three dry snaps, ever softer, each with a short bright ring.
      for (const [at, gain] of SNAPS) { const u = t - at; if (u >= 0) v += gain * ((w - low(w, 2600)) * Math.exp(-u / 0.0035) + 0.35 * Math.sin(2 * Math.PI * 3400 * u) * Math.exp(-u / 0.008)); }
    } else if (kind === 'sap') {
      // The bark gives way: one dry crack with the short hollow ring of the log, two or three splinters, then the gas that puffs out.
      for (const [at, tone, gain] of CRACKS) {
        const u = t - at;
        if (u >= 0 && u < 0.2) v += gain * Math.min(1, u / 0.0006) * ((w - low2(w, 900)) * Math.exp(-u / 0.0045) + 0.8 * Math.sin(2 * Math.PI * tone * u) * Math.exp(-u / 0.014) + 0.45 * Math.sin(2 * Math.PI * tone * 0.37 * u) * Math.exp(-u / 0.03));
      }
      v += low(w, 2600) * 0.32 * Math.min(1, t / 0.02) * Math.exp(-t / 0.09);
    } else if (kind === 'jet') {
      // The jet catches: the liquid spits, then the cloud goes up at once, a deep push of air one feels more than one hears.
      const u = t - 0.06;
      v = (w - low2(w, 1800)) * 0.5 * Math.min(1, t / 0.004) * Math.exp(-t / 0.05);
      if (u >= 0) {
        phase += 2 * Math.PI * (34 + 44 * Math.exp(-u / 0.1)) / rate;
        v += Math.sin(phase) * Math.min(1, u / 0.012) * Math.exp(-u / 0.3) * 1.1 + low(w, 180 + 1100 * Math.exp(-u / 0.16)) * Math.min(1, u / 0.03) * Math.exp(-u / 0.32) * 2.4;
      }
    } else if (kind === 'cut') {
      // The valve shuts: a knock of metal, the last breath of the pipe, two late drips that burn.
      v = 0.7 * Math.min(1, t / 0.0008) * (Math.sin(2 * Math.PI * 1180 * t) * Math.exp(-t / 0.02) + 0.6 * Math.sin(2 * Math.PI * 2730 * t) * Math.exp(-t / 0.011) + 0.5 * Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t / 0.03))
        + (low(w, 700 + 4200 * Math.exp(-t / 0.09)) - low2(w, 220)) * Math.min(1, t / 0.01) * Math.exp(-t / 0.13) * 1.1;
      for (const at of [0.34, 0.47]) { const u = t - at; if (u >= 0) v += 0.18 * w * Math.exp(-u / 0.012); }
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

/** Drops of the can, per second: soft pats where they land, and the plinks of those that fall in a puddle. */
const DROPS = { pats: 150, plinks: 34 } as const;

/** Seamless loops: the end crossfades into the start; slow sways make whole turns, drops wrap around. */
export function synthLoop(kind: FxLoop, rate: number): Float32Array {
  const n = Math.ceil(rate * LOOP_SECONDS[kind]);
  const raw = new Float32Array(n + Math.ceil(rate * 0.1));
  const noise = random(kind === 'trail' ? 0x7a11 : kind === 'steam' ? 0x57ea : kind === 'breath' ? 0xb4ea7 : kind === 'pilot' ? 0x9170 : 0x9043);
  const low = lowPass(rate), low2 = lowPass(rate), low3 = lowPass(rate);
  let pop = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const w = noise(), turn = 2 * Math.PI * i / n;
    if (kind === 'trail') {
      // Roaring bed (low noise) with crackles: brief decaying pops.
      if (Math.abs(w) > 0.997) pop = w;
      pop *= 0.992;
      raw[i] = low(w, 500) * 1.6 + low2(pop, 3000) * 2;
    } else if (kind === 'steam') {
      // Sizzle: bright noise, flickering, with tiny ticks.
      const bright = w - low(w, 3500);
      const flicker = 0.6 + 0.4 * Math.abs(low2(noise(), 8));
      raw[i] = bright * flicker * (Math.abs(w) > 0.995 ? 3 : 1);
    } else if (kind === 'breath') {
      // Air pushed through a narrow opening: a band of noise whose pitch and strength sway, never a tone.
      const sway = 0.5 * Math.sin(turn * 3) + 0.3 * Math.sin(turn * 7 + 1.3) + 0.2 * Math.sin(turn * 13 + 4);
      const top = 1250 + 450 * sway;
      raw[i] = (low2(low(w, top), top) - low3(w, 260) * 0.5) * (0.82 + 0.18 * sway);
    } else if (kind === 'pilot') {
      // A small flame held at a jet of gas: a soft steady hiss that flutters, over a breath one hardly hears.
      const flutter = 0.72 + 0.18 * Math.sin(turn * 37 + 2 * Math.sin(turn * 3)) + 0.1 * Math.sin(turn * 61 + 1.7);
      raw[i] = (low2(low(w, 1500), 1500) - low3(w, 380)) * flutter + low3(w, 380) * 0.35 * (0.8 + 0.2 * Math.sin(turn * 5));
    } else {
      // The sheet of drops: a soft, slightly uneven rush under the pats.
      raw[i] = (low2(low(w, 5200), 5200) - low3(w, 900)) * 0.1 * (0.85 + 0.15 * Math.sin(turn * 5 + Math.sin(turn * 2)));
    }
  }
  const out = raw.slice(0, n);
  const tail = raw.length - n;
  for (let i = 0; i < tail; i += 1) { const k = i / tail; out[i] = out[i] * k + raw[n + i] * (1 - k); }
  if (kind === 'pour') {
    const chance = () => (noise() + 1) / 2;
    const drop = (count: number, seconds: number, wave: (u: number, pitch: number) => number) => {
      for (let d = 0; d < count; d += 1) {
        const from = Math.floor(chance() * n), pitch = chance(), gain = 0.2 + 0.8 * chance() ** 3;
        for (let i = 0; i < rate * seconds; i += 1) out[(from + i) % n] += gain * wave(i / rate, pitch);
      }
    };
    drop(DROPS.pats * LOOP_SECONDS.pour, 0.02, (u, pitch) => 0.5 * Math.sin(2 * Math.PI * (260 + 700 * pitch) * u) * Math.min(1, u / 0.0008) * Math.exp(-u / 0.0035));
    // A drop that closes on its bubble: the tone rises a little as it dies.
    drop(DROPS.plinks * LOOP_SECONDS.pour, 0.05, (u, pitch) => 0.3 * Math.sin(2 * Math.PI * (900 + 1900 * pitch) * (1 + 4 * u) * u) * Math.min(1, u / 0.001) * Math.exp(-u / 0.009));
  }
  return normalise(out, 0.8);
}

/** Below `KNEE` the output is untouched; above, it bends towards 1 and never passes it. */
export const KNEE = 0.7;
/** Largest sum of sounds the curve takes in; more would be clipped, already bent flat there. */
export const LIMIT_REACH = 4;
/** C216: the curve of the common output, for a wave shaper fed with the sound divided by `LIMIT_REACH`. */
export function limiterCurve(points = 4097): Float32Array {
  return Float32Array.from({ length: points }, (_, i) => {
    const x = (2 * i / (points - 1) - 1) * LIMIT_REACH, a = Math.abs(x);
    return Math.sign(x) * (a <= KNEE ? a : KNEE + (1 - KNEE) * 0.95 * Math.tanh((a - KNEE) / (1 - KNEE)));
  });
}
