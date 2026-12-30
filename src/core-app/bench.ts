/**
 * Flame Core v2 test bench (core.html): recipes, grid tier, tools and
 * live metrics. Deliberately framework-free; the product shell lives in
 * src/app (Codex lot). Query: ?preset=bougie&tier=L
 */
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { ENGINE_PREFERENCE, requestedDetailFlow, requestedDetailNoise, requestedFireLight, requestedFoyer, requestedHdr, requestedHeatHaze, requestedPaper, requestedSmokeLook, requestedFlameSheets, requestedWoodLook, selectEngine } from '../core/engine/select.ts';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { GRID_TIERS, type GridTier } from '../core/sim/gridSpec.ts';
import { TOOLS, type ToolId } from '../core/tools.ts';
import { previewController } from './main.ts';
import type { BenchTrace } from './trace.ts';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const status = document.getElementById('status') as HTMLDivElement;
const presetBar = document.getElementById('presets') as HTMLElement;
const toolBar = document.getElementById('tools') as HTMLElement;
const hud = document.getElementById('hud') as HTMLDivElement;
const preview = document.getElementById('preview') as HTMLDivElement;
const startup = new AbortController();
let activeCore: FlameEngine | undefined;
let trace: BenchTrace | undefined;
window.addEventListener('pagehide', () => { trace?.dispose(); startup.abort(); activeCore?.dispose(); }, { once: true });

const query = new URLSearchParams(location.search);
const initialPreset = (PRESETS.some((p) => p.id === query.get('preset')) ? query.get('preset') : 'bois') as PresetId;
const initialTier = (GRID_TIERS.includes(query.get('tier') as GridTier) ? query.get('tier') : 'M') as GridTier;

