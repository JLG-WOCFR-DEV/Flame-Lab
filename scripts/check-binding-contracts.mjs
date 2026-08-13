import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const U = 'uniform';
const T = 'sampled';
const R = 'storage:r32float';
const H = 'storage:rgba16float';

const contracts = {
  initialize_mac: [U, R, R, H],
  initialize_aux: [U, R, R, H],
  obstacle_sdf: [U, R],
  clear_r32_pair: [U, R, R],
  inject_mac: [U, T, T, T, T, R, R, H],
  cfl_reduce_mac: [U, T, T, T, R],
  cfl_reduce: [U, T, R],
  advect_face: [U, U, T, T, T, T, T, R],
  correct_face: [U, U, T, T, T, T, T, T, R],
  advect_scalars_bfecc: [U, U, T, T, T, T, T, H],
  correct_scalars_bfecc: [U, T, T, T, T, T, T, H],
  curl_mac: [U, T, T, T, R],
  apply_forces_mac: [U, T, T, T, T, T, T, R, R],
  divergence_mac: [U, T, T, T, R],
  pressure_smooth: [U, T, T, T, R],
  pressure_restrict: [U, T, T, T, T, R],
  pressure_prolong: [U, T, T, T, R],
  project_mac: [U, T, T, T, T, R, R],
  react_obstacle: [U, T, T, T, H],
  compose_mac: [U, T, T, T, T, T, T, T, H],
};

function classify(declaration) {
  if (/var<uniform>/.test(declaration)) return U;
  const storage = /texture_storage_2d<\s*([^,>]+)/.exec(declaration);
  if (storage) return `storage:${storage[1].trim()}`;
  if (/texture_2d</.test(declaration)) return T;
  return 'unknown';
}

const failures = [];
let maximumSampledTextures = 0;
let maximumStorageTextures = 0;

for (const [name, expected] of Object.entries(contracts)) {
  const source = readFileSync(
    resolve(root, 'src/shaders/generated', `${name}.wgsl`),
    'utf8',
  );
  const actual = [];
  const expression = /@group\s*\(\s*0\s*\)\s*@binding\s*\(\s*(\d+)\s*\)\s*([^;]+;)/g;
  for (const match of source.matchAll(expression)) {
    const binding = Number(match[1]);
    const category = classify(match[2]);
    actual[binding] = category;
  }

  if (actual.length !== expected.length) {
    failures.push(
      `${name}: ${actual.length} bindings détectés, ${expected.length} attendus`,
    );
  }
  for (let binding = 0; binding < expected.length; binding += 1) {
    if (actual[binding] !== expected[binding]) {
      failures.push(
        `${name}: binding ${binding} = ${String(actual[binding])}, ${expected[binding]} attendu`,
      );
    }
  }

  maximumSampledTextures = Math.max(
    maximumSampledTextures,
    expected.filter((category) => category === T).length,
  );
  maximumStorageTextures = Math.max(
    maximumStorageTextures,
    expected.filter((category) => category.startsWith('storage:')).length,
  );
}

const runtimeSource = readFileSync(
  resolve(root, 'src/gpu/createGpuRuntime.ts'),
  'utf8',
);
const sampledLimit = /maxSampledTexturesPerShaderStage:\s*(\d+)/.exec(
  runtimeSource,
)?.[1];
const storageLimit = /maxStorageTexturesPerShaderStage:\s*(\d+)/.exec(
  runtimeSource,
)?.[1];
if (!sampledLimit || Number(sampledLimit) < maximumSampledTextures) {
  failures.push(
    `limite sampled demandée ${String(sampledLimit)} < maximum shader ${maximumSampledTextures}`,
  );
}
if (!storageLimit || Number(storageLimit) < maximumStorageTextures) {
  failures.push(
    `limite storage demandée ${String(storageLimit)} < maximum shader ${maximumStorageTextures}`,
  );
}

if (failures.length > 0) {
  console.error('[bindings:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `[bindings:check] 20 layouts WGSL cohérents · maximum ${maximumSampledTextures} textures échantillonnées / ${maximumStorageTextures} storage textures.`,
);
