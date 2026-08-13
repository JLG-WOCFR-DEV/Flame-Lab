import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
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

const failures = [];
const sources = new Map();
const slangSources = new Map();

for (const name of shaderNames) {
  const path = resolve(root, 'src/shaders/generated', `${name}.wgsl`);
  const source = readFileSync(path, 'utf8');
  const slangSource = readFileSync(
    resolve(root, 'shaders', `${name}.slang`),
    'utf8',
  );
  sources.set(name, source);
  slangSources.set(name, slangSource);

  if (!/\[shader\(\"compute\"\)\]/.test(slangSource)) {
    failures.push(`${name}: attribut compute Slang absent`);
  }
  if (!/\[numthreads\(8,\s*8,\s*1\)\]/.test(slangSource)) {
    failures.push(`${name}: numthreads Slang 8 × 8 × 1 absent`);
  }
  if (!/vk::binding\(0,\s*0\)/.test(slangSource)) {
    failures.push(`${name}: binding uniforme Slang 0/0 absent`);
  }

  const required = [
    [
      'marqueur de source canonique',
      new RegExp(`Canonical source: shaders/${name}\\.slang`),
    ],
    [
      'uniforme principal en group 0 / binding 0',
      /@group\s*\(\s*0\s*\)\s*@binding\s*\(\s*0\s*\)[\s\S]*?var<uniform>/,
    ],
    ['champ de fond commun aligné sur SimulationParams Slang', /background:\s*vec4<f32>/],
    ['point d’entrée computeMain', /@compute[\s\S]*?fn\s+computeMain\s*\(/],
    ['workgroup 8 × 8 × 1', /@workgroup_size\s*\(\s*8\s*,\s*8\s*,\s*1\s*\)/],
  ];
  for (const [label, pattern] of required) {
    if (!pattern.test(source)) failures.push(`${name}: ${label}`);
  }

  const openingBraces = (source.match(/\{/g) ?? []).length;
  const closingBraces = (source.match(/\}/g) ?? []).length;
  const openingParens = (source.match(/\(/g) ?? []).length;
  const closingParens = (source.match(/\)/g) ?? []).length;
  if (openingBraces !== closingBraces) {
    failures.push(`${name}: accolades déséquilibrées (${openingBraces}/${closingBraces})`);
  }
  if (openingParens !== closingParens) {
    failures.push(`${name}: parenthèses déséquilibrées (${openingParens}/${closingParens})`);
  }
}

const requireIn = (name, label, pattern) => {
  const source = sources.get(name);
  if (!source || !pattern.test(source)) failures.push(`${name}: ${label}`);
};

const requireInSlang = (name, label, pattern) => {
  const source = slangSources.get(name);
  if (!source || !pattern.test(source)) failures.push(`${name}.slang: ${label}`);
};

requireIn('initialize_mac', 'topologie U/V/scalaires', /outputU[\s\S]*outputV[\s\S]*outputScalars/);
requireIn('obstacle_sdf', 'SDF analytique', /sceneSdf[\s\S]*roundedBoxSdf/);
requireIn('inject_mac', 'source elliptique adoucie', /local[\s\S]*envelope[\s\S]*length\s*\(/);
requireIn('inject_mac', 'source de suie dédiée modulée', /sootPattern[\s\S]*sootSource[\s\S]*params\.numerics\.z/);
requireInSlang('inject_mac', 'source de suie dédiée modulée', /sootPattern[\s\S]*sootSource[\s\S]*params\.numerics\.z/);
requireIn('cfl_reduce_mac', 'réduction 4 × 4 du champ MAC', /cellSpeed[\s\S]*start[\s\S]*\*\s*4/);
requireIn('cfl_reduce', 'réduction hiérarchique', /loadMaximum[\s\S]*\*\s*4/);
requireIn('advect_face', 'advection aller/retour paramétrée', /passParams[\s\S]*direction[\s\S]*backtraced/);
requireIn('correct_face', 'correction BFECC bornée', /correctedAt[\s\S]*sourceBounds[\s\S]*clamp/);
requireIn('correct_scalars_bfecc', 'BFECC scalaire borné', /correctedAt[\s\S]*sourceBounds[\s\S]*clamp/);
requireIn('apply_forces_mac', 'turbulence multi-échelle cohérente', /multiScaleTurbulence[\s\S]*coarse[\s\S]*detail[\s\S]*params\.numerics\.w[\s\S]*smokeWeight/);
requireInSlang('apply_forces_mac', 'turbulence multi-échelle cohérente', /multiScaleTurbulence[\s\S]*coarse[\s\S]*detail[\s\S]*params\.numerics\.w[\s\S]*smokeWeight/);
requireIn('divergence_mac', 'divergence sur faces MAC', /right\s*-\s*left[\s\S]*top\s*-\s*bottom/);
requireIn('pressure_smooth', 'lissage Jacobi pondéré', /candidate[\s\S]*mix\s*\(/);
requireIn('pressure_restrict', 'restriction du résidu', /residual[\s\S]*coarseRhs/);
requireIn('pressure_prolong', 'prolongation bilinéaire', /sampleCoarse[\s\S]*corrected/);
requireIn('project_mac', 'projection des faces U/V', /inputPressure[\s\S]*outputU[\s\S]*outputV/);
requireIn('react_obstacle', 'réaction fuel/O₂', /reacted[\s\S]*fuel[\s\S]*oxygen/);
requireIn('react_obstacle', 'production et persistance de suie 2D', /mix\(0\.08,0\.55[\s\S]*0\.045\+0\.25\*oxygen\*ignition/);
requireIn('compose_mac', 'sortie HDR RGBA16F', /texture_storage_2d<rgba16float,\s*write>/);
requireIn('compose_mac', 'diagnostics SDF/CFL/divergence', /mode==7u[\s\S]*mode==8u[\s\S]*mode==9u/);
requireIn('compose_mac', 'fumée froide et occlusion de l’émission', /smokeCool[\s\S]*smokeColor[\s\S]*emissionVisibility/);
requireIn('compose_mac', 'auto-ombre directionnelle de fumée', /sampleSoot[\s\S]*smokeSelfShadow[\s\S]*opticalDepth[\s\S]*params\.render\.w[\s\S]*smokeLight/);
requireInSlang('compose_mac', 'auto-ombre directionnelle de fumée', /sampleSoot[\s\S]*smokeSelfShadow[\s\S]*opticalDepth[\s\S]*params\.render\.w[\s\S]*smokeLight/);
requireIn('compose_mac', 'fond viewport linéaire paramétrable', /background:\s*vec4<f32>[\s\S]*params\.background\.rgb\s*\*\s*vignette\s*\*\s*trans/);
requireInSlang('compose_mac', 'fond viewport linéaire paramétrable', /params\.background\.rgb\s*\*\s*vignette\s*\*\s*trans/);

for (const name of ['compose_mac']) {
  const wgslTapCount = (sources.get(name)?.match(/\bsampleSoot\s*\(/g) ?? []).length - 1;
  const slangTapCount = (slangSources.get(name)?.match(/\bsampleSoot\s*\(/g) ?? []).length - 1;
  if (wgslTapCount !== 4 || slangTapCount !== 4) {
    failures.push(`${name}: auto-ombre attend exactement 4 taps Slang/WGSL (${slangTapCount}/${wgslTapCount})`);
  }
}

const solverSource = readFileSync(resolve(root, 'src/simulation/FlameMacSolver.ts'), 'utf8');
const panelSource = readFileSync(resolve(root, 'src/components/PlanarControlPanel.tsx'), 'utf8');
for (const [label, pattern] of [
  ['mapping uniforme sootSource → numerics.z', /controls\.sootSource[\s\S]*controls\.smokeTurbulence/],
  ['mapping uniforme smokeShadow → render.w', /controls\.smokeShadow/],
  ['buffer uniforme étendu à 11 float4', /PARAMETER_FLOAT_COUNT\s*=\s*44/],
  ['mapping RGB linéaire du fond', /backgroundColor\[0\][\s\S]*backgroundColor\[1\][\s\S]*backgroundColor\[2\]/],
]) {
  if (!pattern.test(solverSource)) failures.push(`FlameMacSolver: ${label}`);
}
for (const token of ['sootSource', 'smokeTurbulence', 'smokeShadow']) {
  if (!panelSource.includes(token)) failures.push(`PlanarControlPanel: contrôle ${token} absent`);
}

const joined = [...sources.values()].join('\n');
for (const [label, pattern] of [
  ['sorties storage RGBA16F', /texture_storage_2d<rgba16float,\s*write>/],
  ['sorties storage R32F', /texture_storage_2d<r32float,\s*write>/],
  ['écritures textureStore', /textureStore\s*\(/],
  ['lecture du maximum CFL 1 × 1', /textureLoad\s*\(\s*cflMaximum\s*,\s*vec2<i32>\s*\(\s*0\s*\)/],
]) {
  if (!pattern.test(joined)) failures.push(label);
}

// Safari/Metal WGSL is strict about reserved identifiers. Ban a few that have
// already broken Planar2D inject_mac on macOS Safari.
const reservedIdentifierPatterns = [
  ['identifiant réservé WGSL `target`', /\b(?:let|var|const)\s+target\b/],
  ['identifiant réservé WGSL `texture`', /\b(?:let|var|const)\s+texture\b/],
  ['identifiant réservé WGSL `sampler`', /\b(?:let|var|const)\s+sampler\b/],
];
for (const [label, pattern] of reservedIdentifierPatterns) {
  if (pattern.test(joined)) failures.push(label);
}
// Positive control: inject_mac must use a non-reserved name after the Safari fix.
requireIn('inject_mac', 'vitesse d’injection non réservée', /\blet\s+injectVelocity\b/);

if (failures.length > 0) {
  console.error('[shader:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `[shader:check] ${shaderNames.length} artefacts WGSL : contrats MAC, BFECC, CFL, SDF et multigrille confirmés.`,
);
