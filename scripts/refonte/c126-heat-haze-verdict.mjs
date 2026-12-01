// C126: verdict of the heat-haze parity check, a pure function of what was read back. No browser, no
// GPU: `scripts/test-core-render.mjs` feeds it mirror-built fields and corrupted copies of them.
//
// What is read back (c126-heat-haze-parity.mjs), per pixel of the deviation target:
//   field  RGBA  deviation on the camera's right and up axes, depth moment, weight
//   march  RGBA  the pass in its bench mode: scene distance, box entry, box exit, cosine (0: not drawn)
//   heat         the solver's heat, every cell
//
// The mirror decides alone which rays cross the box (camera matrices and box only) and what each one
// must hold; the pass's own mask is compared with it, never used to choose what is recomputed. The
// scene distance is the one input taken from the pass: it comes from the scene depth, which this check
// does not reproduce.
//
// Budgets are shares of what the mirror finds active, not of the image: a scene whose haze covers a
// thousand pixels may not hide a hundred wrong ones.
import * as THREE from 'three';
import { hazeBoxSpan, hazeGridSampler, hazeMarch } from '../../src/core/render/heatHaze.ts';

/** A pixel's deviation agrees within this share of the mirror's largest deviation… */
export const ABSOLUTE_SHARE = 0.01;
/** …or within this share of its own. */
export const RELATIVE = 0.03;
/**
 * Share of the mirror's active pixels allowed to disagree: those whose ray is cut by the scene inside the
 * gas, where the half-float scene distance moves the contact fade and the 24 samples.
 */
export const ACTIVE_SHARE = 0.02;
/** A ray whose path in the box is shorter than this many cells may be drawn or not (silhouette of the box). */
export const COVERAGE_CELLS = 1;
/** Box entry and exit agree within this share of their value (half-float storage). */
export const SPAN_RELATIVE = 2e-3;
/** The weight agrees within this share of the mirror's largest weight, or this share of its own. */
export const WEIGHT_ABSOLUTE_SHARE = 0.01;
export const WEIGHT_RELATIVE = 0.05;
/** The mean depth of the haze agrees within this many cells, where the weight is above WEIGHT_FLOOR of its maximum. */
export const DEPTH_CELLS = 3;
export const WEIGHT_FLOOR = 0.05;

const finiteAll = (values) => { for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false; return true; };

/** Camera axes, eye and the view ray through every pixel centre of a `w` × `h` target (row 0 at the top). */
export function hazeRays(camera, w, h) {
  const world = new THREE.Matrix4().fromArray(camera.world), inverseProjection = new THREE.Matrix4().fromArray(camera.projection).invert();
  const axis = (column) => new THREE.Vector3().setFromMatrixColumn(world, column).normalize().toArray();
  const origin = new THREE.Vector3().setFromMatrixPosition(world), point = new THREE.Vector3();
  const directions = new Float64Array(w * h * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    point.set(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2, 0.5).applyMatrix4(inverseProjection).applyMatrix4(world).sub(origin).normalize();
    directions.set([point.x, point.y, point.z], (y * w + x) * 3);
  }
  return { origin: origin.toArray(), right: axis(0), up: axis(1), forward: axis(2).map((v) => -v), directions };
}

