// C125: verdict of the decor light field's parity check, a pure function of the seven textures read
// back (c125-decor-light-parity.mjs). No browser, no GPU: `scripts/test-core-render.mjs` feeds it
// mirror-built fields and corrupted copies of them (C126 review, 1 December 2026).
//
// Each kernel is recomputed from the textures it reads; the mirror alone decides what is compared.
// Every value read back must be finite. Budgets of disagreements (exact ties on a cell face, decided
// differently in single and double precision) are shares of the class the mirror defines: the pairs it
// sees lit, the pairs it sees hidden, the receivers it finds lit. Direction and distance of the gathered
// light enter the verdict: on four real scenes their worst differences were 5.8e-4 and 9.7e-4, the
// resolution of the half-float storage (2⁻¹¹ and 2⁻¹⁰).
import { decorCluster, decorGather, decorLightList, decorVisibility, DECOR_LIGHT_CLUSTER } from '../../src/core/render/decorLight.ts';

/** Largest share of the pairs of a class, and ten times that of the lit receivers, allowed to differ (exact ties on a cell face). */
export const TIE_SHARE = 1e-4;
/** Step of a subnormal half float (2⁻²⁴). */
export const HALF_FLOAT_STEP = 2 ** -24;
/** A direction component agrees within four steps of a half float near 1 (2⁻¹¹ each). */
export const DIRECTION_TOLERANCE = 2e-3;
/** The mean distance to the light agrees within four relative steps of a half float (2⁻¹⁰ each). */
export const DISTANCE_RELATIVE = 4e-3;

const finite = (values) => { for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false; return true; };

/** Recompute every kernel from the textures it reads and judge the field against the mirrors. */
export function compareField(out) {
  const [e0, e1, e2] = out.cellDims, [c0, c1, c2] = out.clusterDims, clusters = c0 * c1 * c2, n = DECOR_LIGHT_CLUSTER, cells = e0 * e1 * e2;
  const result = { failures: [] };
  const fail = (reason) => { result.failures.push(reason); };
  // Every texture, whole: a non-finite value compares false everywhere below and would pass unnoticed.
  result.finiteBy = Object.fromEntries(['emission', 'cover', 'power', 'centre', 'list', 'visibility', 'irradiance', 'direction'].map((name) => [name, finite(out[name])]));
  result.finite = Object.values(result.finiteBy).every(Boolean);
  if (!result.finite) fail(`valeurs non finies : ${Object.entries(result.finiteBy).filter(([, ok]) => !ok).map(([name]) => name).join(', ')}`);
  if (out.emission.length !== cells * 3 || out.cover.length !== cells || out.power.length !== clusters * 4 || out.centre.length !== clusters * 3
    || out.irradiance.length !== cells * 4 || out.direction.length !== cells * 3) { fail('tailles incohérentes'); result.pass = false; return result; }
  const solid = (x, y, z) => out.cover[(z * e1 + y) * e0 + x];
  const relative = (a, b) => Math.abs(a - b) / Math.max(1e-6, Math.abs(a), Math.abs(b));
  const emissionAt = (x, y, z) => (x < e0 && y < e1 && z < e2 ? [0, 1, 2].map((a) => out.emission[((z * e1 + y) * e0 + x) * 3 + a]) : null);
  const origin = (index) => [index % c0, Math.floor(index / c0) % c1, Math.floor(index / (c0 * c1))];
  const gpuClusters = Array.from({ length: clusters }, (_, index) => ({ rgb: [0, 1, 2].map((a) => out.power[index * 4 + a]), luma: out.power[index * 4 + 3],
    centre: [0, 1, 2].map((a) => out.centre[index * 3 + a]) }));
  result.clusters = { count: clusters, compared: 0, lumaWorstRelative: 0, centreWorst: 0, dark: 0 };
  for (let index = 0; index < clusters; index += 1) {
    const o = origin(index), mirror = decorCluster((x, y, z) => emissionAt(o[0] * n + x, o[1] * n + y, o[2] * n + z));
    // Faint clusters are sums of half-float values near their resolution: compared above 1e-3 only;
    // under it, the stored luminance must be faint too.
    if (mirror.luma > 1e-3) {
      result.clusters.compared += 1;
      result.clusters.lumaWorstRelative = Math.max(result.clusters.lumaWorstRelative, relative(gpuClusters[index].luma, mirror.luma));
      for (let a = 0; a < 3; a += 1) result.clusters.centreWorst = Math.max(result.clusters.centreWorst, Math.abs(gpuClusters[index].centre[a] - mirror.centre[a]));
    } else if (!(Math.abs(gpuClusters[index].luma - mirror.luma) <= 2e-3)) result.clusters.dark += 1;
  }
  if (!(result.clusters.lumaWorstRelative < 0.02) || !(result.clusters.centreWorst < 2e-3)) fail('amas en désaccord');
  if (result.clusters.dark > 0) fail(`${result.clusters.dark} amas sombres stockés brillants`);
  const listed = Math.round(out.list[0]), gpuList = out.list.slice(1, 1 + listed).map((v) => Math.round(v));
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
  // not a disagreement (a faint fire seen from far away, the Cabane at its start).
  const gather = { receivers: 0, lit: 0, fluenceOver1Percent: 0, fluenceWorstRelative: 0, fluenceBrightest: 0, directionOver: 0, directionWorst: 0, distanceOver: 0, distanceWorstRelative: 0 };
  for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
    const i = (z * e1 + y) * e0 + x;
    const mirror = decorGather([x, y, z], out.cellDims, out.block, out.cellSize, (index) => gpuClusters[index], solid, mirrorList);
    const f = Math.max(...[0, 1, 2].map((a) => (Math.abs(out.irradiance[i * 4 + a] - mirror.fluence[a]) <= HALF_FLOAT_STEP * 2 ? 0 : relative(out.irradiance[i * 4 + a], mirror.fluence[a]))));
    gather.receivers += 1;
    if (Math.max(...mirror.fluence) > HALF_FLOAT_STEP * 2) gather.lit += 1;
    gather.fluenceBrightest = Math.max(gather.fluenceBrightest, mirror.fluence[0]);
    if (!(f <= 0.01)) gather.fluenceOver1Percent += 1; else gather.fluenceWorstRelative = Math.max(gather.fluenceWorstRelative, f);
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
  if (gather.fluenceOver1Percent > gather.budget) fail(`fluence : ${gather.fluenceOver1Percent} récepteurs en désaccord (budget ${gather.budget})`);
  if (gather.directionOver > gather.budget) fail(`direction : ${gather.directionOver} récepteurs en désaccord (budget ${gather.budget})`);
  if (gather.distanceOver > gather.budget) fail(`distance : ${gather.distanceOver} récepteurs en désaccord (budget ${gather.budget})`);
  result.pass = result.failures.length === 0;
  return result;
}
