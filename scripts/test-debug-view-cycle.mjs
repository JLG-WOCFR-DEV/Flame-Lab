import assert from 'node:assert/strict';
import {
  cyclePlanarDebugView,
  cycleVolumeDebugView,
  cycleVolumeSliceAxis,
  debugViewShortcutHint,
  DEBUG_VIEW_SHORTCUTS,
  nudgeSlicePosition,
  PLANAR_DEBUG_VIEW_ORDER,
  VOLUME_DEBUG_VIEW_ORDER,
} from '../src/components/debugViewCycle.ts';

assert.equal(cycleVolumeDebugView('beauty', 1), 'density');
assert.equal(cycleVolumeDebugView('solid-volume', 1), 'beauty');
assert.equal(cycleVolumeDebugView('beauty', -1), 'solid-volume');
assert.equal(cyclePlanarDebugView('beauty', 1), 'velocity');
assert.equal(cyclePlanarDebugView('cfl', 1), 'beauty');
assert.equal(cycleVolumeSliceAxis('xy', 1), 'xz');
assert.equal(cycleVolumeSliceAxis('yz', 1), 'xy');
assert.equal(nudgeSlicePosition(0.5, 1), 0.55);
assert.equal(nudgeSlicePosition(0.98, 1), 1);
assert.equal(nudgeSlicePosition(0.02, -1), 0);

for (const view of VOLUME_DEBUG_VIEW_ORDER) {
  assert.equal(cycleVolumeDebugView(view, VOLUME_DEBUG_VIEW_ORDER.length), view);
}
for (const view of PLANAR_DEBUG_VIEW_ORDER) {
  assert.equal(cyclePlanarDebugView(view, PLANAR_DEBUG_VIEW_ORDER.length), view);
}

assert.equal(debugViewShortcutHint('volume3d').startsWith('N '), true);
assert.equal(debugViewShortcutHint('planar2d').includes('N'), true);
assert.ok(DEBUG_VIEW_SHORTCUTS.volume.some((item) => item.keys === 'X'));
assert.ok(!DEBUG_VIEW_SHORTCUTS.volume.some((item) => item.keys === 'D'));

console.log('[debug-view-cycle:behavior] order, wrap and slice nudges verified.');
