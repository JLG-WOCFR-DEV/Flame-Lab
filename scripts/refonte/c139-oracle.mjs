// Live C126 scalar and composition vectors, including rays cut inside the hot gas.
import { hazeMarch, hazeLookup } from '../../src/core/render/heatHaze.ts';
const rays = [];
const lookups = [];
for (const x of [0.2, 0.5, 1.3])
  for (const sceneT of [1, 2.05, 2.4, 5]) {
    const ray = {
      origin: [x, 0.3, 3],
      direction: [0, 0, -1],
      right: [1, 0, 0],
      up: [0, 1, 0],
      forward: [0, 0, -1],
      boxMin: [0, 0, 0],
      boxSize: [1, 1, 1],
      cellSize: 1 / 32,
      sceneT,
    };
    for (const temp of [-1, 0, 1]) {
      const sample = hazeMarch(([u, v, w]) => temp * (0.1 + u * u + w * v), ray);
      rays.push({ x, sceneT, temp, field: [...sample.deviation, sample.depthMoment, sample.weight] });
    }
  }
const sample = { deviation: [24, -12], weight: 3, depthMoment: 6 };
for (const uv of [
  [0, 0.5],
  [0.01, 0.5],
  [0.502, 0.5],
  [0.75, 0.9],
]) {
  for (const gain of [0, 1, 100])
    for (const mode of ['clear', 'own', 'land', 'ramp']) {
      const depth = ([x]) =>
        mode === 'clear' ? 8 : mode === 'own' ? 1 : mode === 'ramp' ? 1.95 : x < 0.502 ? 1 : 8;
      lookups.push({ uv, gain, mode, lookup: hazeLookup(sample, gain, [1, 2], uv, depth, 0.1) });
    }
}
console.log(JSON.stringify({ rays, lookups }));
