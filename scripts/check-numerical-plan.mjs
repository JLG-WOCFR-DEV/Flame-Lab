import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const viewport = readFileSync(
  resolve(root, 'src/components/FlameViewport.tsx'),
  'utf8',
);
const controlDefaults = readFileSync(
  resolve(root, 'src/components/planarControlPresets.ts'),
  'utf8',
);
const failures = [];

function numberFrom(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) {
    failures.push(`${label} introuvable`);
    return Number.NaN;
  }
  return Number(match[1]);
}

const width = numberFrom(
  viewport,
  /const SIMULATION_WIDTH = (\d+);/,
  'largeur',
);
const height = numberFrom(
  viewport,
  /const SIMULATION_HEIGHT = (\d+);/,
  'hauteur',
);
const cycles = numberFrom(
  controlDefaults,
  /multigridCycles:\s*(\d+),/,
  'cycles V par défaut',
);
const pre = numberFrom(controlDefaults, /preSmooth:\s*(\d+),/, 'pré-lissages');
const post = numberFrom(controlDefaults, /postSmooth:\s*(\d+),/, 'post-lissages');
const coarse = numberFrom(
  controlDefaults,
  /coarseSmooth:\s*(\d+),/,
  'lissages grossiers',
);

const pressureLevels = [];
let pressureWidth = width;
let pressureHeight = height;
while (Number.isFinite(pressureWidth) && Number.isFinite(pressureHeight)) {
  pressureLevels.push([pressureWidth, pressureHeight]);
  if (Math.min(pressureWidth, pressureHeight) <= 10) break;
  pressureWidth = Math.max(1, Math.ceil(pressureWidth / 2));
  pressureHeight = Math.max(1, Math.ceil(pressureHeight / 2));
}

const cflLevels = [];
let cflWidth = Math.max(1, Math.ceil(width / 4));
let cflHeight = Math.max(1, Math.ceil(height / 4));
while (Number.isFinite(cflWidth) && Number.isFinite(cflHeight)) {
  cflLevels.push([cflWidth, cflHeight]);
  if (cflWidth === 1 && cflHeight === 1) break;
  cflWidth = Math.max(1, Math.ceil(cflWidth / 4));
  cflHeight = Math.max(1, Math.ceil(cflHeight / 4));
}

const transitions = Math.max(pressureLevels.length - 1, 0);
const pressureDispatches =
  cycles *
  (transitions * (pre + 2) + coarse + transitions * (1 + post));
const nonPressureDispatches =
  1 + // injection
  cflLevels.length +
  6 + // BFECC u/v
  1 + // curl
  1 + // forces
  1 + // divergence
  1 + // projection
  3 + // BFECC scalaires
  1 + // réaction
  1; // composition
const totalDispatches = pressureDispatches + nonPressureDispatches;

if (width !== 768 || height !== 768) {
  failures.push(`grille attendue 768 × 768, obtenue ${width} × ${height}`);
}
if (pressureLevels.length !== 8) {
  failures.push(`${pressureLevels.length} niveaux pression, 8 attendus`);
}
if (cflLevels.length !== 5) {
  failures.push(`${cflLevels.length} niveaux CFL, 5 attendus`);
}
if (pressureDispatches !== 61) {
  failures.push(`${pressureDispatches} dispatches pression, 61 attendus`);
}
if (totalDispatches !== 82) {
  failures.push(`${totalDispatches} dispatches totaux, 82 attendus`);
}

if (failures.length > 0) {
  console.error('[numerics:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const format = (levels) => levels.map(([w, h]) => `${w}×${h}`).join(' → ');
console.log(`[numerics:check] pression ${format(pressureLevels)}`);
console.log(`[numerics:check] CFL ${format(cflLevels)}`);
console.log(
  `[numerics:check] réglage par défaut : ${pressureDispatches} pression + ${nonPressureDispatches} autres = ${totalDispatches} dispatches.`,
);
