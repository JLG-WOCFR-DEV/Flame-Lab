/**
 * C67 spell player. cast(id, aim, step, room) places a spell from the grimoire
 * at the given simulated step; sample(step) returns the brushes of the active
 * spells at that step: a pure function of the steps since each cast, with no
 * clock and no allocation (a borrowed view over owned slots, invalidated by
 * the next call, like ShowSession.sample). All effects are visual.
 *
 * Rules: two active spells at most; one cooldown per spell; a spell takes the
 * slots the recipe and its score leave (`room`, given by the caller for the
 * spell's whole life) minus those of the spells still active. Not enough room
 * refuses the cast with a message: never a silent truncation.
 */
import { MAX_BRUSHES, DEFAULT_BRUSH, type FlameBrush } from '../sim/emitters.ts';
import { cueBrushCount, cueLead, cueSteps, scoreSteps, type ShowScore } from '../show/score.ts';
import {
  SPELLS, SpellAimError, compileSpell, spellInfo, type CompiledSpell, type MutableBrush, type SpellAim, type SpellId, type SpellSpace,
} from './grimoire.ts';

export const MAX_ACTIVE_SPELLS = 2;

export type SpellRefusal = 'places' | 'recharge' | 'actifs' | 'visee';

export type SpellCastResult =
  | { readonly ok: true; readonly id: SpellId; readonly step: number; readonly slots: number; readonly steps: number; readonly spell: CompiledSpell }
  | { readonly ok: false; readonly id: SpellId; readonly step: number; readonly reason: SpellRefusal; readonly message: string };

/** One playing spell; `id` null when the entry is free. */
export interface ActiveSpell {
  id: SpellId | null;
  castStep: number;
  endStep: number;
  slots: number;
}

/** Live state, updated in place (no allocation per step). */
export interface SpellBookState {
  /** Brushes emitted on the last sample. */
  slots: number;
  /** Spells active on the last sample. */
  active: number;
  readonly casts: readonly Readonly<ActiveSpell>[];
  /** First step at which each spell may be cast again. */
  readonly readyAt: Readonly<Record<SpellId, number>>;
}

export interface SpellBook {
  readonly state: Readonly<SpellBookState>;
  /** Places spell `id` from step `step`. `room`: slots left by the recipe and its score over the spell's life. */
  cast(id: SpellId, aim: SpellAim, step: number, room: number | ((steps: number) => number)): SpellCastResult;
  /** Borrowed read-only view; invalidated by the next sample. */
  sample(step: number): readonly FlameBrush[];
  /** No spell, no cooldown. */
  reset(): void;
}

/** Copies a template into a slot, keeping the slot's own vectors (as show/session.ts). */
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

/**
 * Slots a score holds on each of its steps, leads included: the same spans
 * as validateScore. Computed once per recipe from the score data, so a cast
 * can reserve its slots without sampling the score's player.
 */
export function scoreOccupancy(score: ShowScore, dt: number): Uint8Array {
  const slots = new Uint8Array(scoreSteps(score, dt));
  for (const cue of score.cues) {
    const { start, stop } = cueSteps(cue, score.bpm, dt, cueLead(cue, score));
    for (let step = Math.max(0, start); step < Math.min(slots.length, stop); step += 1) slots[step] += cueBrushCount(cue);
  }
  return slots;
}

const checkStep = (step: number) => {
  if (!Number.isInteger(step) || step < 0) throw new RangeError('Pas de sort entier et positif ou nul requis.');
};

