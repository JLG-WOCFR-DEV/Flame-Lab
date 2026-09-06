#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  CURRENT_VOLUME_REALISM_AVAILABILITY,
  DEFAULT_VOLUME_REALISM,
  VOLUME_REALISM_OPTIONS,
  isVolumeRealismModelId,
  resolveVolumeRealism,
  sanitizeVolumeRealismModelId,
  volumeRealismFallbackMessage,
  volumeRealismOption,
} from '../src/interactions/realism.ts';

assert.equal(DEFAULT_VOLUME_REALISM, 'visual-vfx-v1');
assert.deepEqual(
  VOLUME_REALISM_OPTIONS.map((option) => option.id),
  ['visual-vfx-v1', 'surface-causal-v1', 'reactive-volume-v1'],
  'l’ordre du dropdown est stable du moins coûteux au plus coûteux',
);
assert.equal(new Set(VOLUME_REALISM_OPTIONS.map((option) => option.id)).size, 3);
assert.ok(VOLUME_REALISM_OPTIONS.every((option) => option.description.length > 20));
assert.ok(VOLUME_REALISM_OPTIONS.every((option) => option.capabilities.length > 0));

assert.equal(isVolumeRealismModelId('surface-causal-v1'), true);
assert.equal(isVolumeRealismModelId('physical-water-v0'), false);
assert.equal(sanitizeVolumeRealismModelId('reactive-volume-v1'), 'reactive-volume-v1');
assert.equal(sanitizeVolumeRealismModelId('unknown'), DEFAULT_VOLUME_REALISM);
assert.equal(volumeRealismOption('visual-vfx-v1').cost, 'light');

const visual = resolveVolumeRealism('visual-vfx-v1');
assert.equal(visual.requested, 'visual-vfx-v1');
assert.equal(visual.active, 'visual-vfx-v1');
assert.equal(visual.fallbackReason, null);
assert.equal(visual.unavailableCapabilities.length, 0);
assert.equal(volumeRealismFallbackMessage(visual), null);

const materialUnavailable = resolveVolumeRealism(
  'surface-causal-v1',
  CURRENT_VOLUME_REALISM_AVAILABILITY,
);
assert.equal(materialUnavailable.requested, 'surface-causal-v1');
assert.equal(materialUnavailable.active, 'visual-vfx-v1');
assert.equal(materialUnavailable.fallbackReason, 'surface-model-unavailable');
assert.ok(materialUnavailable.unavailableCapabilities.includes('surface-pyrolysis'));
assert.match(volumeRealismFallbackMessage(materialUnavailable) ?? '', /Demandé Matériau · actif Visuel/);

const reactiveWithSurface = resolveVolumeRealism('reactive-volume-v1', {
  surfaceMaterial: true,
  reactiveVolume: false,
});
assert.equal(reactiveWithSurface.requested, 'reactive-volume-v1');
assert.equal(reactiveWithSurface.active, 'surface-causal-v1');
assert.equal(reactiveWithSurface.fallbackReason, 'reactive-model-unavailable');
assert.deepEqual(reactiveWithSurface.unavailableCapabilities, ['gas-reaction', 'reactive-water']);

const inconsistentAvailability = resolveVolumeRealism('reactive-volume-v1', {
  surfaceMaterial: false,
  reactiveVolume: true,
});
assert.equal(inconsistentAvailability.active, 'visual-vfx-v1');
assert.equal(inconsistentAvailability.fallbackReason, 'reactive-prerequisite-unavailable');
assert.match(volumeRealismFallbackMessage(inconsistentAvailability) ?? '', /modèle Matériau requis/);

const reactive = resolveVolumeRealism('reactive-volume-v1', {
  surfaceMaterial: true,
  reactiveVolume: true,
});
assert.equal(reactive.active, 'reactive-volume-v1');
assert.equal(reactive.fallbackReason, null);
assert.equal(reactive.unavailableCapabilities.length, 0);

console.log('[realism:behavior] catalogue, sanitization, requested/active et fallbacks explicites vérifiés.');
