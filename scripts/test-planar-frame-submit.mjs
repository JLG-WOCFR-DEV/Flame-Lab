/**
 * Behavioral + source contracts for the Planar uniform ring and one-submit frame.
 * No WebGPU device — offsets, bind layout and rollback path are checked statically.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  PLANAR_UNIFORM_SLOT_COUNT,
  PLANAR_UNIFORM_SLOT_STRIDE,
  PLANAR_UNIFORM_BUFFER_SIZE,
  planarUniformSlotOffset,
} = await import(pathToFileURL(join(root, 'src/simulation/gpuTextures.ts')).href);

assert.equal(PLANAR_UNIFORM_SLOT_STRIDE, 256, 'WebGPU minUniformBufferOffsetAlignment floor');
assert.equal(PLANAR_UNIFORM_SLOT_COUNT, 4, 'ring covers MAX_SUBSTEPS=3 plus one spare');
assert.equal(
  PLANAR_UNIFORM_BUFFER_SIZE,
  PLANAR_UNIFORM_SLOT_STRIDE * PLANAR_UNIFORM_SLOT_COUNT,
);
assert.deepEqual(
  [0, 1, 2, 3, 4, 5].map((slot) => planarUniformSlotOffset(slot)),
  [0, 256, 512, 768, 0, 256],
  'slot writes must land on 256-byte boundaries and wrap',
);
assert.equal(planarUniformSlotOffset(-1), 768);

const solverSource = await readFile(join(root, 'src/simulation/FlameMacSolver.ts'), 'utf8');
const viewportSource = await readFile(join(root, 'src/components/FlameViewport.tsx'), 'utf8');
const texturesSource = await readFile(join(root, 'src/simulation/gpuTextures.ts'), 'utf8');
const cflSource = await readFile(join(root, 'src/simulation/GpuCflController.ts'), 'utf8');
const pressureSource = await readFile(
  join(root, 'src/simulation/GpuMultigridPressureSolver.ts'),
  'utf8',
);

assert.match(texturesSource, /hasDynamicOffset:\s*Boolean\(options\.dynamicOffset\)/);
assert.match(solverSource, /uniformLayoutEntry\(0,\s*\{\s*dynamicOffset:\s*true\s*\}\)/);
assert.match(solverSource, /planarUniformBindResource\(this\.parameterBuffer\)/);
assert.match(solverSource, /writeBuffer\(\s*this\.parameterBuffer,\s*planarUniformSlotOffset/);
assert.match(solverSource, /setBindGroup\(0,\s*bindGroup,\s*\[this\.uniformDynamicOffset\(\)\]\)/);
assert.match(solverSource, /runFrame\(/);
assert.match(solverSource, /queue\.submit\(\[encoder\.finish\(\)\]\)/);
assert.match(
  solverSource,
  /One sub-step, one submit\. Rollback of `runFrame`/,
);
assert.match(cflSource, /setBindGroup\(0,\s*bindGroup,\s*\[uniformOffset\]\)/);
assert.match(pressureSource, /setBindGroup\(0,\s*bindGroup,\s*\[this\.activeUniformOffset\]\)/);

const viewportMax = /const MAX_SUBSTEPS = (\d+)/.exec(viewportSource);
assert.ok(viewportMax, 'MAX_SUBSTEPS declared in FlameViewport');
assert.ok(
  Number(viewportMax[1]) <= PLANAR_UNIFORM_SLOT_COUNT,
  'MAX_SUBSTEPS must fit in one uniform ring (one submit/frame)',
);
assert.match(viewportSource, /sim\.solver\.runFrame\(/);
assert.doesNotMatch(
  viewportSource,
  /sim\.solver\.step\(/,
  'the live rAF loop must not submit one command buffer per sub-step',
);
assert.match(
  viewportSource,
  /owned\.queue\.onSubmittedWorkDone\(\)[\s\S]{0,280}owned\.destroy\(\)/,
);

console.log(
  '[planar-frame-submit:behavior] anneau 256×4, offsets dynamiques, runFrame unique et drain unmount vérifiés.',
);
