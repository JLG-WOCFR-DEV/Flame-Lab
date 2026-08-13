/**
 * Focused Planar2D smoke-profile behavior checks (CPU only).
 */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  applyPlanarPerformanceMode,
  applyPlanarSmokeProfile,
  DEFAULT_PLANAR_CONTROLS,
  matchesPlanarPerformanceMode,
  matchesPlanarSmokeProfile,
  PLANAR_PERFORMANCE_KEYS,
  PLANAR_PERFORMANCE_VALUES,
  PLANAR_SMOKE_PROFILE_KEYS,
  PLANAR_SMOKE_PROFILES,
} = await import(pathToFileURL(join(root, 'src/components/planarControlPresets.ts')).href);

const performanceBefore = {
  ...DEFAULT_PLANAR_CONTROLS,
  fuelRate: 1.37,
  obstacleMode: 'pillars',
  wind: -4,
};
const performanceNext = applyPlanarPerformanceMode(performanceBefore);
assert.notEqual(performanceNext, performanceBefore, 'performance: nouvel objet');
assert.equal(performanceNext.fuelRate, performanceBefore.fuelRate, 'performance: source préservée');
assert.equal(performanceNext.obstacleMode, performanceBefore.obstacleMode, 'performance: obstacle préservé');
assert.equal(performanceNext.wind, performanceBefore.wind, 'performance: vent préservé');
assert(matchesPlanarPerformanceMode(performanceNext), 'performance: mode reconnu');
for (const key of PLANAR_PERFORMANCE_KEYS) {
  assert.equal(performanceNext[key], PLANAR_PERFORMANCE_VALUES[key], `performance: ${key}`);
}
assert(
  !matchesPlanarPerformanceMode({ ...performanceNext, coarseSmooth: 6 }),
  'performance: sortie du budget détectée',
);

assert.equal(PLANAR_SMOKE_PROFILES.length, 4, 'quatre profils ciblés');
assert.equal(new Set(PLANAR_SMOKE_PROFILES.map(({ id }) => id)).size, 4, 'IDs uniques');

for (const profile of PLANAR_SMOKE_PROFILES) {
  const before = {
    ...DEFAULT_PLANAR_CONTROLS,
    fuelWidth: 0.173,
    wind: -7,
    obstacleMode: 'pillars',
    multigridCycles: 3,
  };
  const next = applyPlanarSmokeProfile(before, profile);

  assert.notEqual(next, before, `${profile.id}: nouvel objet`);
  assert.equal(next.fuelWidth, before.fuelWidth, `${profile.id}: géométrie source préservée`);
  assert.equal(next.wind, before.wind, `${profile.id}: vent préservé`);
  assert.equal(next.obstacleMode, before.obstacleMode, `${profile.id}: obstacle préservé`);
  assert.equal(next.multigridCycles, before.multigridCycles, `${profile.id}: budget MG préservé`);
  assert(matchesPlanarSmokeProfile(next, profile), `${profile.id}: profil reconnu`);

  for (const key of PLANAR_SMOKE_PROFILE_KEYS) {
    assert.equal(next[key], profile.values[key], `${profile.id}: ${key}`);
  }

  const firstKey = PLANAR_SMOKE_PROFILE_KEYS[0];
  const changed = { ...next, [firstKey]: next[firstKey] + 0.01 };
  assert(!matchesPlanarSmokeProfile(changed, profile), `${profile.id}: modification détectée`);
}

console.log('[planar-smoke:behavior] quatre profils fumée, mode performance non destructif et détection active vérifiés.');
