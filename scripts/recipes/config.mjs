// C37 image protocol. Coordinates are in the 1280×900 screenshot, DPR 1.
// Fixed front view makes the projected ceiling horizontal and keeps it visible.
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
export const RECIPES = {
  bougie: recipe(0.16, 515, [610, 485, 670, 515]),
  bois: recipe(1.8, 625, null),
  torche: recipe(1, 614, [590, 567, 690, 614]),
  // C128: the 64 × 112 × 64 cubic grid gives half-width and half-depth 32/112.
  // Reproject the base at the front of the fuel box (z = 0.45 m).
  brasier: recipe(3.6, 674, [560, 643, 720, 674], 2 / 7, 2 / 7),
  lance: recipe(3, 660, null, 0.4, 0.6),
  fumee: recipe(2.8, 660, null),
};
// Smoke is measured above the luminous body, excluding neutral white flame
// cores and bloom. Bougie's deliberately empty upper band is a negative control.
// Brasier's cutoff keeps the historical world height (~1.53 m at z = 0).
for (const [id, bottom] of Object.entries({ bougie: 400, bois: 480, torche: 470, brasier: 484, lance: 500, fumee: 610 })) {
  RECIPES[id].smokeRoi = [RECIPES[id].roi[0], 180, RECIPES[id].roi[2], bottom];
}
export const HIDE_UI = `body * { visibility: hidden !important; }
canvas#stage { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] *, #preview { visibility: hidden !important; }`;

export function benchUrl(port, id, engine, quality = QUALITY) {
  const url = new URL(`http://127.0.0.1:${port}/core.html`);
  for (const [key, value] of Object.entries({ preset: id, tier: TIER, trace: 1, traceGpu: 0,
    traceFreeze: 1, traceRaySteps: quality.raySteps, traceRenderScale: quality.renderScale,
    traceMaxSubsteps: quality.maxSubsteps, traceDpr: 1, traceWidth: 1280, traceHeight: 900 })) url.searchParams.set(key, String(value));
  if (engine !== undefined) url.searchParams.set('engine', engine);
  return url.href;
}
