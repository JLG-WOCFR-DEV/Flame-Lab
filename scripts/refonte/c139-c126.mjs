// Feed C126's four archived (or freshly reacquired) raw inputs through native Metal.
// Only ray distance survives in the C126 archive. Its FP16 distance and cosine
// reconstruct view depth at each quarter-size texel, not full-resolution depth.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { compareHaze, hazeRays } from './c126-heat-haze-verdict.mjs';
import { CORRUPTIONS } from './c126-heat-haze-parity.mjs';

export function c126Cases(source, judge) {
  const root = resolve(import.meta.dirname, '../../artifacts/refonte/C139/c126');
  const results = [];
  for (const id of ['bois', 'piece', 'brasier', 'bougie']) {
    const raw = JSON.parse(readFileSync(join(source, 'raw-' + id + '.json')));
    const dir = join(root, id);
    if (!judge) {
      mkdirSync(dir, { recursive: true });
      const { world, projection, position } = raw.camera;
      assert.deepEqual(projection.slice(8, 10), [0, 0]);
      const pose = {
        position,
        target: position.map((v, j) => v - world[8 + j]),
        fov: (2 * Math.atan(1 / projection[5]) * 180) / Math.PI,
      };
      writeFileSync(
        join(dir, 'meta.json'),
        JSON.stringify({ pose, canvas: raw.canvas, preset: raw.preset, dims: raw.dims }),
      );
      const heat = new Float16Array(raw.heat.values.length * 4);
      raw.heat.values.forEach((v, j) => {
        heat[j * 4 + 1] = v;
      });
      writeFileSync(join(dir, 'scalars.bin'), new Uint8Array(heat.buffer));
      const [w, h] = raw.field.size,
        depth = new Float32Array(w * h);
      const { directions, forward } = hazeRays(raw.camera, w, h);
      const { near, far } = raw.scene;
      for (let j = 0; j < w * h; j++) {
        const cosine = forward.reduce((sum, v, k) => sum + v * directions[3 * j + k], 0);
        const z = raw.march.values[j * 4] * cosine;
        depth[j] = z > 0 ? Math.max(0, Math.min(1, (far * (1 - near / z)) / (far - near))) : 1;
      }
      writeFileSync(join(dir, 'depth.bin'), new Uint8Array(depth.buffer));
    } else {
      const buf = readFileSync(join(dir, 'native-field.bin'));
      raw.field.values = Float32Array.from(new Float16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
      const result = compareHaze(raw);
      const rejected = [];
      for (const [name, mutate] of Object.entries(CORRUPTIONS)) {
        const bad = structuredClone(raw);
        mutate(bad);
        if (!compareHaze(bad).pass) rejected.push(name);
      }
      results.push({ id, result, rejected });
      console.log(
        id,
        result.disagreeing,
        result.budget,
        result.moments.disagreeing,
        result.moments.budget,
        rejected.length,
        result.failures,
      );
    }
  }
  if (judge) {
    writeFileSync(join(root, 'verdict.json'), JSON.stringify(results, null, 2) + '\n');
    assert.ok(results.every((v) => v.result.pass && v.rejected.length === Object.keys(CORRUPTIONS).length));
  }
}