/** Recompute every pixel of the deviation target from the heat grid and judge the target against it. */
export function compareHaze(out) {
  const [w, h] = out.field.size, [nx, ny, nz] = out.dims, cells = nx * ny * nz, pixels = w * h;
  const result = { size: [w, h], pixels, failures: [] };
  const fail = (reason) => { result.failures.push(reason); };
  // Shapes first: a truncated readback is not a field.
  if (out.heat.values.length !== cells || out.field.values.length !== pixels * 4 || out.march.values.length !== pixels * 4
    || out.march.size[0] !== w || out.march.size[1] !== h) { fail('tailles incohérentes'); result.pass = false; return result; }
  // Every value read back, sampled by a ray or not.
  result.finite = { heat: finiteAll(out.heat.values), field: finiteAll(out.field.values), march: finiteAll(out.march.values) };
  if (!result.finite.heat) fail('chaleur non finie');
  if (!result.finite.field) fail('cible de déviation non finie');
  if (!result.finite.march) fail('sortie de banc non finie');
  // Both moments are sums of non-negative terms.
  let negative = 0;
  for (let i = 0; i < pixels; i += 1) if (out.field.values[i * 4 + 2] < 0 || out.field.values[i * 4 + 3] < 0) negative += 1;
  result.negativeMoments = negative;
  if (negative > 0) fail(`${negative} pixels à moment négatif`);

  const heat = hazeGridSampler((x, y, z) => out.heat.values[(z * ny + y) * nx + x], out.dims);
  const { origin, right, up, forward, directions } = hazeRays(out.camera, w, h);
  const shortPath = COVERAGE_CELLS * out.cellSize;
  const cpu = new Array(pixels);
  let inBox = 0, drawnCount = 0, coverage = 0, span = 0, benchDrawn = true, deviationMax = 0, weightMax = 0;
  for (let i = 0; i < pixels; i += 1) {
    const direction = [directions[i * 3], directions[i * 3 + 1], directions[i * 3 + 2]];
    const [sceneT, near, far, cosine] = [out.march.values[i * 4], out.march.values[i * 4 + 1], out.march.values[i * 4 + 2], out.march.values[i * 4 + 3]];
    const ray = { origin, direction, right, up, forward, boxMin: out.boxMin, boxSize: out.boxSize, cellSize: out.cellSize, sceneT };
    // The mirror alone says whether this ray crosses the box.
    const box = hazeBoxSpan(ray), crosses = box.far > box.near, drawn = cosine !== 0;
    if (crosses) inBox += 1;
    if (drawn) {
      drawnCount += 1;
      // Bench mode: the cosine of the ray to the view axis, and an exit beyond the entry.
      if (!(cosine > 0.5 && cosine <= 1.001 && far >= near)) benchDrawn = false;
    }
    // A clear disagreement on the box: the path is longer than a silhouette graze.
    if (crosses !== drawn && Math.abs(box.far - box.near) >= shortPath) coverage += 1;
    if (crosses && drawn && (Math.abs(near - box.near) > SPAN_RELATIVE * Math.max(1, box.near) || Math.abs(far - box.far) > SPAN_RELATIVE * Math.max(1, box.far))) span += 1;
    cpu[i] = crosses ? hazeMarch(heat, ray) : { deviation: [0, 0], weight: 0, depthMoment: 0 };
    deviationMax = Math.max(deviationMax, Math.hypot(cpu[i].deviation[0], cpu[i].deviation[1]));
    weightMax = Math.max(weightMax, cpu[i].weight);
  }
  Object.assign(result, { inBox, drawn: drawnCount, coverageDisagreeing: coverage, spanDisagreeing: span, benchModeDrawn: benchDrawn && drawnCount > 0, deviationMax, weightMax });
  if (!result.benchModeDrawn) fail('mode de banc non dessiné');
  if (coverage > 0) fail(`${coverage} rayons en désaccord sur la boîte`);
  const spanBudget = Math.ceil(inBox * SPAN_RELATIVE);
  if (span > spanBudget) fail(`${span} entrées ou sorties de boîte en désaccord (budget ${spanBudget})`);

  // Deviation: every pixel of the image, judged against the mirror's own scale and support.
  let active = 0, disagreeing = 0, worst = 0, worstRelative = 0, weighted = 0, momentDisagreeing = 0, depthWorst = 0, weightWorstRelative = 0;
  const examples = [];
  for (let i = 0; i < pixels; i += 1) {
    const gpu = [out.field.values[i * 4], out.field.values[i * 4 + 1], out.field.values[i * 4 + 2], out.field.values[i * 4 + 3]], mirror = cpu[i];
    const mirrorSize = Math.hypot(mirror.deviation[0], mirror.deviation[1]);
    const difference = Math.hypot(gpu[0] - mirror.deviation[0], gpu[1] - mirror.deviation[1]);
    const size = Math.max(Math.hypot(gpu[0], gpu[1]), mirrorSize);
    if (mirrorSize > ABSOLUTE_SHARE * deviationMax) active += 1;
    if (difference > worst) worst = difference;
    // (Written so that a non-finite difference disagrees.)
    if (!(difference <= ABSOLUTE_SHARE * deviationMax || difference <= RELATIVE * size)) {
      disagreeing += 1;
      if (examples.length < 6) examples.push({ pixel: [i % w, Math.floor(i / w)], gpu: gpu.slice(0, 2).map((v) => +v.toFixed(4)), cpu: mirror.deviation.map((v) => +v.toFixed(4)), sceneT: out.march.values[i * 4] });
    } else if (size > 0.1 * deviationMax) worstRelative = Math.max(worstRelative, difference / size);
    // Moments: the weight everywhere, the mean depth where there is weight to divide by.
    const weightDifference = Math.abs(gpu[3] - mirror.weight);
    let wrong = !(weightDifference <= WEIGHT_ABSOLUTE_SHARE * weightMax || weightDifference <= WEIGHT_RELATIVE * Math.max(gpu[3], mirror.weight));
    if (mirror.weight > WEIGHT_FLOOR * weightMax) {
      weighted += 1;
      const depth = Math.abs(gpu[2] / gpu[3] - mirror.depthMoment / mirror.weight);
      if (!(depth <= DEPTH_CELLS * out.cellSize)) wrong = true;
      else depthWorst = Math.max(depthWorst, depth);
      if (!wrong) weightWorstRelative = Math.max(weightWorstRelative, weightDifference / mirror.weight);
    }
    if (wrong) momentDisagreeing += 1;
  }
  const budget = Math.ceil(active * ACTIVE_SHARE), momentBudget = Math.ceil(weighted * ACTIVE_SHARE);
  Object.assign(result, { active, disagreeing, budget, worst, worstRelative, examples,
    moments: { weighted, disagreeing: momentDisagreeing, budget: momentBudget, depthWorst, depthWorstCells: depthWorst / out.cellSize, weightWorstRelative } });
  if (!(deviationMax > 0) || active === 0) fail('aucune déviation dans le miroir : rien à comparer');
  if (disagreeing > budget) fail(`${disagreeing} déviations en désaccord (budget ${budget} pour ${active} pixels actifs)`);
  if (momentDisagreeing > momentBudget) fail(`${momentDisagreeing} moments en désaccord (budget ${momentBudget} pour ${weighted} pixels pesés)`);
  result.pass = result.failures.length === 0;
  return result;
}
