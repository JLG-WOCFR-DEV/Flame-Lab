import { prepareFlameShape } from './flame-shape-campaign.mjs';

const BASE = Object.freeze({
  enabled: true, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 12,
  heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false,
});

export function calibrationOptions(variant) {
  const options = { ...BASE };
  if (variant === 'off') options.enabled = false;
  else if (variant === 'lifetime') { /* transported life with zero outputs */ }
  else if (variant === 'long-life') options.lifespanSeconds = 2;
  else if (variant === 'outputs') Object.assign(options, { smokePerSecond: 0.8, heatStrengthPerSecond: 5 });
  else if (variant === 'expansion') options.expansionPerSecond = 0.3;
  else if (variant === 'shredding') options.shreddingPerSecond = 2;
  else if (variant === 'combined') Object.assign(options, {
    smokePerSecond: 0.8, heatStrengthPerSecond: 5, expansionPerSecond: 0.3, shreddingPerSecond: 2,
  });
  else throw new Error('Unknown calibration variant');
  return options;
}

export async function prepareCalibration(c, kind, variant) {
  await prepareFlameShape(c, kind);
  c.engine.applyCameraPose({
    position: kind === 'torch' ? [14, 10, 24] : [10, 9, 23],
    target: kind === 'torch' ? [0, 5, 0] : [1, 4, 0], fov: 42, freeFly: false,
  });
  c.engine.setFlameOptions(calibrationOptions(variant));
  if (kind === 'jet') c.engine.queueInteractionStroke({
    schemaVersion: 1, id: 'flame-calibration-jet-v1', kind: 'flamethrower',
    startedAtSimulationTime: 0, radius: 0.35, amountPerSecond: 1, seed: 20261010,
    points: [{ x: -3, y: 2, z: 0 }], direction: { x: 1, y: 0, z: 0 }, streamLength: 5, sustain: true,
  });
  c.calibration = { kind, variant, step: 0, dispatches: 0, elapsedMs: 0, emitting: true };
  await c.runtime.device.queue.onSubmittedWorkDone();
  c.render();
}

/** No rAF loop or readback: advance exactly the requested fixed substeps. */
export async function advanceCalibration(c, target) {
  const state = c.calibration;
  if (!state || !Number.isInteger(target) || target < state.step || target > 480) throw new Error('Invalid calibration checkpoint');
  const start = performance.now();
  while (state.step < target) {
    c.engine.updateTemporalUniforms(c.engine.simulationTime);
    state.dispatches += c.engine.encodeSimulationStep(c.controls);
    c.engine.simulationTime += 1 / 120;
    state.step++;
    if (state.step % 12 === 0) await c.runtime.device.queue.onSubmittedWorkDone();
    if (state.step === 360) {
      c.controls.emissionEnabled = false;
      c.engine.releaseInteractionSustain();
      c.engine.applyControls(c.controls, true);
      state.emitting = false;
    }
  }
  await c.runtime.device.queue.onSubmittedWorkDone();
  state.elapsedMs += performance.now() - start;
  c.render();
}

function encodeValues(values) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  const chunks = [];
  for (let start = 0; start < bytes.length; start += 32768) chunks.push(String.fromCharCode(...bytes.subarray(start, start + 32768)));
  return btoa(chunks.join(''));
}

/** The two reads belong to this explicit checkpoint, never to advanceCalibration. */
export async function captureCalibration(c) {
  const { engine: e, calibration: state } = c;
  if (!state) throw new Error('Calibration fixture not prepared');
  const dye = await c.read(e.dyeA), flame = await c.read(e.flameA);
  const stats = {
    invalid: 0, densityMin: Infinity, temperatureMin: Infinity, flameMin: Infinity, flameMax: 0,
    densitySum: 0, temperatureSum: 0, flameSum: 0, hotCells: 0, litCells: 0,
    hotMin: [...c.grid], hotMax: [-1, -1, -1],
  };
  for (let i = 0; i < flame.length; i++) {
    const density = dye[4 * i], temperature = dye[4 * i + 1], life = flame[i];
    if (!Number.isFinite(life) || !Number.isFinite(density) || !Number.isFinite(temperature)
      || !Number.isFinite(dye[4 * i + 2]) || !Number.isFinite(dye[4 * i + 3])) stats.invalid++;
    stats.densityMin = Math.min(stats.densityMin, density);
    stats.temperatureMin = Math.min(stats.temperatureMin, temperature);
    stats.flameMin = Math.min(stats.flameMin, life);
    stats.flameMax = Math.max(stats.flameMax, life);
    stats.densitySum += density; stats.temperatureSum += temperature; stats.flameSum += life;
    if (life > 0.01) stats.litCells++;
    if (temperature > 0.1) {
      stats.hotCells++;
      const p = [i % c.grid[0], Math.floor(i / c.grid[0]) % c.grid[1], Math.floor(i / (c.grid[0] * c.grid[1]))];
      for (let k = 0; k < 3; k++) { stats.hotMin[k] = Math.min(stats.hotMin[k], p[k]); stats.hotMax[k] = Math.max(stats.hotMax[k], p[k]); }
    }
  }
  return {
    ...state, simulationTime: e.simulationTime, options: { ...e.flameOptions }, stats,
    camera: e.getCameraPose(), domain: { center: e.volumeCenter.toArray(), size: e.volumeWorldSize.toArray() },
    renderControls: { raySteps: c.controls.raySteps, renderScale: c.controls.renderScale,
      pressureIterations: c.controls.pressureIterations },
    raw: { dye: encodeValues(dye), flame: encodeValues(flame) },
  };
}
