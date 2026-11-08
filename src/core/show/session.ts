/**
 * C62 show player. sample(step) is a pure function of the score and the whole
 * simulated step: same step, same brushes. No clock, no accumulated time, no
 * allocation per step; the result is a borrowed view, invalidated by the next
 * call, like ToolSession.updateReused. All effects are visual.
 */
import { MAX_BRUSHES, createBrush, type FlameBrush } from '../sim/emitters.ts';
import {
  SHOW_DEFAULT_ATTACK, SHOW_DEFAULT_RELEASE, beatSeconds, cueSteps, scoreSteps, validateScore,
  type ShowCue, type ShowDomain, type ShowScore,
} from './score.ts';

type MutableBrush = { -readonly [K in keyof FlameBrush]: FlameBrush[K] };

export interface ShowPosition {
  step: number;
  beat: number;
  /** Id of the current tableau. */
  tableau: string;
  ended: boolean;
}

export interface ShowSession {
  /** First step after the score: no brush from there on. */
  readonly totalSteps: number;
  /** Borrowed read-only view; invalidated by the next sample. */
  sample(step: number): readonly FlameBrush[];
  /** Writes into `out`, so a frame can read it without allocating. */
  locate(step: number, out: ShowPosition): ShowPosition;
}

interface CompiledCue {
  readonly start: number;
  readonly holdEnd: number;
  readonly stop: number;
  readonly attackSteps: number;
  readonly releaseSteps: number;
  readonly brush: FlameBrush;
}

function cueBrush(cue: ShowCue): FlameBrush {
  switch (cue.effect) {
    case 'flame':
      return createBrush(cue.voice, {
        kind: 'fuel', shape: 'sphere', a: cue.at, radius: cue.radius, softness: cue.softness, fuelRate: cue.fuelRate,
        heat: cue.heat, speed: cue.speed ?? 0, velocityResponse: cue.velocityResponse ?? 0, flicker: cue.flicker ?? 0,
      });
    case 'gust':
      return createBrush(cue.voice, {
        kind: 'force', shape: 'sphere', a: cue.at, radius: cue.radius, softness: cue.softness,
        direction: cue.direction, strength: cue.strength, fuelRate: 0, heat: 0, flicker: 0,
      });
    case 'cut':
      return createBrush(cue.voice, {
        kind: 'quench', shape: 'box', a: cue.at, b: cue.halfExtents, radius: 0, softness: cue.softness,
        strength: cue.strength, fuelRate: 0, heat: 0, flicker: 0,
      });
  }
}

/** Throws before any use on an invalid score. `room`: free brush slots. */
export function createShowSession(score: ShowScore, domain: ShowDomain, room: number, dt: number): ShowSession {
  validateScore(score, domain, room, dt);
  const cues: readonly CompiledCue[] = score.cues.map((cue) => ({
    ...cueSteps(cue, score.bpm, dt),
    attackSteps: Math.round((cue.attack ?? SHOW_DEFAULT_ATTACK) / dt),
    releaseSteps: Math.round((cue.release ?? SHOW_DEFAULT_RELEASE) / dt),
    brush: cueBrush(cue),
  }));
  const totalSteps = scoreSteps(score, dt);
  const stepsPerBeat = beatSeconds(score.bpm) / dt;
  const pool: MutableBrush[] = Array.from({ length: MAX_BRUSHES }, () => ({ ...cues[0].brush }));
  const out: FlameBrush[] = [];
  const checkStep = (step: number) => {
    if (!Number.isInteger(step) || step < 0) throw new RangeError('Pas de partition entier et positif ou nul requis.');
  };

  return {
    totalSteps,
    sample(step) {
      checkStep(step);
      out.length = 0;
      for (let index = 0; index < cues.length; index += 1) {
        const cue = cues[index];
        if (step < cue.start || step >= cue.stop) continue;
        const rise = cue.attackSteps > 0 ? Math.min(1, (step + 1 - cue.start) / cue.attackSteps) : 1;
        const fall = step < cue.holdEnd ? 1 : (cue.stop - step) / cue.releaseSteps;
        const gain = Math.min(rise, fall);
        const brush = pool[out.length];
        Object.assign(brush, cue.brush);
        brush.fuelRate = cue.brush.fuelRate * gain;
        brush.heat = cue.brush.heat * gain;
        brush.strength = cue.brush.strength * gain;
        out.push(brush);
      }
      return out;
    },
    locate(step, position) {
      checkStep(step);
      position.step = step;
      position.beat = step / stepsPerBeat;
      position.ended = step >= totalSteps;
      for (let index = score.tableaux.length - 1; index >= 0; index -= 1) {
        if (score.tableaux[index].beat <= position.beat) {
          position.tableau = score.tableaux[index].id;
          break;
        }
      }
      return position;
    },
  };
}
