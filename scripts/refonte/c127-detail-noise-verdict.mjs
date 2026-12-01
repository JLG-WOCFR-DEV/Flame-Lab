// C127: verdict of the GPU check of the detail noise, a pure function of what was read back. No
// browser, no GPU: `scripts/test-core-render.mjs` feeds it mirror-built readbacks and corrupted copies.
//
// What is read back (c127-detail-noise-parity.mjs, src/core-app/detailNoiseProbe.ts), per coordinate:
//   lattice  noise − 0.5 from the production kernel (the lattices)
//   volume   noise − 0.5 from the read it replaces (the 64³ volume through its sampler)
//   legacy   noise − 0.5 from the kernel as first delivered (half texel subtracted before the wrap)
//
// The reference is computed here, alone, from the coordinates: the noise the volume holds at each
// single-precision coordinate (sampleNoiseTexture in double precision), and the kernel's own mirror
// in single precision (sampleNoiseLattices with Math.fround). Nothing read back chooses what is judged.
import { NOISE_SIZE, createNoiseLatticeData, createNoiseVolumeData, sampleNoiseLattices, sampleNoiseTexture, NOISE_FBM_PERIODS, NOISE_FBM_WEIGHTS, latticeFade } from '../../src/core/noise.ts';

/** The lattice kernel agrees with the volume's noise within this, at every coordinate: two 8-bit roundings (1/255) and the sampler's fixed-point weights. */
export const LATTICE_BOUND = 1.5 / 255;
/** …and with its own single-precision mirror within this: the sampler's fixed-point weights alone. */
export const MIRROR_BOUND = 1 / 255;
/** Near the origin the volume read itself agrees with its mirror within this: otherwise the readback is not what it claims. */
export const VOLUME_NEAR_BOUND = 0.5 / 255;
/** The legacy control must miss the volume's noise by at least this at large coordinates: a sweep it passes proves nothing. */
export const CONTROL_FLOOR = 8 / 255;
/** Coordinates count as near below this, as large from this on (one unit in the last place is then a texel of the volume). */
export const NEAR = 64;
export const LARGE = 2 ** 17;
/** Coordinates required in each of the two classes, and of each sign on each axis among the large ones. */
export const MIN_PER_CLASS = 200;
export const MIN_PER_SIGN = 40;
/** Largest magnitude of each band of the report. */
export const BANDS = [1, 64, 2 ** 10, 2 ** 14, 2 ** 16, 2 ** 17, 2 ** 18, 2 ** 19];

/** Deterministic signed sweep: `perBand` coordinates in each band of BANDS, rounded to single precision. */
export function sweepCoordinates(perBand = 256, seed = 20261201) {
  let state = seed >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const out = [];
  BANDS.forEach((magnitude, band) => {
    const floor = band === 0 ? 0 : BANDS[band - 1];
    for (let i = 0; i < perBand; i += 1) {
      // One axis carries the magnitude of the band (either sign); the two others roam below it.
      const axis = i % 3, sign = random() < 0.5 ? -1 : 1;
      const triple = [0, 1, 2].map((a) => a === axis ? sign * (floor + random() * (magnitude - floor)) : (random() * 2 - 1) * magnitude);
      out.push(...triple.map(Math.fround));
    }
  });
  return out;
}

const lookupLegacy = (coordinate, period) => {
  const f = Math.fround, shifted = f(f(coordinate) - f(0.5 / NOISE_SIZE));
  const x = f(f(shifted - Math.floor(shifted)) * period), cell = Math.floor(x);
  return f(f(cell + latticeFade(f(x - cell), period, NOISE_SIZE, f) + 0.5) / period);
};
/** Single-precision mirror of the legacy kernel (half texel subtracted before the wrap): what the control computes. */
export function legacyNoiseLattices(lattices, uvw) {
  const out = [0, 0, 0];
  [lattices.low, lattices.high].forEach((data, band) => {
    const period = NOISE_FBM_PERIODS[band];
    const value = sampleNoiseTexture(data, period, uvw.map((c) => lookupLegacy(c, period)));
    for (let c = 0; c < 3; c += 1) out[c] += NOISE_FBM_WEIGHTS[band] * value[c];
  });
  return out;
}

/** Mirror-built readback of a sweep: what a faultless GPU would return (tests, and the corruptions of the bench). */
export function mirrorReadback(coordinates = sweepCoordinates()) {
  const volume = createNoiseVolumeData(), lattices = createNoiseLatticeData();
  const readback = { coordinates: [...coordinates], lattice: [], volume: [], legacy: [] };
  for (let i = 0; i + 2 < coordinates.length; i += 3) {
    const uvw = [coordinates[i], coordinates[i + 1], coordinates[i + 2]];
    readback.lattice.push(...sampleNoiseLattices(lattices, uvw, NOISE_SIZE, Math.fround).map((v) => v - 0.5));
    readback.volume.push(...sampleNoiseTexture(volume, NOISE_SIZE, uvw).map((v) => v - 0.5));
    readback.legacy.push(...legacyNoiseLattices(lattices, uvw).map((v) => v - 0.5));
  }
  return readback;
}

/**
 * Judge a readback. Refused: a sweep that does not hold enough near and large coordinates of both signs,
 * a value that is not finite, a list of the wrong length, a lattice kernel off the volume's noise or off
 * its mirror anywhere, a volume read off its mirror near the origin, a legacy control that is not caught.
 * The volume read at large coordinates is measured and reported, never judged: it is the kernel of before.
 */
