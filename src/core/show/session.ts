/**
 * C62 show player. sample(step) is a pure function of the score and the whole
 * simulated step: same step, same brushes. No clock, no accumulated time, no
 * allocation per step; the result is a borrowed view, invalidated by the next
 * call, like ToolSession.updateReused. All effects are visual.
 *
 * C63: moving effects write their positions from closed forms of the step
 * into slots that own their vectors, so a step never allocates and never
 * touches the score data.
 */
import { MAX_BRUSHES, createBrush, type FlameBrush } from '../sim/emitters.ts';
import {
  PLANE_AXES, SHOW_DEFAULT_ATTACK, SHOW_DEFAULT_RELEASE, beatSeconds, cueBrushCount, cueLead, cueSteps, scoreSteps,
  validateScore, type ShowBolasCue, type ShowCue, type ShowDomain, type ShowLanceCue, type ShowScore,
} from './score.ts';

type MutableVec3 = [number, number, number];
type MutableBrush = { -readonly [K in keyof FlameBrush]: FlameBrush[K] } & { a: MutableVec3; b: MutableVec3; direction: MutableVec3 };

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
  readonly slots: number;
  /** Brush templates: scalars, kind, shape and fixed vectors. */
  readonly brushes: readonly FlameBrush[];
  /** Writes the moving parts of slot `index` at `step`; absent for fixed effects. */
  readonly move?: (step: number, index: number, brush: MutableBrush) => void;
}

const TAU = 2 * Math.PI;

function cueBrushes(cue: ShowCue): FlameBrush[] {
  switch (cue.effect) {
    case 'flame':
      return [createBrush(cue.voice, {
        kind: 'fuel', shape: 'sphere', a: cue.at, radius: cue.radius, softness: cue.softness, fuelRate: cue.fuelRate,
        heat: cue.heat, speed: cue.speed ?? 0, velocityResponse: cue.velocityResponse ?? 0, flicker: cue.flicker ?? 0,
      })];
    case 'gust':
      return [createBrush(cue.voice, {
        kind: 'force', shape: 'sphere', a: cue.at, radius: cue.radius, softness: cue.softness,
        direction: cue.direction, strength: cue.strength, fuelRate: 0, heat: 0, flicker: 0,
      })];
    case 'cut':
      return [createBrush(cue.voice, {
        kind: 'quench', shape: 'box', a: cue.at, b: cue.halfExtents, radius: 0, softness: cue.softness,
        strength: cue.strength, fuelRate: 0, heat: 0, flicker: 0,
      })];
    case 'bolas':
      return ['a', 'b'].map((head) => createBrush(`${cue.voice}-${head}`, {
        kind: 'fuel', shape: cue.swept === false ? 'sphere' : 'capsule', a: cue.at, b: cue.at, radius: cue.radius,
        softness: cue.softness, fuelRate: cue.fuelRate, heat: cue.heat, speed: 0,
        velocityResponse: cue.velocityResponse ?? 0, flicker: cue.flicker ?? 0,
      }));
    case 'lance':
      return [createBrush(cue.voice, {
        kind: 'fuel', shape: 'capsule', a: cue.at, b: cue.at, radius: cue.radius, softness: cue.softness,
        fuelRate: cue.fuelRate, heat: cue.heat, speed: cue.speed, velocityResponse: cue.velocityResponse,
        direction: cue.direction, flicker: cue.flicker ?? 0,
      })];
  }
}

/**
 * Bolas angle in turns, `seconds` after its start. Spin ramps linearly over the
 * held part (`hold` seconds), then stays at the final spin.
 */
export function bolasTurns(cue: ShowBolasCue, seconds: number, hold: number): number {
  const from = cue.turns, to = cue.turnsEnd ?? cue.turns, phase = cue.phase ?? 0;
  if (seconds <= hold) return phase + from * seconds + (to - from) * seconds * seconds / (2 * hold);
  return phase + (from + to) * hold / 2 + to * (seconds - hold);
}

/** Spin, turns per second, `seconds` after the start. */
export function bolasSpin(cue: ShowBolasCue, seconds: number, hold: number): number {
  const from = cue.turns, to = cue.turnsEnd ?? cue.turns;
  return seconds <= hold ? from + (to - from) * seconds / hold : to;
}

function setHead(out: MutableVec3, cue: ShowBolasCue, turns: number, sign: number): void {
  const [u, v] = PLANE_AXES[cue.plane];
  const c = Math.cos(TAU * turns) * cue.reach * sign, s = Math.sin(TAU * turns) * cue.reach * sign;
  for (let axis = 0; axis < 3; axis += 1) out[axis] = cue.at[axis] + c * u[axis] + s * v[axis];
}

