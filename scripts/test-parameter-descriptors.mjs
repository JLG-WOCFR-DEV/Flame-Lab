#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  COMMON_PARAMETER_DESCRIPTORS,
  PARAMETER_DESCRIPTORS,
  PLANAR_PARAMETER_DESCRIPTORS,
  VOLUME_PARAMETER_DESCRIPTORS,
  descriptorDialKey,
  descriptorDialRange,
  descriptorEpsilon,
} from '../src/components/parameterDescriptors.ts';

function checkNumericRegistry(name, registry, backend) {
  const dialKeys = new Set();
  for (const [key, descriptor] of Object.entries(registry)) {
    assert.equal(descriptor.id, key, `${name}.${key}: id canonical`);
    assert.equal(descriptor.backend, backend, `${name}.${key}: backend`);
    assert.equal(typeof descriptor.description, 'string', `${name}.${key}: description`);
    assert.ok(descriptor.description.length > 0, `${name}.${key}: description non vide`);
    assert.ok(descriptor.min <= descriptor.max, `${name}.${key}: bornes`);
    assert.ok(descriptor.step > 0, `${name}.${key}: step positif`);
    assert.ok(descriptor.digits >= 0, `${name}.${key}: digits positif`);
    assert.ok(descriptorDialRange(descriptor, descriptor.min)[1] === descriptor.min);
    assert.ok(descriptorDialRange(descriptor, descriptor.max)[2] === descriptor.max);
    assert.ok(descriptorEpsilon(descriptor) > 0, `${name}.${key}: epsilon`);
    const dialKey = descriptorDialKey(descriptor);
    assert.equal(dialKeys.has(dialKey), false, `${name}: dialKey dupliquée ${dialKey}`);
    dialKeys.add(dialKey);
  }
}

checkNumericRegistry('Planar2D', PLANAR_PARAMETER_DESCRIPTORS, 'planar-2d');
checkNumericRegistry('Volume3D', VOLUME_PARAMETER_DESCRIPTORS, 'volume-3d');

assert.equal(COMMON_PARAMETER_DESCRIPTORS.paused.backend, 'common');
assert.equal(COMMON_PARAMETER_DESCRIPTORS.simulationSpeed.backend, 'common');
assert.equal(PARAMETER_DESCRIPTORS['planar-2d'], PLANAR_PARAMETER_DESCRIPTORS);
assert.equal(PARAMETER_DESCRIPTORS['volume-3d'], VOLUME_PARAMETER_DESCRIPTORS);
assert.equal(
  VOLUME_PARAMETER_DESCRIPTORS.raySteps.max,
  256,
  'le budget raymarch extrême reste explicitement opt-in et descriptor-driven',
);

console.log('[parameter-descriptors:behavior] registres 2D/3D, bornes, steps, précision, unités et clés DialKit vérifiés.');