export async function main(): Promise<void> {
  let core: FlameEngine;
  try {
    const selected = selectEngine(location.search, import.meta.env.DEV, () => localStorage.getItem(ENGINE_PREFERENCE), initialPreset);
    const factory = selected === 'wasm'
      ? (await import('../core/wasm/WasmFlameEngine.ts')).WasmFlameEngine
      : (await import('../core/FlameCore.ts')).FlameCore;
    core = await factory.create({
      canvas,
      preset: initialPreset,
      tier: initialTier,
      signal: startup.signal,
      onDeviceLost: (message) => { status.textContent = `GPU perdu : ${message}`; status.hidden = false; },
      // C125: `?fireLight=point|field`, as in the studio.
      ...(requestedFireLight(location.search) ? { fireLight: requestedFireLight(location.search)! } : {}),
      // C126: `?heatHaze=off|on`, likewise.
      ...(requestedHeatHaze(location.search) ? { heatHaze: requestedHeatHaze(location.search)! } : {}),
      // C127: `?detailNoise=volume|lattice`, likewise.
      ...(requestedDetailNoise(location.search) ? { detailNoise: requestedDetailNoise(location.search)! } : {}),
      // C167: `?detailFlow=off|on`, likewise.
      ...(requestedDetailFlow(location.search) ? { detailFlow: requestedDetailFlow(location.search)! } : {}),
      // C187: `?bois=c171|c187`, likewise.
      ...(requestedWoodLook(location.search) ? { woodLook: requestedWoodLook(location.search)! } : {}),
      // C178: `?fumee=on|off`, likewise.
      ...(requestedSmokeLook(location.search) ? { smokeLook: requestedSmokeLook(location.search)! } : {}),
      // `?hdr=on|off`; the bench compares images, so SDR unless asked.
      hdr: requestedHdr(location.search) ?? 'off',
      // C201: the bench compares fires, so every recipe keeps the studio floor there.
      ambience: 'studio',
    ...(requestedFlameSheets(location.search) ? { flameSheets: requestedFlameSheets(location.search)! } : {}),
      // F01: `?papier=on`, likewise.
      ...(requestedPaper(location.search) ? { paper: 'on' as const } : {}),
      // C171.1: `?foyer=temoin|temoin-froid`, likewise.
      ...(requestedFoyer(location.search) ? { foyer: requestedFoyer(location.search)! } : {}),
    });
    activeCore = core;
    if (!core.engineId) {
      const { FlameCore } = await import('../core/FlameCore.ts');
      if (!(core instanceof FlameCore)) throw new Error('Moteur du banc non identifié.');
      Object.defineProperty(core, 'engineId', { value: 'tsl', enumerable: true });
    }
    if (query.get('trace') === '1') {
      const { installBenchTrace } = await import('./trace.ts');
      trace = installBenchTrace(core, query);
      window.__FLAME_TRACE__ = trace;
    }
  } catch (error) {
    trace?.dispose();
    activeCore?.dispose();
    if (startup.signal.aborted) return;
    previewController.freeze();
    status.textContent = `Impossible de démarrer : ${error instanceof Error ? error.message : String(error)}`;
    return;
  }
  activeCore = core;
  (window as unknown as { __FLAME_CORE__?: FlameEngine }).__FLAME_CORE__ = core;

  let preparing = false;
  const rebuild = async (change: () => void) => {
    if (preparing) return;
    preparing = true;
    core.stop();
    preview.hidden = false;
    status.hidden = false;
    status.textContent = 'Préparation de la flamme…';
    presetBar.querySelectorAll('button, select').forEach((element) => { (element as HTMLButtonElement).disabled = true; });
    try {
      change();
      previewController.show(core.presetId);
      await core.warmup();
      core.start();
    } catch (error) {
      core.dispose();
      previewController.freeze();
      if (!startup.signal.aborted) status.textContent = `Impossible de préparer : ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      preparing = false;
      presetBar.querySelectorAll('button, select').forEach((element) => { (element as HTMLButtonElement).disabled = false; });
    }
  };

  const presetButtons = PRESETS.map((preset) => {
    const button = document.createElement('button');
    button.textContent = preset.label;
    button.title = preset.description;
    button.setAttribute('aria-pressed', String(preset.id === core.presetId));
    button.addEventListener('click', () => {
      void rebuild(() => {
        core.setPreset(preset.id);
        presetButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(PRESETS[i].id === preset.id)));
      });
    });
    presetBar.append(button);
    return button;
  });
  const tierSelect = document.createElement('select');
  tierSelect.setAttribute('aria-label', 'Résolution de grille');
  for (const tier of GRID_TIERS) tierSelect.append(new Option(`Grille ${tier}`, tier, tier === core.gridTier, tier === core.gridTier));
  tierSelect.addEventListener('change', () => { void rebuild(() => core.setTier(tierSelect.value as GridTier)); });
  const resetButton = document.createElement('button');
  resetButton.textContent = 'Réinitialiser';
  resetButton.addEventListener('click', () => core.resetSimulation());
  presetBar.append(tierSelect, resetButton);
  if (requestedPaper(location.search)) {
    const paperButton = document.createElement('button');
    paperButton.textContent = 'Jeter une feuille';
    paperButton.addEventListener('click', () => core.throwPaper?.());
    presetBar.append(paperButton);
  }

  let tool: ToolId = 'none';
  const toolButtons = TOOLS.map((entry) => {
    const button = document.createElement('button');
    button.textContent = entry.label;
    button.title = entry.hint;
    button.setAttribute('aria-pressed', String(entry.id === tool));
    button.addEventListener('click', () => {
      tool = entry.id;
      core.setToolInput(null);
      core.controls.enabled = tool === 'none';
      toolButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(TOOLS[i].id === tool)));
    });
    toolBar.append(button);
    return button;
  });

  let pointerDown = false;
  let lastAim: { point: [number, number, number]; cameraForward: [number, number, number] } | null = null;
  const aim = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const point = core.pickWorld(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    if (!point) return;
    const forward = core.camera.getWorldDirection(core.camera.position.clone());
    lastAim = { point: [...point], cameraForward: [forward.x, forward.y, forward.z] };
    core.setToolInput({ tool, active: true, ...lastAim });
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (tool === 'none') return;
    pointerDown = true;
    canvas.setPointerCapture(event.pointerId);
    aim(event);
  });
  canvas.addEventListener('pointermove', (event) => { if (pointerDown) aim(event); });
  // Releasing keeps the last aim so ramps and one-shot tails finish in place.
  const release = () => {
    pointerDown = false;
    core.setToolInput(lastAim ? { tool, active: false, ...lastAim } : null);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  let hudFrame = 0;
  let firstLiveFrame = true;
  core.onMetrics((m) => {
    if (!preparing && m.simulationTime >= 0.25) {
      preview.hidden = true;
      previewController.hide();
      status.hidden = true;
      if (firstLiveFrame) {
        firstLiveFrame = false;
        performance.mark('flame-core:bench:preview-hidden');
        if (performance.getEntriesByName('flame-core:bench:first-frame').length) {
          performance.measure('flame-core:bench:first-frame-to-live', 'flame-core:bench:first-frame', 'flame-core:bench:preview-hidden');
        }
      }
    }
    if ((hudFrame++ & 15) !== 0) return;
    const q = m.quality;
    const preparation = [core.startupTimings['renderer-init'], core.startupTimings['scene-setup'], core.startupPreparationMs];
    hud.textContent = [
      `${m.fps.toFixed(0)} fps · ${m.frameIntervalMs.toFixed(1)} ms`,
      `CPU ${m.cpuFrameMs.toFixed(2)} ms · ${m.substeps} pas`,
      `grille ${m.tier} ${m.dims.join('×')}`,
      `${m.dispatchesPerStep} dispatches/pas`,
      `${q.raySteps} pas de rayon · volume ${(q.renderScale * 100).toFixed(0)} % · pression ×${q.pressureCycles}`,
      q.suggestedTier ? `Grille ${q.suggestedTier} conseillée (choix manuel)` : 'Qualité visuelle adaptative',
      preparation.every(Number.isFinite) ? `préparation ${(preparation.reduce((a, b) => a + b, 0) / 1000).toFixed(2)} s` : 'préparation non mesurée',
      `t = ${m.simulationTime.toFixed(1)} s`,
    ].join('\n');
  });
  core.start();
}