function bolasMove(cue: ShowBolasCue, start: number, holdEnd: number, dt: number) {
  const hold = (holdEnd - start) * dt;
  const [u, v] = PLANE_AXES[cue.plane];
  return (step: number, index: number, brush: MutableBrush) => {
    const seconds = (step - start) * dt;
    const sign = index === 0 ? 1 : -1;
    const turns = bolasTurns(cue, seconds, hold);
    // Swept head: capsule from the previous step's position to this one.
    setHead(brush.a, cue, cue.swept === false ? turns : bolasTurns(cue, Math.max(0, seconds - dt), hold), sign);
    setHead(brush.b, cue, turns, sign);
    const spin = bolasSpin(cue, seconds, hold);
    const c = Math.cos(TAU * turns), s = Math.sin(TAU * turns), way = (spin < 0 ? -1 : 1) * sign;
    for (let axis = 0; axis < 3; axis += 1) brush.direction[axis] = way * (-s * u[axis] + c * v[axis]);
    brush.speed = (cue.follow ?? 0) * Math.abs(TAU * spin * cue.reach);
  };
}

/** Lance aim angle in radians about world z, `seconds` after its start. */
export function lanceAngle(cue: ShowLanceCue, seconds: number, beat: number): number {
  const sweep = cue.sweep ?? 0;
  if (sweep === 0) return 0;
  return sweep * Math.PI / 180 * Math.sin(TAU * ((cue.sweepPhase ?? 0) + seconds / ((cue.sweepBeats ?? 1) * beat)));
}

function lanceMove(cue: ShowLanceCue, start: number, dt: number, beat: number) {
  const [dx, dy, dz] = cue.direction;
  const norm = Math.hypot(dx, dy, dz);
  return (step: number, _index: number, brush: MutableBrush) => {
    const angle = lanceAngle(cue, (step - start) * dt, beat);
    const c = Math.cos(angle), s = Math.sin(angle);
    brush.direction[0] = (c * dx - s * dy) / norm;
    brush.direction[1] = (s * dx + c * dy) / norm;
    brush.direction[2] = dz / norm;
    for (let axis = 0; axis < 3; axis += 1) {
      brush.a[axis] = cue.at[axis];
      brush.b[axis] = cue.at[axis] + cue.length * brush.direction[axis];
    }
  };
}

/** Copies a template into a slot, keeping the slot's own vectors. */
function copyInto(target: MutableBrush, source: FlameBrush): void {
  const { a, b, direction } = target;
  Object.assign(target, source);
  for (let axis = 0; axis < 3; axis += 1) {
    a[axis] = source.a[axis];
    b[axis] = source.b[axis];
    direction[axis] = source.direction[axis];
  }
  target.a = a;
  target.b = b;
  target.direction = direction;
}

/** Throws before any use on an invalid score. `room`: free brush slots. */
export function createShowSession(score: ShowScore, domain: ShowDomain, room: number, dt: number): ShowSession {
  validateScore(score, domain, room, dt);
  const beat = beatSeconds(score.bpm);
  const cues: readonly CompiledCue[] = score.cues.map((cue) => {
    const steps = cueSteps(cue, score.bpm, dt, cueLead(cue, score));
    return {
      ...steps,
      attackSteps: Math.round((cue.attack ?? SHOW_DEFAULT_ATTACK) / dt),
      releaseSteps: Math.round((cue.release ?? SHOW_DEFAULT_RELEASE) / dt),
      slots: cueBrushCount(cue),
      brushes: cueBrushes(cue),
      move: cue.effect === 'bolas' ? bolasMove(cue, steps.start, steps.holdEnd, dt)
        : cue.effect === 'lance' ? lanceMove(cue, steps.start, dt, beat) : undefined,
    };
  });
  const totalSteps = scoreSteps(score, dt);
  const stepsPerBeat = beat / dt;
  const pool: MutableBrush[] = Array.from({ length: MAX_BRUSHES }, () => {
    const brush = { ...cues[0].brushes[0] } as MutableBrush;
    brush.a = [0, 0, 0];
    brush.b = [0, 0, 0];
    brush.direction = [0, 1, 0];
    return brush;
  });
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
        for (let slot = 0; slot < cue.slots; slot += 1) {
          const template = cue.brushes[slot];
          const brush = pool[out.length];
          copyInto(brush, template);
          cue.move?.(step, slot, brush);
          brush.fuelRate = template.fuelRate * gain;
          brush.heat = template.heat * gain;
          brush.strength = template.strength * gain;
          out.push(brush);
        }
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
