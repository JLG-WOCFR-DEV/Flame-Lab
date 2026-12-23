// C206: the first steps on the hearth. What counts as done, in which order, and the local mark. CPU only.
import assert from 'node:assert/strict';
import { FIRST_STEPS, FIRST_STEP_HOLD, FIRST_STEPS_KEY, firstStepsSeen, nextStep, openFirstSteps, rememberFirstSteps, stepText, watchFirstSteps } from '../src/app/firstSteps.ts';

const watch = (state, seconds, tool, logs) => { for (let t = 0; t < seconds; t += 0.1) state = watchFirstSteps(state, 0.1, tool, logs); return state; };
let state = openFirstSteps(0);
assert.equal(nextStep(state), 'souffle');
state = watch(state, 5, null, 0); assert.equal(nextStep(state), 'souffle', 'regarder ne valide rien');
state = watch(state, 5, 'lance', 0); assert.equal(nextStep(state), 'souffle', 'un autre outil non plus');
state = watch(state, FIRST_STEP_HOLD / 2, 'souffle', 0); assert.equal(nextStep(state), 'souffle', 'un effleurement ne compte pas');
state = watch(state, FIRST_STEP_HOLD, 'souffle', 0); assert.equal(nextStep(state), 'buche');
state = watch(state, 0.1, null, 1); assert.equal(nextStep(state), 'eau');
state = watch(state, 1, 'eau', 1); assert.equal(nextStep(state), null); assert.deepEqual(state.done, FIRST_STEPS);

// Found out alone, in another order: nothing is asked twice.
state = watch(watch(openFirstSteps(0), 0.1, null, 1), 1, 'eau', 1); assert.equal(nextStep(state), 'souffle');
state = watch(state, 1, 'souffle', 1); assert.equal(nextStep(state), null);
// Opened again on a hearth that already holds logs, then a fresh fire: only a new log counts.
state = watch(watch(openFirstSteps(2), 1, 'souffle', 2), 0.1, null, 0); assert.equal(nextStep(state), 'buche');
assert.equal(nextStep(watch(state, 0.1, null, 1)), 'eau');
assert.equal(nextStep(watchFirstSteps(openFirstSteps(0), -5, 'souffle', 0)), 'souffle', 'horloge qui recule');

// Texts: a button only where a tool must be taken in hand.
assert.equal(stepText('souffle', false, false).button, 'Souffler'); assert.equal(stepText('eau', true, true).button, undefined);
assert.match(stepText('eau', true, true).text, /doigt/); assert.match(stepText('eau', true, false).text, /clic/);
assert.equal(stepText('buche', false, false).button, undefined); assert.ok(stepText(null, false, false).button);

const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
assert.equal(firstStepsSeen(storage), false); rememberFirstSteps(storage); assert.equal(firstStepsSeen(storage), true); assert.ok(store.has(FIRST_STEPS_KEY));
const blocked = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('bloqué'); } };
assert.equal(firstStepsSeen(blocked), true, 'sans stockage, le guide ne revient pas à chaque visite'); rememberFirstSteps(blocked);
console.log('[app:first-steps] PASS : gestes, ordre libre, textes, marque locale');
