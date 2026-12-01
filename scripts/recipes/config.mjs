// C37 image protocol. Coordinates are in the 1280×900 screenshot, DPR 1.
// Fixed front view makes the projected ceiling horizontal and keeps it visible.
import { readFileSync } from 'node:fs';

export const METHOD = 'C37-images-simulated-time-v1';
export const TIMES = [0.5, 1, 2, 3, 5, 8, 12, 20, 30, 40, 50, 60];
export const IDS = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'];
export const TIER = 'M';
export const VIEWPORT = { width: 1280, height: 900 };
export const FRAMING_OFFSET = 0;
export const QUALITY = { raySteps: 96, renderScale: 0.5, maxSubsteps: 1, pressureCycles: 1 };
// C47 ensembles: two fixed steps per rendered frame (bench and core cap), halving wall time.
export const ENSEMBLE_QUALITY = { ...QUALITY, maxSubsteps: 2 };
export const C25 = { flow: { buoyancy: 5.5, drag: 0.15 }, combustion: { fuelDissipation: 0.25 } };
const recipe = (height, bottom, base, halfDepth = 0.25, halfWidth = 0.25) => ({
  camera: { position: [0, height / 2, 2.8 * height], target: [0, height / 2, 0], fov: 40 },
  // Width/depth expressed in domain heights, independent of engine fields.
  domain: { height, halfWidth, halfDepth },
  roi: [Math.floor(640 - 450 * halfWidth / ((2.8 - halfDepth) * Math.tan(Math.PI / 9))) - 4,
    180, Math.ceil(640 + 450 * halfWidth / ((2.8 - halfDepth) * Math.tan(Math.PI / 9))) + 4, bottom],
  blueRoi: base,
  ceiling: [Math.floor(450 - 225 / ((2.8 - halfDepth) * Math.tan(Math.PI / 9))) - 3,
    Math.ceil(450 - 225 / ((2.8 + halfDepth) * Math.tan(Math.PI / 9))) + 3],
});

export function brasierCalibration(preset, { dims: [nx, ny, nz] }) {
  const height = preset.worldHeight;
  const fuel = preset.brushes.find(({ id }) => id === 'nappe');
  if (fuel?.shape !== 'box') throw new Error('Brasier : nappe de combustible attendue pour calibrer la zone bleue.');
  const focal = VIEWPORT.height / (2 * Math.tan(Math.PI / 9));
  const [x, y, z] = fuel.a;
  const [halfWidth, , halfDepth] = fuel.b;
  const scaleAtFuelFront = focal / (2.8 * height - z - halfDepth);
  const centreX = VIEWPORT.width / 2, centreY = VIEWPORT.height / 2;
  // C37 measurement envelope in metres: lateral margin and heights above the fuel source.
  const blueHalfWidth = halfWidth + 0.17;
  const bottom = Math.ceil(centreY + (height / 2 - y - 0.038) * scaleAtFuelFront);
  const base = [
    Math.floor(centreX + (x - blueHalfWidth) * scaleAtFuelFront),
    Math.floor(centreY + (height / 2 - y - 0.27) * scaleAtFuelFront),
    Math.ceil(centreX + (x + blueHalfWidth) * scaleAtFuelFront),
    bottom,
  ];
  const calibration = recipe(height, bottom, base, nz / (2 * ny), nx / (2 * ny));
  // Historical clean smoke cutoff at 1.53 m in the centre plane.
  calibration.smokeRoi = [calibration.roi[0], calibration.roi[1], calibration.roi[2],
    Math.ceil(centreY + (height / 2 - 1.53) * focal / (2.8 * height))];
  return calibration;
}

// Use the checked preset/grid exports so direct recipe scripts also work on Node 22.12.
// The CPU gate recalculates both against the live TypeScript preset and grid builder.
const readExport = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const { recipes: exportedPresets } = readExport('../../crates/flame-core/assets/recipes.json');
const { grids: exportedGrids } = readExport('../../crates/flame-core/assets/sim-cases.json');
export const RECIPES = {
  bougie: recipe(0.16, 515, [610, 485, 670, 515]),
  bois: recipe(1.8, 625, null),
  torche: recipe(1, 614, [590, 567, 690, 614]),
  brasier: brasierCalibration(exportedPresets.find(({ id }) => id === 'brasier'),
    exportedGrids.find(({ recipe, tier }) => recipe === 'brasier' && tier === TIER)),
  lance: recipe(3, 660, null, 0.4, 0.6),
  fumee: recipe(2.8, 660, null),
};
// Smoke is measured above the luminous body, excluding neutral white flame
// cores and bloom. Bougie's deliberately empty upper band is a negative control.
for (const [id, bottom] of Object.entries({ bougie: 400, bois: 480, torche: 470, lance: 500, fumee: 610 })) {
  RECIPES[id].smokeRoi = [RECIPES[id].roi[0], 180, RECIPES[id].roi[2], bottom];
}
export const HIDE_UI = `body * { visibility: hidden !important; }
canvas#stage { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] *, #preview { visibility: hidden !important; }`;

export function benchUrl(port, id, engine, quality = QUALITY) {
  const url = new URL(`http://127.0.0.1:${port}/core.html`);
  for (const [key, value] of Object.entries({ preset: id, tier: TIER, trace: 1, traceGpu: 0,
    traceFreeze: 1, traceRaySteps: quality.raySteps, traceRenderScale: quality.renderScale,
    traceMaxSubsteps: quality.maxSubsteps, traceDpr: 1, traceWidth: VIEWPORT.width, traceHeight: VIEWPORT.height })) url.searchParams.set(key, String(value));
  if (engine !== undefined) url.searchParams.set('engine', engine);
  return url.href;
}
