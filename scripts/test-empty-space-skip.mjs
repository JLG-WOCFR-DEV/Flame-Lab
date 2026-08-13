import assert from 'node:assert/strict';
import { emptySpaceThresholdsForHybrid } from '../src/volume/emptySpaceSkip.ts';

const balanced = emptySpaceThresholdsForHybrid('balanced', false);
assert.equal(balanced.method, 'hybrid-empty-space-density-threshold-v1');
assert.ok(balanced.densityScatter > 0 && balanced.densityScatter < 0.01);

const renderPressure = emptySpaceThresholdsForHybrid('gpu-render', false);
assert.ok(
  renderPressure.densityScatter > balanced.densityScatter,
  'gpu-render must raise scatter empty-space threshold',
);

const overload = emptySpaceThresholdsForHybrid('overload', true);
assert.ok(overload.densityScatter > renderPressure.densityScatter);
assert.ok(overload.densityEmissive > balanced.densityEmissive);

const cheap = emptySpaceThresholdsForHybrid('balanced', true);
assert.ok(cheap.densityScatter > balanced.densityScatter);

const fixed = emptySpaceThresholdsForHybrid('fixed', false);
assert.equal(fixed.densityScatter, balanced.densityScatter);

console.log('[empty-space-skip:behavior] hybrid thresholds and cheap-sampling scale verified.');
