import assert from 'node:assert/strict';
import { detectorFor, PNG, warm } from './first-pixel-analysis.mjs';

// Integrate display luminance on warm pixels. The green floor rejects the red
// coal bed in Brasier. Fumée has a much dimmer source, as in the C22 detector.
export function measureFlame(png, recipe) {
  const { width, height, data } = PNG.sync.read(png);
  // The arena has two small braziers near the edge of the view.
  const arena = recipe === 'arene';
  const detector = detectorFor(arena ? 'fumee' : recipe);
  const minGreen = recipe === 'brasier' ? 105 : 0;
  const rows = [];
  let luminance = 0;
  let weightedX = 0;
  for (let y = Math.floor(height * 0.2); y < height * (arena ? 0.9 : 0.75); y++) {
    for (let x = Math.floor(width * (arena ? 0.03 : 0.14)); x < width * (arena ? 0.97 : 0.86); x++) {
      const i = 4 * (y * width + x);
      if (data[i + 1] < minGreen || !warm(data, i, detector)) continue;
      const light = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      luminance += light;
      weightedX += x * light;
      rows.push(y);
    }
  }
  const row = (p) => rows[Math.floor((rows.length - 1) * p)] ?? 0;
  return { luminance: Math.round(luminance), height: row(0.95) - row(0.05),
    centroidX: luminance ? weightedX / luminance : 0, pixels: rows.length };
}

export function representative(samples) {
  const sorted = [...samples].sort((a, b) => a.flame.luminance - b.flame.luminance);
  return sorted[Math.floor(sorted.length / 2)];
}

export function checkStorm(opening, storm, recipe, minimum) {
  assert.ok(opening.pixels > 0, `${recipe}: témoin chaud absent`);
  const gain = storm.luminance / opening.luminance;
  assert.ok(gain >= minimum, `${recipe}: Tempête ne garde que ${Math.round(gain * 100)} % de luminance`);
  return gain;
}

export function checkRecovery(opening, end) {
  for (const key of ['luminance', 'height']) {
    const gain = end[key] / opening[key];
    assert.ok(gain >= 0.65 && gain <= 1.55, `Brasier: reprise ${key} à ${Math.round(gain * 100)} % du départ`);
  }
}

// Freeze only the test clock while capturing a render and reading a heat field.
// This diagnostic is outside the runtime loop, on the same owned device.
export async function flameFrame(page, recipe, { heat = false, emission = false, clean = true } = {}) {
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    core.stop();
    core.renderFrame();
  });
  try {
    const bytes = await page.screenshot(clean ? { style: '.studio > :not(.viewport) { visibility: hidden !important; }' } : {});
    const state = await page.evaluate(async ({ heat, emission }) => {
      const core = window.__FLAME_CORE__;
      const time = core.solver?.simulationTime ?? core.simulationTime;
      if (!heat && !emission) return { time };
      if (core.puffHeat) {
        let peakHeat = 0;
        for (let i = 0; i < core.puffHeat.length; i++) if (core.puffActive[i]) peakHeat = Math.max(peakHeat, core.puffHeat[i]);
        return { time, peakHeat };
      }
      const { installTslDiagnostics } = await import('/src/core-app/traceTsl.ts');
      const { emissionIntensity, blueIntensity } = await import('/src/core/render/flameShading.ts');
      const diagnostics = installTslDiagnostics(core);
      try {
        const { scalars } = await diagnostics.readField();
        const values = new Float16Array(scalars.buffer, scalars.byteOffset, scalars.byteLength / 2);
        let peakHeat = 0;
        let emitted = 0;
        const params = core.renderParams;
        for (let i = 1; i < values.length; i += 4) {
          peakHeat = Math.max(peakHeat, values[i]);
          if (emission && (values[i] > params.heatFloor || values[i + 2] > 0)) {
            emitted += emissionIntensity(values[i], values[i + 1], params) + blueIntensity(values[i + 2], values[i + 1], params);
          }
        }
        return { time, peakHeat, emitted };
      } finally { diagnostics.dispose(); }
    }, { heat, emission });
    return { bytes, flame: measureFlame(bytes, recipe), ...state };
  } finally { await page.evaluate(() => window.__FLAME_CORE__.start()); }
}