export function createSpellBook(space: SpellSpace, dt: number): SpellBook {
  const entries: (ActiveSpell & { spell: CompiledSpell | null })[] = Array.from({ length: MAX_ACTIVE_SPELLS }, () => ({
    id: null, castStep: 0, endStep: 0, slots: 0, spell: null,
  }));
  const readyAt = Object.fromEntries(SPELLS.map((spell) => [spell.id, 0])) as Record<SpellId, number>;
  const state: SpellBookState = { slots: 0, active: 0, casts: entries, readyAt };
  const pool: MutableBrush[] = Array.from({ length: MAX_BRUSHES }, () => ({
    ...DEFAULT_BRUSH, id: '', a: [0, 0, 0], b: [0, 0, 0], direction: [0, 1, 0],
  }));
  const out: FlameBrush[] = [];
  const order = [0, 1];

  const refuse = (id: SpellId, step: number, reason: SpellRefusal, message: string): SpellCastResult => ({ ok: false, id, step, reason, message });

  return {
    state,
    cast(id, aim, step, room) {
      const info = spellInfo(id);
      checkStep(step);
      if (step < readyAt[id]) {
        const seconds = (readyAt[id] - step) * dt;
        return refuse(id, step, 'recharge', `${info.label} se recharge encore ${seconds.toFixed(1).replace('.', ',')} s.`);
      }
      // Entries whose spell is over (or not started yet after a rewind) are free.
      let free = -1, busy = 0;
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.id !== null && step >= entry.castStep && step < entry.endStep) busy += entry.slots;
        else if (free < 0) free = i;
      }
      if (free < 0) return refuse(id, step, 'actifs', `Deux sorts sont déjà actifs : ${info.label} attend la fin de l’un d’eux.`);
      let spell: CompiledSpell;
      try { spell = compileSpell(id, aim, space, dt); }
      catch (error) {
        if (error instanceof SpellAimError) return refuse(id, step, 'visee', `${info.label} : ${error.message}`);
        throw error;
      }
      const given = typeof room === 'function' ? room(spell.steps) : room;
      const left = Math.max(0, Math.floor(Math.min(MAX_BRUSHES, given) - busy));
      if (!Number.isFinite(left) || spell.slots > left) {
        return refuse(id, step, 'places', `Pas assez de places : ${info.label} demande ${spell.slots} brosses, il en reste ${Number.isFinite(left) ? left : 0}.`);
      }
      const entry = entries[free];
      entry.id = id; entry.castStep = step; entry.endStep = step + spell.steps; entry.slots = spell.slots; entry.spell = spell;
      readyAt[id] = step + Math.round(info.cooldown / dt);
      return { ok: true, id, step, slots: spell.slots, steps: spell.steps, spell };
    },
    sample(step) {
      checkStep(step);
      out.length = 0;
      let active = 0;
      // Older cast first: a fixed order for a given set of casts.
      order[0] = entries[0].castStep <= entries[1].castStep ? 0 : 1;
      order[1] = 1 - order[0];
      for (let o = 0; o < order.length; o += 1) {
        const entry = entries[order[o]];
        const spell = entry.spell;
        if (entry.id === null || spell === null || step < entry.castStep || step >= entry.endStep) continue;
        active += 1;
        const k = step - entry.castStep;
        for (let v = 0; v < spell.voices.length; v += 1) {
          const voice = spell.voices[v];
          if (k < voice.start || k >= voice.stop) continue;
          const rise = voice.attackSteps > 0 ? Math.min(1, (k + 1 - voice.start) / voice.attackSteps) : 1;
          const fall = k < voice.holdEnd ? 1 : (voice.stop - k) / voice.releaseSteps;
          const gain = Math.min(rise, fall);
          for (let slot = 0; slot < voice.brushes.length; slot += 1) {
            const template = voice.brushes[slot];
            const brush = pool[out.length];
            copyInto(brush, template);
            voice.move?.(k, slot, brush);
            brush.fuelRate = template.fuelRate * gain;
            brush.heat = template.heat * gain;
            brush.strength = template.strength * gain;
            out.push(brush);
          }
        }
      }
      state.slots = out.length;
      state.active = active;
      return out;
    },
    reset() {
      for (const entry of entries) { entry.id = null; entry.castStep = 0; entry.endStep = 0; entry.slots = 0; entry.spell = null; }
      for (const spell of SPELLS) readyAt[spell.id] = 0;
      state.slots = 0; state.active = 0; out.length = 0;
    },
  };
}
