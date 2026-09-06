import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  applyBudgetTriad,
  applySixtyHzLookPreset,
  budgetTriadLabel,
  clampBudgetTriad,
  estimateBudgetTriad,
} = await import(pathToFileURL(join(root, 'src/workbench/budgetTriad.ts')).href);

assert.equal(clampBudgetTriad(2), 1);
assert.equal(clampBudgetTriad(-1), 0);
assert.equal(budgetTriadLabel(0), 'Look d’abord');
assert.equal(budgetTriadLabel(1), 'Physique d’abord');
assert.equal(budgetTriadLabel(0.5), 'Équilibré');

const look = applyBudgetTriad(0);
const physics = applyBudgetTriad(1);
assert.ok(look.simulationQuality < physics.simulationQuality);
// Cost lever is primarily scale; ray stays dense on both ends.
assert.ok(look.raySteps >= 28 && physics.raySteps >= 28);
assert.ok(look.renderScale > physics.renderScale);
assert.equal(physics.qualityPolicy, 'fixed');
assert.equal(look.qualityPolicy, 'auto');

const mid = applyBudgetTriad(0.5);
const est = estimateBudgetTriad({
  simulationQuality: mid.simulationQuality,
  raySteps: mid.raySteps,
  renderScale: mid.renderScale,
  qualityPolicy: mid.qualityPolicy,
});
assert.ok(est > 0.25 && est < 0.75, `mid estimate ${est}`);

const sixty = applySixtyHzLookPreset();
assert.ok(sixty.simulationQuality <= 0.6);
assert.equal(sixty.qualityPolicy, 'auto');
assert.equal(sixty.temporalDenoise, false);
assert.equal(sixty.cameraFollowEmitter, true);

console.log('[budget-triad:behavior] look↔physics mapping, 60 Hz look and labels verified.');
