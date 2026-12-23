/**
 * C206: the first steps on the hearth. Three things to do, in any order: blow, add a log, water.
 * The guide watches what is really done to the fire, so a visitor who finds out alone sees the
 * steps tick by themselves. Shown once, on the welcome fire; one local mark remembers it.
 * CPU only; nothing here changes the scene or its document.
 */
import type { ToolId } from '../core/tools.ts';

export type FirstStep = 'souffle' | 'buche' | 'eau';
export const FIRST_STEPS: readonly FirstStep[] = ['souffle', 'buche', 'eau'];
export const FIRST_STEPS_KEY = 'flame-lab:premiers-pas:v1';
/** A tool counts once held this long (s): a stray touch does not. */
export const FIRST_STEP_HOLD = 0.6;
/** The fire is watched alone first (s of the clock). */
export const FIRST_STEPS_DELAY = 2.5;

export interface FirstStepsState {
  readonly held: Readonly<Record<'souffle' | 'eau', number>>;
  /** Logs on the fire when the guide opened, or since the last fresh fire. */
  readonly logs: number;
  readonly done: readonly FirstStep[];
}

export const openFirstSteps = (logs: number): FirstStepsState => ({ held: { souffle: 0, eau: 0 }, logs, done: [] });

/** The step to show; null once everything was tried. */
export const nextStep = (state: FirstStepsState): FirstStep | null => FIRST_STEPS.find((step) => !state.done.includes(step)) ?? null;

/** What was done during the last `dt` seconds: the tool held on the scene and the number of logs. */
export function watchFirstSteps(state: FirstStepsState, dt: number, tool: ToolId | null, logs: number): FirstStepsState {
  const done = new Set(state.done), held = { ...state.held };
  if (tool === 'souffle' || tool === 'eau') {
    held[tool] += Math.max(0, dt);
    if (held[tool] >= FIRST_STEP_HOLD) done.add(tool);
  }
  if (logs > state.logs) done.add('buche');
  return { held, logs: Math.min(state.logs, logs), done: FIRST_STEPS.filter((step) => done.has(step)) };
}

export interface StepText { readonly text: string; /** Button that takes the tool in hand. */ readonly button?: string }

/** One short sentence per step; `inHand`: its tool is already selected. */
export function stepText(step: FirstStep | null, inHand: boolean, touch: boolean): StepText {
  const hold = touch ? 'Maintenez le doigt' : 'Maintenez le clic';
  if (step === 'souffle') return inHand ? { text: `${hold} sur les bûches` } : { text: 'Attisez le feu', button: 'Souffler' };
  if (step === 'buche') return { text: 'Ajoutez une bûche' };
  if (step === 'eau') return inHand ? { text: `${hold} sur les flammes` } : { text: 'Et si on l’arrosait ?', button: 'Arroser' };
  return { text: 'À vous !', button: 'Sauver une cabane' };
}

type Marks = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const marks = (storage?: Marks): Marks => storage ?? globalThis.localStorage;

/** Without storage the guide stays closed: it would come back at every visit. */
export function firstStepsSeen(storage?: Marks): boolean {
  try { return marks(storage).getItem(FIRST_STEPS_KEY) !== null; } catch { return true; }
}

export function rememberFirstSteps(storage?: Marks): void {
  try { marks(storage).setItem(FIRST_STEPS_KEY, 'vu'); } catch { /* ignored */ }
}
