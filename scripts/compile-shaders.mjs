import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDirectory, '..');
const sourceDirectory = resolve(projectRoot, 'shaders');
const outputDirectory = resolve(projectRoot, 'src/shaders/generated');
const temporaryDirectory = resolve(projectRoot, '.shader-build');
const slangc = process.env.SLANGC || 'slangc';
const shaderNames = [
  'initialize_mac',
  'initialize_aux',
  'obstacle_sdf',
  'clear_r32_pair',
  'inject_mac',
  'cfl_reduce_mac',
  'cfl_reduce',
  'advect_face',
  'correct_face',
  'advect_scalars_bfecc',
  'correct_scalars_bfecc',
  'curl_mac',
  'apply_forces_mac',
  'divergence_mac',
  'pressure_smooth',
  'pressure_restrict',
  'pressure_prolong',
  'project_mac',
  'react_obstacle',
  'compose_mac',
];

rmSync(temporaryDirectory, { recursive: true, force: true });
mkdirSync(temporaryDirectory, { recursive: true });

for (const name of shaderNames) {
  const source = resolve(sourceDirectory, `${name}.slang`);
  const output = resolve(temporaryDirectory, `${name}.wgsl`);
  const args = [
    source,
    '-I',
    sourceDirectory,
    '-target',
    'wgsl',
    '-entry',
    'computeMain',
    '-stage',
    'compute',
    '-warnings-as-errors',
    'all',
    '-o',
    output,
  ];
  console.log(`[shader:build] ${slangc} ${args.join(' ')}`);
  const result = spawnSync(slangc, args, {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (result.error?.code === 'ENOENT') {
    console.error(
      '[shader:build] slangc introuvable. Définissez SLANGC=/chemin/vers/slangc.',
    );
    rmSync(temporaryDirectory, { recursive: true, force: true });
    process.exit(1);
  }
  if (result.error || result.status !== 0) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    process.exit(result.status ?? 1);
  }

  const generated = readFileSync(output, 'utf8');
  const marker = `// Generated runtime artifact. Canonical source: shaders/${name}.slang`;
  if (!generated.includes(marker)) {
    writeFileSync(output, `${marker}\n${generated}`);
  }
}

mkdirSync(outputDirectory, { recursive: true });
for (const name of shaderNames) {
  renameSync(
    resolve(temporaryDirectory, `${name}.wgsl`),
    resolve(outputDirectory, `${name}.wgsl`),
  );
}
rmSync(temporaryDirectory, { recursive: true, force: true });

const check = spawnSync(
  process.execPath,
  [resolve(scriptDirectory, 'check-generated-shaders.mjs')],
  { cwd: projectRoot, stdio: 'inherit' },
);
process.exit(check.status ?? 1);
