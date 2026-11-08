/**
 * C62 opening of the `festival` recipe: six flames lit one by one on the beat,
 * a gust from the left, then a cut to black. Visual only.
 */
import type { ShowFlameCue, ShowScore } from './score.ts';

const FLAME_COUNT = 6;
const FLAME_SPAN = 2.5;
const HELD_UNTIL = 14;

function flame(index: number): ShowFlameCue {
  const x = FLAME_SPAN * (index / (FLAME_COUNT - 1) - 0.5);
  return {
    effect: 'flame', voice: `flamme-${index + 1}`, beat: index, beats: HELD_UNTIL - index,
    at: [x, 0.06, 0], radius: 0.11, softness: 0.05, fuelRate: 22, heat: 0.9,
    speed: 1.6, velocityResponse: 10, flicker: 0.45, attack: 0.1, release: 0.1,
  };
}

export const FESTIVAL_SCORE: ShowScore = {
  version: 1,
  bpm: 90,
  beatsPerBar: 4,
  beats: 18,
  tableaux: [{ id: 'ouverture', label: 'Ouverture', beat: 0 }],
  cues: [
    ...Array.from({ length: FLAME_COUNT }, (_, index) => flame(index)),
    {
      effect: 'gust', voice: 'rafale', beat: 10, beats: 3, at: [-1.2, 0.8, 0], radius: 0.9, softness: 0.4,
      direction: [1, 0.15, 0], strength: 2.5, attack: 0.4, release: 0.4,
    },
    {
      effect: 'cut', voice: 'coupure', beat: 14, beats: 3, at: [0, 1.5, 0], halfExtents: [1.8, 1.5, 1.2], softness: 0.05,
      strength: 14, attack: 0.05, release: 0.2,
    },
  ],
};
