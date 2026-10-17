/**
 * Flame Core v2 test bench (core.html): recipes, grid tier, four tools and
 * live metrics. Deliberately framework-free; the product shell lives in
 * src/app (Codex lot). Query: ?preset=bougie&tier=L
 */
import { FlameCore } from '../core/FlameCore.ts';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { GRID_TIERS, type GridTier } from '../core/sim/gridSpec.ts';
import { TOOLS, createToolBrushes, type ToolId } from '../core/tools.ts';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const status = document.getElementById('status') as HTMLDivElement;
const presetBar = document.getElementById('presets') as HTMLElement;
const toolBar = document.getElementById('tools') as HTMLElement;
const hud = document.getElementById('hud') as HTMLDivElement;

const query = new URLSearchParams(location.search);
const initialPreset = (PRESETS.some((p) => p.id === query.get('preset')) ? query.get('preset') : 'bois') as PresetId;
const initialTier = (GRID_TIERS.includes(query.get('tier') as GridTier) ? query.get('tier') : 'M') as GridTier;

async function main(): Promise<void> {
  let core: FlameCore;
  try {
    core = await FlameCore.create({
      canvas,
      preset: initialPreset,
      tier: initialTier,
      onDeviceLost: (message) => { status.textContent = `GPU perdu : ${message}`; status.style.display = 'grid'; },
    });
  } catch (error) {
    status.textContent = `Impossible de démarrer : ${error instanceof Error ? error.message : String(error)}`;
    return;
  }
  (window as unknown as { __FLAME_CORE__?: FlameCore }).__FLAME_CORE__ = core;

  const presetButtons = PRESETS.map((preset) => {
    const button = document.createElement('button');
    button.textContent = preset.label;
    button.title = preset.description;
    button.setAttribute('aria-pressed', String(preset.id === core.presetId));
    button.addEventListener('click', () => {
      core.setPreset(preset.id);
      presetButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(PRESETS[i].id === preset.id)));
    });
    presetBar.append(button);
    return button;
  });
  const tierSelect = document.createElement('select');
  tierSelect.setAttribute('aria-label', 'Résolution de grille');
  for (const tier of GRID_TIERS) tierSelect.append(new Option(`Grille ${tier}`, tier, tier === core.gridTier, tier === core.gridTier));
  tierSelect.addEventListener('change', () => core.setTier(tierSelect.value as GridTier));
  const resetButton = document.createElement('button');
  resetButton.textContent = 'Réinitialiser';
  resetButton.addEventListener('click', () => core.resetSimulation());
  presetBar.append(tierSelect, resetButton);

  let tool: ToolId = 'none';
  const toolButtons = TOOLS.map((entry) => {
    const button = document.createElement('button');
    button.textContent = entry.label;
    button.title = entry.hint;
    button.setAttribute('aria-pressed', String(entry.id === tool));
    button.addEventListener('click', () => {
      tool = entry.id;
      core.controls.enabled = tool === 'none';
      toolButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(TOOLS[i].id === tool)));
    });
    toolBar.append(button);
    return button;
  });

  let pointerDown = false;
  const aim = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const point = core.pickWorld(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const forward = core.camera.getWorldDirection(core.camera.position.clone());
    core.setToolBrushes(point ? createToolBrushes(tool, {
      point,
      cameraForward: [forward.x, forward.y, forward.z],
      domainHeight: core.solverForTools.bounds.size.y,
    }) : []);
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (tool === 'none') return;
    pointerDown = true;
    canvas.setPointerCapture(event.pointerId);
    aim(event);
  });
  canvas.addEventListener('pointermove', (event) => { if (pointerDown) aim(event); });
  const release = () => { pointerDown = false; core.setToolBrushes([]); };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  let hudFrame = 0;
  core.onMetrics((m) => {
    if (status.style.display !== 'none' && m.simulationTime > 0.05) status.style.display = 'none';
    if ((hudFrame++ & 15) !== 0) return;
    hud.textContent = [
      `${m.fps.toFixed(0)} fps · ${m.frameIntervalMs.toFixed(1)} ms`,
      `CPU ${m.cpuFrameMs.toFixed(2)} ms · ${m.substeps} pas`,
      `grille ${m.tier} ${m.dims.join('×')}`,
      `${m.dispatchesPerStep} dispatches/pas`,
      `t = ${m.simulationTime.toFixed(1)} s`,
    ].join('\n');
  });
  core.start();
}

void main();
