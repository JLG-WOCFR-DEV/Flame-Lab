// C125: verdict of the decor light field's parity check, a pure function of the seven textures read
// back (c125-decor-light-parity.mjs). No browser, no GPU: `scripts/test-core-render.mjs` feeds it
// mirror-built fields and corrupted copies of them (C126 review, 1 December 2026).
//
// Each kernel is recomputed from what it reads, and nothing stored is its own reference: the emission
// from the solver's fields (heat, soot, solid mask), the clusters from the stored emission, the list from
// the stored clusters, the visibility from the stored cover and centres, the gather from all of them. The
// mirror alone decides what is compared. Every value read back must be finite. Budgets of disagreements
// (exact ties on a cell face, decided differently in single and double precision) are shares of the class
// the mirror defines: the pairs it sees lit, the pairs it sees hidden, the receivers it finds lit.
// Direction and distance of the gathered light enter the verdict: on four real scenes their worst
// differences were 5.8e-4 and 9.7e-4, the resolution of the half-float storage (2⁻¹¹ and 2⁻¹⁰).
import { BLACKBODY_LUT_SIZE, generateBlackbodyLut } from '../../src/shared/blackbody.ts';
import { blackbodyLutCoordinate, emissionIntensity } from '../../src/core/render/flameShading.ts';
import { decorCluster, decorEmissionCell, decorGather, decorLightList, decorLuma, decorVisibility, DECOR_LIGHT_CLUSTER, DECOR_LIGHT_MAX } from '../../src/core/render/decorLight.ts';

/** Largest share of the pairs of a class, and ten times that of the lit receivers, allowed to differ (exact ties on a cell face). */
export const TIE_SHARE = 1e-4;
/** Step of a subnormal half float (2⁻²⁴). */
export const HALF_FLOAT_STEP = 2 ** -24;
/** A direction component agrees within four steps of a half float near 1 (2⁻¹¹ each). */
export const DIRECTION_TOLERANCE = 2e-3;
/** The mean distance to the light agrees within four relative steps of a half float (2⁻¹⁰ each). */
export const DISTANCE_RELATIVE = 4e-3;

/**
 * A stored value agrees with its mirror within four relative steps of a half float (2⁻¹⁰ each), or two
 * steps of a subnormal one. Used for every component of the emission and of the clusters.
 */
export const STORED_RELATIVE = 4e-3;
/** Solid cover of an emission cell, and centre of a cluster: values in 0 … 1, within four half-float steps near 1. */
export const UNIT_TOLERANCE = 2e-3;
/** Share of the emitting cells allowed to differ from the emission mirror (none was seen on four real scenes). */
export const EMISSION_SHARE = 1e-3;

const finite = (values) => { for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false; return true; };
const stored = (gpu, mirror) => Math.abs(gpu - mirror) <= Math.max(STORED_RELATIVE * Math.max(Math.abs(gpu), Math.abs(mirror)), 2 * HALF_FLOAT_STEP);

/** The blackbody table as the renderer builds it, read as its sampler reads it: linear filter, texel centres, clamped edges. */
const LUT = generateBlackbodyLut();
export function blackbodyLutSample(coordinate, lut = LUT, size = BLACKBODY_LUT_SIZE) {
  const x = Math.min(size - 1, Math.max(0, coordinate * size - 0.5)), low = Math.floor(x), high = Math.min(size - 1, low + 1), f = x - low;
  return [0, 1, 2].map((a) => lut[low * 4 + a] * (1 - f) + lut[high * 4 + a] * f);
}
/**
 * What the sampler's own arithmetic may move a colour read in the table by, per channel, for a luminance
 * of 1: a GPU weighs the two texels with 8 fractional bits, so up to 1/256 of the largest difference
 * between two neighbouring entries (red 2.4e-4, green 7.2e-5, blue 2.4e-5). It matters for the blue of a
 * deep red, a ten-thousandth of the luminance, which no relative tolerance on the component covers.
 */
export const LUT_FILTER_STEP = [0, 1, 2].map((a) => {
  let step = 0;
  for (let i = 0; i + 1 < BLACKBODY_LUT_SIZE; i += 1) step = Math.max(step, Math.abs(LUT[(i + 1) * 4 + a] - LUT[i * 4 + a]));
  return step / 256;
});

/**
 * Mirror of the emission kernel AS STORED, for one block of fine cells. Scale and solid cover come from
 * decorEmissionCell (the mirror of src, tested in scripts/test-core-render.mjs); the colour is the one the
 * kernel reads: the blackbody TABLE at the emission-weighted mean coordinate, where decorEmissionCell
 * evaluates the blackbody itself. Both colours have a luminance of exactly 1, so the luminance of the
 * mirror's emission is the scale. (A test bounds the difference between the two colours.)
 */