export function judgeDetailNoise(readback) {
  const failures = [];
  const coordinates = readback?.coordinates ?? [], count = Math.floor(coordinates.length / 3);
  const lists = ['lattice', 'volume', 'legacy'];
  for (const name of lists) if (!Array.isArray(readback?.[name]) || readback[name].length !== count * 3) failures.push(`${name} : ${readback?.[name]?.length ?? 0} valeurs pour ${count} coordonnées`);
  if (coordinates.length % 3 !== 0 || count === 0) failures.push('coordonnées absentes ou incomplètes');
  if (failures.length) return { ok: false, failures, bands: [] };
  const finite = (values) => values.every(Number.isFinite);
  if (!finite(coordinates)) failures.push('coordonnée non finie');
  for (const name of lists) if (!finite(readback[name])) failures.push(`${name} : valeur non finie`);
  if (failures.length) return { ok: false, failures, bands: [] };
  if (coordinates.some((c) => c !== Math.fround(c))) failures.push('coordonnée hors simple précision : le GPU en a reçu une autre');

  const volume = createNoiseVolumeData(), lattices = createNoiseLatticeData();
  const bands = BANDS.map((magnitude) => ({ magnitude, count: 0, latticeVsVolumeNoise: 0, latticeVsMirror: 0, volumeVsMirror: 0, legacyVsVolumeNoise: 0 }));
  let near = 0, large = 0;
  const signs = [[0, 0], [0, 0], [0, 0]];
  const worst = { latticeVsVolumeNoise: 0, latticeVsMirror: 0, volumeNear: 0, legacyLarge: 0 };
  for (let i = 0; i < count; i += 1) {
    const uvw = [coordinates[3 * i], coordinates[3 * i + 1], coordinates[3 * i + 2]];
    const magnitude = Math.max(...uvw.map(Math.abs));
    const band = bands.find((b) => magnitude <= b.magnitude) ?? bands.at(-1);
    const noise = sampleNoiseTexture(volume, NOISE_SIZE, uvw), mirror = sampleNoiseLattices(lattices, uvw, NOISE_SIZE, Math.fround);
    const gap = (name, reference) => Math.max(...[0, 1, 2].map((c) => Math.abs(readback[name][3 * i + c] + 0.5 - reference[c])));
    const latticeVsVolumeNoise = gap('lattice', noise), latticeVsMirror = gap('lattice', mirror), volumeVsMirror = gap('volume', noise), legacyVsVolumeNoise = gap('legacy', noise);
    band.count += 1;
    band.latticeVsVolumeNoise = Math.max(band.latticeVsVolumeNoise, latticeVsVolumeNoise); band.latticeVsMirror = Math.max(band.latticeVsMirror, latticeVsMirror);
    band.volumeVsMirror = Math.max(band.volumeVsMirror, volumeVsMirror); band.legacyVsVolumeNoise = Math.max(band.legacyVsVolumeNoise, legacyVsVolumeNoise);
    worst.latticeVsVolumeNoise = Math.max(worst.latticeVsVolumeNoise, latticeVsVolumeNoise); worst.latticeVsMirror = Math.max(worst.latticeVsMirror, latticeVsMirror);
    if (magnitude < NEAR) { near += 1; worst.volumeNear = Math.max(worst.volumeNear, volumeVsMirror); }
    if (magnitude >= LARGE) {
      large += 1; worst.legacyLarge = Math.max(worst.legacyLarge, legacyVsVolumeNoise);
      uvw.forEach((c, axis) => { if (c < 0) signs[axis][0] += 1; else if (c > 0) signs[axis][1] += 1; });
    }
  }
  const on255 = (v) => `${(v * 255).toFixed(2)}/255`;
  if (near < MIN_PER_CLASS) failures.push(`balayage : ${near} coordonnées proches (< ${NEAR}) au lieu de ${MIN_PER_CLASS} au moins`);
  if (large < MIN_PER_CLASS) failures.push(`balayage : ${large} grandes coordonnées (≥ 2^17) au lieu de ${MIN_PER_CLASS} au moins`);
  if (signs.some(([negative, positive]) => negative < MIN_PER_SIGN || positive < MIN_PER_SIGN)) failures.push('balayage : grandes coordonnées d’un seul signe sur un axe');
  if (!(worst.latticeVsVolumeNoise <= LATTICE_BOUND)) failures.push(`treillis : ${on255(worst.latticeVsVolumeNoise)} d’écart au bruit du volume (> ${on255(LATTICE_BOUND)})`);
  if (!(worst.latticeVsMirror <= MIRROR_BOUND)) failures.push(`treillis : ${on255(worst.latticeVsMirror)} d’écart à son miroir en simple précision (> ${on255(MIRROR_BOUND)})`);
  if (near > 0 && !(worst.volumeNear <= VOLUME_NEAR_BOUND)) failures.push(`volume : ${on255(worst.volumeNear)} d’écart à son miroir près de l’origine (> ${on255(VOLUME_NEAR_BOUND)}) : relevé douteux`);
  if (large > 0 && !(worst.legacyLarge >= CONTROL_FLOOR)) failures.push(`témoin : le noyau d’origine n’est pas pris en défaut aux grandes coordonnées (${on255(worst.legacyLarge)} < ${on255(CONTROL_FLOOR)})`);
  const round = (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, k === 'magnitude' || k === 'count' ? v : +(v * 255).toFixed(3)]));
  return { ok: failures.length === 0, failures, coordinates: count, near, large, unit: '1/255', bands: bands.map(round) };
}
