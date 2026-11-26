/**
 * Score of the `festival` recipe. Visual only.
 *
 * C62 opening: six flames lit one by one on the beat, a gust from the left,
 * then a cut to black; one beat of count-in since C63 leads. C63 adds two tableaux:
 *   - Bolas: two bolas in mirror, crossing by phase offset, then speeding up
 *     over four bars; cut to black.
 *   - Lances: two jets from the floor, alternating left and right on the beat
 *     while they sweep, then a fan in counterphase; cut to black.
 * Effect parameters are exported so the delay probes play the same effects.
 */
import { SHOW_LEADS, type ShowBolasCue, type ShowCutCue, type ShowFlameCue, type ShowLanceCue, type ShowScore } from './score.ts';

type Patch<T> = Omit<T, 'effect' | 'voice' | 'beat' | 'beats'>;

const FLAME_COUNT = 6;
const FLAME_SPAN = 2.5;

/** Opening flame, C62 values. */
export const FESTIVAL_FLAME: Patch<ShowFlameCue> = {
  at: [0, 0.06, 0], radius: 0.11, softness: 0.05, fuelRate: 22, heat: 0.9,
  speed: 1.6, velocityResponse: 10, flicker: 0.45, attack: 0.1, release: 0.1,
};

/** Bolas head and arm; hub, spin and phase come with each figure. */
export const FESTIVAL_BOLAS: Omit<Patch<ShowBolasCue>, 'at' | 'turns'> = {
  plane: 'xy', reach: 0.45, radius: 0.07, softness: 0.04, fuelRate: 30, heat: 0.9, flicker: 0.3,
  follow: 0.3, velocityResponse: 8, attack: 0.15, release: 0.3,
};

/**
 * Lance nozzle: the Lance recipe nozzle (radius, edge, rate, heat, speed,
 * response, flicker, length), aimed from the floor. Checked against the recipe
 * in scripts/test-core-show.mjs.
 */
export const FESTIVAL_LANCE: Omit<Patch<ShowLanceCue>, 'at' | 'direction'> = {
  length: Math.hypot(0.13, 0.02), radius: 0.085, softness: 0.04, fuelRate: 24, heat: 0.9,
  speed: 5, velocityResponse: 40, flicker: 0.45, attack: 0.05, release: 0.1,
};

/** Cut to black over the whole stage, C62 values. */
export const FESTIVAL_CUT: Patch<ShowCutCue> = {
  at: [0, 1.5, 0], halfExtents: [1.8, 1.5, 1.2], softness: 0.05, strength: 14, attack: 0.05, release: 0.2,
};

const cut = (voice: string, beat: number): ShowCutCue => ({ effect: 'cut', voice, beat, beats: 3, ...FESTIVAL_CUT });

/** A voice released on a cut darkens with it: the cut's lead, measured together (journal C63). */
const ON_CUT = { fall: SHOW_LEADS.cut.rise };

// --- Opening (C62) -------------------------------------------------------------

// C63: one beat of count-in, so the first flame can be commanded its lead early.
const OPENING = 1;
const HELD_UNTIL = OPENING + 14;

function flame(index: number): ShowFlameCue {
  const x = FLAME_SPAN * (index / (FLAME_COUNT - 1) - 0.5);
  return {
    effect: 'flame', voice: `flamme-${index + 1}`, beat: OPENING + index, beats: HELD_UNTIL - OPENING - index,
    ...FESTIVAL_FLAME, at: [x, 0.06, 0], lead: ON_CUT,
  };
}

const opening = [
  ...Array.from({ length: FLAME_COUNT }, (_, index) => flame(index)),
  {
    effect: 'gust', voice: 'rafale', beat: OPENING + 10, beats: 3, at: [-1.2, 0.8, 0], radius: 0.9, softness: 0.4,
    direction: [1, 0.15, 0], strength: 2.5, attack: 0.4, release: 0.4,
  } as const,
  cut('coupure-ouverture', HELD_UNTIL),
];

// --- Bolas (C63) -----------------------------------------------------------------

const BOLAS = 20;
const HUB_Y = 1.2;

function bolas(voice: string, beat: number, beats: number, x: number, patch: Pick<ShowBolasCue, 'turns'> & Partial<ShowBolasCue>): ShowBolasCue {
  return { effect: 'bolas', voice, beat, beats, ...FESTIVAL_BOLAS, at: [x, HUB_Y, 0], ...patch };
}

/** Mirror about x = 0: opposite spin, reflected phase (θ → π − θ). */
function mirror(voice: string, beat: number, beats: number, spread: number, turns: number, turnsEnd = turns): ShowBolasCue[] {
  return [
    bolas(`${voice}-g`, beat, beats, -spread, { turns, turnsEnd, phase: 0 }),
    bolas(`${voice}-d`, beat, beats, spread, { turns: -turns, turnsEnd: -turnsEnd, phase: 0.5 }),
  ];
}

const bolasTableau = [
  // Mirror, two bars.
  ...mirror('miroir', BOLAS, 8, 0.85, 1),
  // Crossing: overlapping circles, same spin, heads a quarter turn apart.
  bolas('croise-g', BOLAS + 9, 8, -0.4, { turns: 1, phase: 0 }),
  bolas('croise-d', BOLAS + 9, 8, 0.4, { turns: 1, phase: 0.25 }),
  // Speeding up over four bars.
  ...mirror('vitesse', BOLAS + 18, 16, 0.85, 0.75, 2.25).map((cue) => ({ ...cue, lead: ON_CUT })),
  cut('coupure-bolas', BOLAS + 34),
];

// --- Lances (C63) ----------------------------------------------------------------

const LANCES = 60;
const NOZZLE_X = 1.2;
const NOZZLE_Y = 0.08;

function lance(side: -1 | 1, voice: string, beat: number, beats: number, patch: Partial<ShowLanceCue> = {}): ShowLanceCue {
  return {
    effect: 'lance', voice, beat, beats, ...FESTIVAL_LANCE,
    at: [side * NOZZLE_X, NOZZLE_Y, 0], direction: [-side * 0.25, 1, 0], ...patch,
  };
}

const lancesTableau = [
  // Left and right on every beat for four bars, each jet sweeping 15° each side.
  ...Array.from({ length: 16 }, (_, index) => {
    const side = index % 2 === 0 ? -1 : 1;
    return lance(side, side < 0 ? 'lance-g' : 'lance-d', LANCES + index, 0.5, { sweep: 15, sweepBeats: 2 });
  }),
  // Fan: both jets for two bars, mirrored sweep.
  lance(-1, 'eventail-g', LANCES + 16, 8, { sweep: 25, sweepBeats: 4, sweepPhase: 0, lead: ON_CUT }),
  lance(1, 'eventail-d', LANCES + 16, 8, { sweep: 25, sweepBeats: 4, sweepPhase: 0.5, lead: ON_CUT }),
  cut('coupure-lances', LANCES + 24),
];

export const FESTIVAL_SCORE: ShowScore = {
  version: 1,
  bpm: 90,
  beatsPerBar: 4,
  beats: LANCES + 28,
  tableaux: [
    { id: 'ouverture', label: 'Ouverture', beat: 0 },
    { id: 'bolas', label: 'Bolas', beat: BOLAS },
    { id: 'lances', label: 'Lances', beat: LANCES },
  ],
  cues: [...opening, ...bolasTableau, ...lancesTableau],
};
