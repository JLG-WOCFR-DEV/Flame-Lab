// C181: pure inventory of the 13 recipes x 3 web engines x actions, plus desktop shells status and memory estimates.
// Usage: npm run c181:inventory [-- --out artifacts/refonte/C181]
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PRESETS, presetSupportsPaddle } from '../../src/core/presets.ts';
import { TSL_ONLY_PRESETS } from '../../src/core/engine/select.ts';
import { RENDER_PROFILES, RENDER_PROFILE_IDS } from '../../src/core/renderProfiles.ts';
import { CARRIED_TOOL, TOOLS } from '../../src/core/tools.ts';
import { GRID_TIERS, createGridSpec, estimateSolverBytes } from '../../src/core/sim/gridSpec.ts';
import { spectacleScore } from '../../src/app/studioSpectacle.ts';

const { values } = parseArgs({ options: { out: { type: 'string', default: 'artifacts/refonte/C181' } } });
const outDir = resolve(values.out);
await mkdir(outDir, { recursive: true });

const engines = ['tsl', 'approx', 'wasm'];
const toolIds = [...TOOLS.map((t) => t.id), CARRIED_TOOL.id];

function safeCmd(cmd, args) {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
}

const matrix = PRESETS.map((preset) => {
  const firstPerson = Boolean(preset.firstPerson);
  const paddleOk = presetSupportsPaddle(preset);
  const scoreOk = Boolean(spectacleScore(preset.id, false));
  const wasmBlocked = TSL_ONLY_PRESETS.has(preset.id);
  const hasLogs = preset.id === 'bois';
  const waterSurface = preset.brushes[0]?.id === 'nappe'
    || preset.props.some((prop) => prop.model === 'buche' || prop.solid.combustible);

  const byEngine = {};
  for (const engine of engines) {
    const recipeStatus = engine === 'wasm' && wasmBlocked ? 'refused'
      : engine === 'approx' ? 'simplified' : 'available';
    const actions = {};
    for (const id of toolIds) {
      if (id === 'porte' && !firstPerson) actions[`tool:${id}`] = 'refused';
      else if (engine === 'wasm' && (wasmBlocked || id === 'porte')) actions[`tool:${id}`] = 'refused';
      else if (engine === 'approx') actions[`tool:${id}`] = 'simplified';
      else actions[`tool:${id}`] = 'available';
    }
    actions['aim:water-surface'] = engine === 'tsl' && waterSurface ? 'available'
      : engine === 'tsl' ? 'simplified'
      : engine === 'approx' ? 'simplified' : 'refused';
    actions['feature:foyer-buches'] = engine === 'tsl' && hasLogs ? 'available' : 'refused';
    actions['feature:papier'] = engine === 'tsl' && hasLogs ? 'available' : 'refused';
    actions['feature:smoke-look'] = engine === 'tsl' ? 'available' : 'refused';
    actions['feature:palette'] = engine === 'tsl' && paddleOk ? 'available' : 'refused';
    actions['feature:grimoire'] = engine === 'wasm' || firstPerson ? 'refused'
      : engine === 'approx' ? 'simplified' : 'available';
    actions['feature:pyro'] = engine === 'tsl' && !firstPerson ? 'available' : 'refused';
    actions['feature:workshop'] = engine === 'tsl' && !firstPerson ? 'available' : 'refused';
    actions['feature:spectacle'] = !scoreOk ? 'refused'
      : engine === 'wasm' ? 'refused'
      : engine === 'approx' ? 'simplified' : 'available';
    actions['export:photo'] = engine === 'wasm' && wasmBlocked ? 'refused' : 'available';
    actions['export:clip'] = engine === 'wasm' && wasmBlocked ? 'refused' : 'available';
    actions['export:sheet'] = engine === 'tsl' ? 'available' : 'refused';

    byEngine[engine] = { recipe: recipeStatus, actions };
  }

  return {
    id: preset.id,
    label: preset.label,
    worldHeight: preset.worldHeight,
    aspect: preset.aspect ?? [1, 2, 1],
    firstPerson,
    paddleSupported: paddleOk,
    smokeLookDefault: Boolean(preset.smokeLook),
    solidFuel: Boolean(preset.solidFuel),
    collapse: Boolean(preset.collapse),
    embers: Boolean(preset.embers?.rate),
    show: Boolean(preset.show),
    engines: byEngine,
  };
});

const memoryEstimates = {};
for (const preset of PRESETS) {
  memoryEstimates[preset.id] = {};
  for (const tier of GRID_TIERS) {
    const grid = createGridSpec(tier, preset.worldHeight, preset.aspect);
    memoryEstimates[preset.id][tier] = {
      dims: grid.dims,
      cellCount: grid.cellCount,
      cellSizeM: Number(grid.cellSize.toFixed(6)),
      estimatedSolverBytes: estimateSolverBytes(grid.dims),
      estimatedSolverMiB: Number((estimateSolverBytes(grid.dims) / (1024 * 1024)).toFixed(2)),
    };
  }
}

const statusJson = JSON.parse(await readFile(new URL('../../project-status.json', import.meta.url), 'utf8'));
const shells = {
  electron: { status: 'shipped-local', qualification: statusJson.backends.FlameCoreV2.engines.electronShell?.qualification ?? 'dev+local-adhoc-macos' },
  gpui: { status: 'experimental-candidate', qualification: 'offscreen + build only; windowed cadence awaiting C132' },
  nsh: { status: 'experimental-sibling', qualification: 'untested on current cycle; Linux/Vulkan and macOS prototype' },
};

const inventory = {
  schemaVersion: 1,
  lot: 'C181',
  generatedAt: new Date().toISOString(),
  recipesCount: PRESETS.length,
  engines,
  profiles: RENDER_PROFILE_IDS.map((id) => ({
    id,
    label: RENDER_PROFILES[id].label,
    approximated: RENDER_PROFILES[id].approximated,
    recommendedTier: RENDER_PROFILES[id].recommendedTier,
    renderScale: RENDER_PROFILES[id].renderScale,
    raySteps: RENDER_PROFILES[id].raySteps,
    detailOctaves: RENDER_PROFILES[id].detailOctaves,
    detailLattice: RENDER_PROFILES[id].detailLattice,
    pressureCycles: RENDER_PROFILES[id].pressureCycles,
  })),
  matrix,
  memoryEstimates,
  desktopShells: shells,
};

const manifest = {
  schemaVersion: 1,
  lot: 'C181',
  generatedAt: inventory.generatedAt,
  commit: safeCmd('git', ['rev-parse', 'HEAD']),
  branch: safeCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
  dirty: safeCmd('git', ['status', '--porcelain'])?.split('\n').filter(Boolean) ?? [],
  host: {
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cpuModel: os.cpus()[0]?.model ?? null,
    cores: os.cpus().length,
    memoryGiB: Number((os.totalmem() / 2 ** 30).toFixed(2)),
    loadAvg: os.loadavg(),
  },
  versions: {
    node: process.version,
    rustc: safeCmd('rustc', ['+stable', '-V']),
    cargo: safeCmd('cargo', ['+stable', '-V']),
  },
  missingMachines: [
    'real-mobile-device',
    'low-end-laptop-without-webgpu',
    'windows-jeje-12900k-rtx-4080',
    'linux-omarchy-vulkan',
  ],
};

await writeFile(join(outDir, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`[c181:inventory] ${PRESETS.length} recettes × ${engines.length} moteurs → ${outDir}/inventory.json & manifest.json`);