export function decorEmissionStored(cells, blockWorld, params) {
  const exact = decorEmissionCell(cells, blockWorld, params);
  const scale = decorLuma(exact.rgb);
  if (!(scale > 0) || exact.rgb.some((v) => v >= DECOR_LIGHT_MAX)) return exact;
  let emission = 0, weighted = 0;
  for (const cell of cells) {
    const e = emissionIntensity(cell.heat, Math.max(cell.soot, 0), params) * (1 - Math.min(1, Math.max(0, cell.solid)));
    emission += e; weighted += e * blackbodyLutCoordinate(cell.heat, params);
  }
  const chroma = blackbodyLutSample(weighted / emission);
  return { rgb: chroma.map((c) => Math.min(DECOR_LIGHT_MAX, c * scale)), solid: exact.solid };
}

/** Recompute every kernel from the textures it reads and judge the field against the mirrors. */
export function compareField(out) {
  const [e0, e1, e2] = out.cellDims, [c0, c1, c2] = out.clusterDims, clusters = c0 * c1 * c2, n = DECOR_LIGHT_CLUSTER, cells = e0 * e1 * e2;
  const result = { failures: [] };
  const fail = (reason) => { result.failures.push(reason); };
  // Every texture, whole: a non-finite value compares false everywhere below and would pass unnoticed.
  result.finiteBy = Object.fromEntries(['emission', 'cover', 'power', 'centre', 'list', 'visibility', 'irradiance', 'direction'].map((name) => [name, finite(out[name])]));
  const fine = out.fine;
  if (!fine || !out.params) { fail('champs du solveur absents : le noyau d’émission ne peut pas être jugé'); result.pass = false; return result; }
  for (const name of ['heat', 'soot', 'solid']) result.finiteBy[name] = finite(fine[name]);
  result.finite = Object.values(result.finiteBy).every(Boolean);
  if (!result.finite) fail(`valeurs non finies : ${Object.entries(result.finiteBy).filter(([, ok]) => !ok).map(([name]) => name).join(', ')}`);
  const [f0, f1, f2] = fine.dims, fineCells = f0 * f1 * f2, s = out.block;
  if (out.emission.length !== cells * 3 || out.cover.length !== cells || out.power.length !== clusters * 4 || out.centre.length !== clusters * 3
    || out.irradiance.length !== cells * 4 || out.direction.length !== cells * 3
    || fine.heat.length !== fineCells || fine.soot.length !== fineCells || fine.solid.length !== fineCells
    || e0 !== Math.ceil(f0 / s) || e1 !== Math.ceil(f1 / s) || e2 !== Math.ceil(f2 / s)) { fail('tailles incohérentes'); result.pass = false; return result; }
  // Emission kernel: every cell of the field against its mirror, from the solver's own fields.
  const emission = { cells, emitting: 0, differing: 0, coverDiffering: 0, worstRelative: 0, coverWorst: 0, brightest: 0, examples: [] }, blockWorld = s * out.cellSize;
  for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
    const block = [];
    for (let k = 0; k < s; k += 1) for (let j = 0; j < s; j += 1) for (let i = 0; i < s; i += 1) {
      const fx = x * s + i, fy = y * s + j, fz = z * s + k;
      if (fx >= f0 || fy >= f1 || fz >= f2) continue; // the last block of an axis may be partial
      const at = (fz * f1 + fy) * f0 + fx;
      block.push({ heat: fine.heat[at], soot: fine.soot[at], solid: fine.solid[at] });
    }
    const mirror = decorEmissionStored(block, blockWorld, out.params), at = (z * e1 + y) * e0 + x;
    const gpu = [out.emission[at * 3], out.emission[at * 3 + 1], out.emission[at * 3 + 2]];
    if (Math.max(...mirror.rgb) > 2 * HALF_FLOAT_STEP) emission.emitting += 1;
    emission.brightest = Math.max(emission.brightest, decorLuma(mirror.rgb));
    // Each component within the storage tolerance, or within what the table's filter may move it by.
    const scale = decorLuma(mirror.rgb);
    if (!gpu.every((v, a) => stored(v, mirror.rgb[a]) || Math.abs(v - mirror.rgb[a]) <= LUT_FILTER_STEP[a] * scale)) {
      emission.differing += 1;
      if (emission.examples.length < 6) emission.examples.push({ cell: [x, y, z], gpu: gpu.map((v) => +v.toPrecision(5)), cpu: mirror.rgb.map((v) => +v.toPrecision(5)) });
    } else for (let a = 0; a < 3; a += 1) if (mirror.rgb[a] > 1e-3) emission.worstRelative = Math.max(emission.worstRelative, Math.abs(gpu[a] - mirror.rgb[a]) / mirror.rgb[a]);
    const cover = Math.abs(out.cover[at] - mirror.solid);
    if (!(cover <= UNIT_TOLERANCE)) emission.coverDiffering += 1; else emission.coverWorst = Math.max(emission.coverWorst, cover);
  }
  result.emission = emission;
  emission.budget = Math.ceil(emission.emitting * EMISSION_SHARE);
  if (emission.differing > emission.budget) fail(`émission : ${emission.differing} cellules en désaccord avec le miroir (budget ${emission.budget} pour ${emission.emitting} cellules qui émettent)`);
  if (emission.coverDiffering > 0) fail(`couverture solide : ${emission.coverDiffering} cellules en désaccord`);
  const solid = (x, y, z) => out.cover[(z * e1 + y) * e0 + x];
  const relative = (a, b) => Math.abs(a - b) / Math.max(1e-6, Math.abs(a), Math.abs(b));
  const emissionAt = (x, y, z) => (x < e0 && y < e1 && z < e2 ? [0, 1, 2].map((a) => out.emission[((z * e1 + y) * e0 + x) * 3 + a]) : null);
  const origin = (index) => [index % c0, Math.floor(index / c0) % c1, Math.floor(index / (c0 * c1))];
  const gpuClusters = Array.from({ length: clusters }, (_, index) => ({ rgb: [0, 1, 2].map((a) => out.power[index * 4 + a]), luma: out.power[index * 4 + 3],
    centre: [0, 1, 2].map((a) => out.centre[index * 3 + a]) }));
  // Clusters: the three colour components, the luminance and the centre of EVERY cluster, bright or faint,
  // against the mirror fed with the stored emission.
  result.clusters = { count: clusters, bright: 0, differing: 0, lumaWorstRelative: 0, colourWorstRelative: 0, centreWorst: 0, examples: [] };
  for (let index = 0; index < clusters; index += 1) {
    const o = origin(index), mirror = decorCluster((x, y, z) => emissionAt(o[0] * n + x, o[1] * n + y, o[2] * n + z)), gpu = gpuClusters[index];
    const agrees = gpu.rgb.every((v, a) => stored(v, mirror.rgb[a])) && stored(gpu.luma, mirror.luma) && gpu.centre.every((v, a) => Math.abs(v - mirror.centre[a]) <= UNIT_TOLERANCE);
    if (!agrees) {
      result.clusters.differing += 1;
      if (result.clusters.examples.length < 6) result.clusters.examples.push({ index, gpu: [...gpu.rgb, gpu.luma].map((v) => +v.toPrecision(5)), cpu: [...mirror.rgb, mirror.luma].map((v) => +v.toPrecision(5)) });
      continue;
    }
    if (mirror.luma > 1e-3) {
      result.clusters.bright += 1;
      result.clusters.lumaWorstRelative = Math.max(result.clusters.lumaWorstRelative, relative(gpu.luma, mirror.luma));
      for (let a = 0; a < 3; a += 1) if (mirror.rgb[a] > 1e-3) result.clusters.colourWorstRelative = Math.max(result.clusters.colourWorstRelative, relative(gpu.rgb[a], mirror.rgb[a]));
    }
    for (let a = 0; a < 3; a += 1) result.clusters.centreWorst = Math.max(result.clusters.centreWorst, Math.abs(gpu.centre[a] - mirror.centre[a]));
  }
  if (result.clusters.differing > 0) fail(`amas en désaccord : ${result.clusters.differing} (couleur, luminance ou centre)`);
  // The list as stored, without rounding: a count and indices are small integers, exact in half floats.
  const listed = out.list[0], gpuList = Number.isInteger(listed) && listed >= 0 ? out.list.slice(1, 1 + listed) : [];
  const mirrorList = decorLightList(clusters, (index) => gpuClusters[index]);
  result.list = { listed, same: JSON.stringify(gpuList) === JSON.stringify(mirrorList) };
  if (!result.list.same) fail('liste des lumières en désaccord');
  // Visibility of every (receiver, light the MIRROR lists) pair: a list cut short by the pass hides nothing.
  const visibility = { pairs: 0, hidden: 0, partial: 0, lit: 0, differing: 0, differingLit: 0, differingHidden: 0, worst: 0, examples: [] };
  if (out.visibility.length < cells * mirrorList.length) fail('visibilité trop courte pour la liste du miroir');
  else for (let slot = 0; slot < mirrorList.length; slot += 1) {
    const o = origin(mirrorList[slot]), to = o.map((v, a) => (v + gpuClusters[mirrorList[slot]].centre[a]) * n);
    for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
      const gpu = out.visibility[((z + slot * e2) * e1 + y) * e0 + x];
      const cpu = decorVisibility(solid, [x + 0.5, y + 0.5, z + 0.5], to, out.cellDims, out.block);
      const difference = Math.abs(gpu - cpu);
      visibility.pairs += 1; if (difference > visibility.worst) visibility.worst = difference;
      if (cpu === 0) visibility.hidden += 1; else { visibility.lit += 1; if (cpu < 1) visibility.partial += 1; }
      if (!(difference <= 2e-3)) {
        visibility.differing += 1; if (cpu === 0) visibility.differingHidden += 1; else visibility.differingLit += 1;
        if (visibility.examples.length < 6) visibility.examples.push({ slot, cell: [x, y, z], to: to.map((v) => +v.toFixed(4)), gpu: +gpu.toFixed(4), cpu: +cpu.toFixed(4) });
      }
    }
  }
  result.visibility = visibility;
  // A tie hides a pair the mirror sees or shows one it hides: each class has its own budget.
  if (visibility.differingLit > Math.ceil(visibility.lit * TIE_SHARE) || visibility.differingHidden > Math.ceil(visibility.hidden * TIE_SHARE)) {
    fail(`visibilité : ${visibility.differingLit} couples vus et ${visibility.differingHidden} couples cachés en désaccord`);
  }
  // A stored fluence under 6.1e-5 is a subnormal half float, in steps of 6e-8: two of those steps are
  // not a disagreement (a faint fire seen from far away, the Cabane at its start). Above, the fluence
  // agrees like every other stored value (4e-3; the first verdicts allowed 1 %, for a worst of 1.4e-3).
  const gather = { receivers: 0, lit: 0, fluenceDiffering: 0, fluenceWorstRelative: 0, fluenceBrightest: 0, directionOver: 0, directionWorst: 0, distanceOver: 0, distanceWorstRelative: 0 };
  for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
    const i = (z * e1 + y) * e0 + x;
    const mirror = decorGather([x, y, z], out.cellDims, out.block, out.cellSize, (index) => gpuClusters[index], solid, mirrorList);
    const f = Math.max(...[0, 1, 2].map((a) => (Math.abs(out.irradiance[i * 4 + a] - mirror.fluence[a]) <= HALF_FLOAT_STEP * 2 ? 0 : relative(out.irradiance[i * 4 + a], mirror.fluence[a]))));
    gather.receivers += 1;
    if (Math.max(...mirror.fluence) > HALF_FLOAT_STEP * 2) gather.lit += 1;
    gather.fluenceBrightest = Math.max(gather.fluenceBrightest, mirror.fluence[0]);
    if (!(f <= STORED_RELATIVE)) gather.fluenceDiffering += 1; else gather.fluenceWorstRelative = Math.max(gather.fluenceWorstRelative, f);
    // Mean distance to the light and mean direction of the light seen: what the surfaces read next to the fluence.
    const distance = relative(out.irradiance[i * 4 + 3], mirror.distance);
    if (!(distance <= DISTANCE_RELATIVE)) gather.distanceOver += 1; else gather.distanceWorstRelative = Math.max(gather.distanceWorstRelative, distance);
    const direction = Math.max(...[0, 1, 2].map((a) => Math.abs(out.direction[i * 3 + a] - mirror.direction[a])));
    if (!(direction <= DIRECTION_TOLERANCE)) gather.directionOver += 1; else gather.directionWorst = Math.max(gather.directionWorst, direction);
  }
  result.gather = gather;
  // A visibility tie moves the fluence, the direction and the distance of its receiver together.
  gather.budget = Math.ceil(gather.lit * TIE_SHARE * 10);
  if (gather.lit === 0) fail('aucun récepteur éclairé dans le miroir : rien à comparer');
  if (gather.fluenceDiffering > gather.budget) fail(`fluence : ${gather.fluenceDiffering} récepteurs en désaccord (budget ${gather.budget})`);
  if (gather.directionOver > gather.budget) fail(`direction : ${gather.directionOver} récepteurs en désaccord (budget ${gather.budget})`);
  if (gather.distanceOver > gather.budget) fail(`distance : ${gather.distanceOver} récepteurs en désaccord (budget ${gather.budget})`);
  result.pass = result.failures.length === 0;
  return result;
}
