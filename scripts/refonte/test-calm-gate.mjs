/** C58 calm gate held during a campaign: verdict, own tree, pair discard and redo, pause cap. */
import assert from 'node:assert/strict';
import { parseProcesses, ownTree, foreignSuites, calmVerdict, pairDisturbance, waitCalm, heldPair, sample, MAX_ATTEMPTS, PAUSE_CAP_MS } from './calm-gate.mjs';

// Process table: launchd(1) → app(10) → shell(20) → npm(30) → campaign(40) → chrome(50) → helper(60);
// app(10) → sibling(70) running a foreign Playwright suite; a foreign rustc (80) under launchd.
const table = parseProcesses(` 1 0 /sbin/launchd
 10 1 /Applications/App
 20 10 /bin/zsh -c sh artifacts/refonte/C58-chain.sh
 30 20 npm run perf:core:trace -- --engine paired --hold-calm
 40 30 node scripts/refonte/trace-campaign.mjs --engine paired --hold-calm
 50 40 /Applications/Google Chrome --enable-unsafe-webgpu
 60 50 /Applications/chrome-headless-shell --type=gpu-process
 70 10 node node_modules/.bin/playwright test studio.spec.mjs
 80 1 /usr/local/bin/rustc --crate-name flame_core
 90 1 /usr/bin/cargo run -p flame-bench
`);
assert.equal(table.length, 10);
assert.deepEqual([...ownTree(table, 40)].sort((a, b) => a - b), [10, 20, 30, 40, 50, 60], 'Ancestors and own descendants only.');
assert.deepEqual(foreignSuites(table, 40), ['suite Playwright', 'compilation/validation'], 'A sibling of an ancestor stays foreign; own Chrome never counts.');
assert.deepEqual(foreignSuites(parseProcesses(' 5 1 /usr/bin/cargo test --workspace\n 6 1 npm run validate:project\n 7 1 /usr/bin/cargo build\n'), 99), ['compilation/validation']);
assert.deepEqual(foreignSuites(parseProcesses(' 7 1 /usr/bin/cargo build\n 8 1 vim rustc-notes.md\n'), 99), [], 'Neither a plain build nor a file name.');

assert.deepEqual(calmVerdict({ load: 3.99 }), { calm: true, reasons: [] });
assert.equal(calmVerdict({ load: 4 }).calm, false, 'Load 4 is not calm.');
assert.equal(calmVerdict({ load: NaN }).calm, false, 'An unreadable load is not calm.');
assert.deepEqual(calmVerdict({ load: 1, suites: ['suite Playwright'], lots: ['Flame C52:5360'] }).reasons, ['suite Playwright', 'lot Flame Flame C52:5360']);

const quiet = { load: 2, suites: [], lots: [] };
const watchOf = (...samples) => ({ samples: samples.map(s => ({ ...quiet, ...s })) });
assert.deepEqual(pairDisturbance([watchOf({}), watchOf({ load: 9 })]), [], 'Load during a page is recorded, never a discard reason: it includes our own Chrome.');
assert.deepEqual(pairDisturbance([watchOf({}), watchOf({}, { suites: ['Chrome headless'] })]), ['Chrome headless']);
assert.deepEqual(pairDisturbance([watchOf({ lots: ['Flame C52:5360'] })]), ['lot Flame Flame C52:5360']);

// waitCalm: immediate calm records nothing; a pause records reasons and duration; the cap stops.
let clock = 0;
const now = () => clock, delay = async ms => { clock += ms; };
const reads = list => () => list.length > 1 ? list.shift() : list[0];
const options = (read, budget = { used: 0 }) => ({ label: '01-bois-tsl', budget, delay, read, now, log: () => {} });
assert.equal(await waitCalm(() => [], options(reads([quiet]))), null);
const pause = await waitCalm(() => [], options(reads([{ ...quiet, load: 5 }, { ...quiet, suites: ['suite Playwright'] }, quiet])));
assert.deepEqual([pause.label, pause.ms, pause.reasons], ['01-bois-tsl', 30000, ['charge ≥ 4', 'suite Playwright']]);
await assert.rejects(waitCalm(() => [], options(reads([{ ...quiet, load: 6 }]), { used: PAUSE_CAP_MS - 20000 })), /plafond de pause/);

// heldPair: admitted pair returned; disturbance or clock guard discards and redoes; a third failure stops.
const discarded = [];
const discard = async (attempt, reason, passes) => { discarded.push({ attempt, reason, passes: passes.length }); };
const page = (pair, ...extra) => { pair.passes.push({ engine: 'tsl' }); pair.watches.push(watchOf({}, ...extra)); };
assert.equal((await heldPair(async pair => { page(pair); page(pair); }, discard)).length, 2);
assert.deepEqual(discarded, []);
let runs = 0;
await heldPair(async pair => { runs++; page(pair, runs === 1 ? { suites: ['suite Playwright'] } : {}); if (runs === 2) throw Error('page.evaluate: Error: Horloge non déterministe : 10.7 → 0.0167'); page(pair); }, discard);
assert.equal(runs, 3);
assert.deepEqual(discarded, [{ attempt: 1, reason: 'suite Playwright', passes: 1 + 1 }, { attempt: 2, reason: 'page.evaluate: Error: Horloge non déterministe : 10.7 → 0.0167', passes: 1 }]);
discarded.length = 0;
await assert.rejects(heldPair(async pair => page(pair, { lots: ['Flame C52:5360'] }), discard), /perturbée à chaque essai/);
assert.equal(discarded.length, MAX_ATTEMPTS - 1);
await assert.rejects(heldPair(async () => { throw Error('Moteur réellement instancié incorrect.'); }, discard), /Moteur réellement/, 'Any other failure stops the campaign at once.');

// Real reader on this machine: shape only, no verdict.
const live = sample(() => []);
assert.ok(Number.isFinite(live.load) && Array.isArray(live.suites) && Array.isArray(live.lots));
console.log('[calm-gate] porte de calme : verdict, arbre propre, paires écartées et plafond vérifiés.');
