import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createToolSession } from '../../src/core/tools.ts';
import { getPreset } from '../../src/core/presets.ts';
import { PaddleRunoff } from '../../src/core/paddleRunoff.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { WetFuel } from '../../src/core/sim/emitters.ts';
import { stepMetalHeat } from '../../src/core/render/heatedMetal.ts';

const fixture = new URL('../../crates/flame-core/tests/fixtures/c141b-water.json', import.meta.url);

function trace(paddle, enabled) {
  const source = getPreset('brasier');
  const grid = createGridSpec('S', source.worldHeight, source.aspect);
  const [width, height, depth] = grid.worldSize;
  const scale = Math.min(width / 1.65, height / 2.4, depth / 1.25);
  const pose = {
    center: [0, 0.9, 0], angle: 0.65,
    halfSize: [0.32 * scale, Math.max(grid.cellSize, 0.045 * scale), 0.22 * scale],
  };
  const runoff = new PaddleRunoff();
  const wet = new WetFuel();
  const session = createToolSession();
  const dt = 1 / 60;
  const records = [];
  let temperature = 1;
  const thermal = new Float64Array(24 * 16).fill(1);
  // Distances from the 384 TS texel centres to the aimed vertical capsule.
  const [hx, hy, hz] = pose.halfSize;
  const coverage = thermal.map((_, i) => {
    const x = ((i % 24 + 0.5) / 12 - 1) * hx;
    const z = ((Math.floor(i / 24) + 0.5) / 8 - 1) * hz;
    const y = Math.sin(pose.angle) * x;
    const dy = y - Math.min(source.worldHeight * 0.065, Math.max(0, y));
    const distance = Math.hypot(Math.cos(pose.angle) * x, dy, z);
    const reach = source.worldHeight * (0.087 + 0.035) + hy;
    const t = Math.min(1, Math.max(0, (distance - reach / 2) / (reach / 2)));
    return 1 - t * t * (3 - 2 * t);
  });
  for (let tick = 1; tick <= 3720; tick++) {
    const jets = session.update(dt, {
      tool: 'eau', active: enabled && tick <= 120, room: 7,
      point: paddle ? pose.center : [0, 0.02, 0],
      cameraForward: [0, 0, -1], domainHeight: source.worldHeight,
    });
    if (paddle) runoff.step(pose, jets[0], dt, source.worldHeight);
    const reachingBed = runoff.intercepted ? runoff.impacts : [...jets, ...runoff.impacts];
    wet.apply(source.brushes[0], reachingBed, source.worldHeight, dt, (tick - 1) * dt);
    const flow = Math.min(1, (jets[0]?.strength ?? 0) / 7);
    temperature = stepMetalHeat(temperature, 0, dt, flow);
    if (paddle && tick <= 120) {
      for (let i = 0; i < thermal.length; i++) {
        thermal[i] = stepMetalHeat(thermal[i], 0, dt, flow * coverage[i]);
      }
    }
    if ([1, 25, 60, 120, 180, 3720].includes(tick)) {
      records.push({ paddle, enabled, tick, bed: [...wet.bed], steam: wet.steam.length, temperature,
        ...(paddle && tick <= 120 ? { thermal: Array.from(thermal) } : {}),
      });
    }
  }
  return records;
}

function vectors() {
  const records = [false, true].flatMap(paddle => [true, false].flatMap(enabled => trace(paddle, enabled)));
  return JSON.stringify(records) + '\n';
}

export function checkWaterVectors() {
  assert.equal(readFileSync(fixture, 'utf8'), vectors());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) writeFileSync(fixture, vectors());
  else checkWaterVectors();
}
