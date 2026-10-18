import assert from 'node:assert/strict';
import {
  MAX_INTERACTION_PARTICLES_PER_STROKE,
  createInteractionParticlePoolModel,
  resetInteractionParticlePool,
  spawnInteractionStrokeParticles,
  stepInteractionParticlePool,
} from '../src/interactions/interactionParticlePool.ts';
import {
  appendInteractionStrokePoint,
  createInteractionStroke,
} from '../src/interactions/interactionStroke.ts';

function stroke(kind, id = `stroke-${kind}`) {
  const created = createInteractionStroke({
    id,
    kind,
    startedAtSimulationTime: 1,
    targetEmitterId: 'emitter-1',
    radius: 0.5,
    amountPerSecond: 1.25,
    point: [0, 1, 0],
  });
  assert.ok(created);
  return created;
}

{
  const first = createInteractionParticlePoolModel(32);
  const second = createInteractionParticlePoolModel(32);
  const ignition = stroke('ignition');
  const firstCount = spawnInteractionStrokeParticles(first, ignition);
  const secondCount = spawnInteractionStrokeParticles(second, ignition);
  assert.equal(firstCount, secondCount);
  assert.ok(firstCount > 0);
  assert.deepEqual(first.positions, second.positions);
  assert.deepEqual(first.velocities, second.velocities);
  assert.deepEqual(first.lifetimes, second.lifetimes);
  assert.ok(Array.from(first.kinds.slice(0, first.count)).includes(1), 'sparks expected');
  assert.ok(Array.from(first.kinds.slice(0, first.count)).includes(2), 'embers expected');
}

{
  const pool = createInteractionParticlePoolModel(32);
  const jet = createInteractionStroke({
    id: 'jet',
    kind: 'flamethrower',
    startedAtSimulationTime: 1,
    radius: 0.5,
    amountPerSecond: 1.25,
    point: [0, 1, 0],
    direction: [0, 0, 1],
    streamLength: 3.2,
  });
  assert.ok(jet);
  const spawned = spawnInteractionStrokeParticles(pool, jet);
  assert.ok(spawned > 0);
  assert.ok(pool.velocities[2] > 8, 'flamethrower sparks travel along the directed jet');
}

{
  const pool = createInteractionParticlePoolModel(64);
  const water = stroke('water');
  const spawned = spawnInteractionStrokeParticles(pool, water, { qualityRole: 'validation' });
  assert.ok(spawned >= 5);
  const startingY = pool.positions[1];
  const startingVelocityY = pool.velocities[1];
  assert.ok(startingY > water.points[0].y, 'water starts above the hit to read as a short jet');
  assert.ok(startingVelocityY < 0, 'water droplets travel toward the hit');
  assert.equal(stepInteractionParticlePool(pool, 0, -100), spawned, 'zero dt is stable');
  stepInteractionParticlePool(pool, 0.05, -100);
  assert.ok(pool.positions[1] < startingY, 'water advances downward');
}

{
  const pool = createInteractionParticlePoolModel(7);
  for (let index = 0; index < 6; index += 1) {
    spawnInteractionStrokeParticles(pool, stroke('liquid-fuel', `fuel-${index}`), {
      qualityRole: 'fidelity',
    });
  }
  assert.equal(pool.count, 7, 'fixed capacity is never exceeded');
  assert.ok(pool.recycledCount > 0, 'full pools recycle older slots');
  assert.ok(pool.positions.every(Number.isFinite));
  assert.ok(pool.colors.every(Number.isFinite));
}

{
  let longStroke = stroke('water', 'long-water');
  for (let index = 1; index < 64; index += 1) {
    longStroke = appendInteractionStrokePoint(longStroke, [index * 0.05, 1, 0]).stroke;
  }
  const pool = createInteractionParticlePoolModel();
  const spawned = spawnInteractionStrokeParticles(pool, longStroke, { qualityRole: 'fidelity' });
  assert.ok(spawned <= MAX_INTERACTION_PARTICLES_PER_STROKE);
  const firstX = pool.positions[0];
  const lastX = pool.positions[(pool.count - 1) * 3];
  assert.ok(lastX - firstX > 1, 'the deterministic cap samples across the stroke');
}

{
  const pool = createInteractionParticlePoolModel(24);
  spawnInteractionStrokeParticles(pool, stroke('ignition', 'expiry'));
  for (let index = 0; index < 80; index += 1) {
    stepInteractionParticlePool(pool, 0.05, -100);
  }
  assert.equal(pool.count, 0, 'expired particles compact to an empty draw range');
  spawnInteractionStrokeParticles(pool, stroke('water', 'reset'));
  resetInteractionParticlePool(pool);
  assert.equal(pool.count, 0);
}

console.log('[interaction-particles:behavior] pool fixe, déterminisme, jet, recyclage, cap et extinction vérifiés.');
