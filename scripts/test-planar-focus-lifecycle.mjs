#!/usr/bin/env node
/**
 * Behavioral tests for planar focus densify lifecycle helpers.
 * Complements check-gpu-lifecycle-hazards.mjs (static) with numeric canaries.
 */
import assert from 'node:assert/strict';

// Prefer direct .ts imports (same style as test-volume-domain.mjs).
const mod = await import('../src/simulation/planarFocusLifecycle.ts');

const policy = mod.assertPlanarFocusResolutionPolicy();
assert.equal(policy.ok, true);
assert.equal(policy.maxResolution, 1024);
assert.equal(policy.bands.find((b) => b.scale === 1).resolution, 768);
assert.ok(policy.bands.every((b) => b.resolution <= 1024));

const memory = mod.assertDensifyMemoryAdvantage();
assert.equal(memory.ok, true);
const step = memory.samples.find((s) => s.from === 768 && s.to === 1024);
assert.ok(step, '768→1024 sample present');
assert.ok(step.savingsMib > 40, `dispose-first should save substantial VRAM (got ${step.savingsMib.toFixed(1)} MiB)`);
assert.ok(step.dualMib > step.disposeFirstMib);

// Explicit canary for the historical 1536 dual-peak hazard (~400+ MiB textures).
const legacyDual = mod.mib(mod.estimateDualAllocPeakBytes(768, 1536));
const safePeak = mod.mib(mod.estimateDisposeFirstPeakBytes(768, 1024));
assert.ok(legacyDual > 200, `legacy dual 768+1536 should be huge (got ${legacyDual.toFixed(1)} MiB)`);
assert.ok(
  safePeak < legacyDual * 0.55,
  `safe dispose-first 1024 peak (${safePeak.toFixed(1)}) must beat legacy dual (${legacyDual.toFixed(1)})`,
);

// ROI helper consistency via lifecycle import chain
const { planarResolutionForRoiScale } = await import('../src/simulation/planarViewRoi.ts');
assert.equal(planarResolutionForRoiScale(1), 768);
assert.equal(planarResolutionForRoiScale(4), 1024);

console.log('[planar-focus-lifecycle] resolution cap + dispose-first memory advantage verified.');
console.log(
  `  768→1024 dual ${step.dualMib.toFixed(1)} MiB → dispose-first ${step.disposeFirstMib.toFixed(1)} MiB (save ${step.savingsMib.toFixed(1)} MiB)`,
);
const blit = await import('../src/simulation/planarDisplayBlit.ts');
assert.equal(blit.ENABLE_PLANAR_MAC_DENSIFY, true);
assert.equal(blit.PLANAR_DENSIFY_FIELD_POLICY, 'honest-reset-v1');
assert.equal(blit.solverToDisplayCover(768, 1024), 768 / 1024);
assert.equal(blit.solverToDisplayCover(1024, 1024), 1);
assert.deepEqual(blit.copySizeForDisplayBlit(768, 768, 1024, 1024), { width: 768, height: 768 });
assert.deepEqual(blit.copySizeForDisplayBlit(1024, 1024, 1024, 1024), { width: 1024, height: 1024 });
assert.deepEqual(blit.copySizeForDisplayBlit(1024, 1024, 768, 768), { width: 768, height: 768 });

const fakeTex = {
  repeat: { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; } },
  offset: { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; } },
};
blit.applyPlanarRoiToDisplayTexture(fakeTex, { centerU: 0.5, centerV: 0.5, scale: 1 }, 768, 1024);
assert.ok(Math.abs(fakeTex.repeat.x - 0.75) < 1e-9, 'full-domain 768 occupies 0.75 of 1024 display');
blit.applyPlanarRoiToDisplayTexture(fakeTex, { centerU: 0.5, centerV: 0.5, scale: 1 }, 1024, 1024);
assert.ok(Math.abs(fakeTex.repeat.x - 1) < 1e-9, '1024 display cover is identity');

console.log(`  legacy 768+1536 dual canary ${legacyDual.toFixed(1)} MiB`);
console.log('  C4 display blit cover + copy clamp verified (flag on).');
