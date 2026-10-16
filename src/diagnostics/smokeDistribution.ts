import type { VolumeSmokeDistribution, VolumeSmokeInspectionRegion } from '../types';

const HEIGHT_BANDS = 4;
const overlap = (start: number, end: number, minimum: number, maximum: number) =>
  Math.max(0, Math.min(end, maximum) - Math.max(start, minimum));

function assertBox(minimum: readonly number[], maximum: readonly number[], label: string): void {
  if (minimum.length !== 3 || maximum.length !== 3 || !minimum.every((value, axis) =>
    Number.isFinite(value) && Number.isFinite(maximum[axis])
    && Number.isFinite(maximum[axis] - value) && maximum[axis] > value)) {
    throw new Error(`${label} : minimum et maximum doivent définir une boîte finie de volume positif.`);
  }
}

/** Bounded CPU accumulation inside the existing user-triggered diagnostic loop.
 * A subsampled RGBA16F density is held constant over its represented block;
 * only the block/box intersections are geometric, not the smoke or its flux.
 */
export function createSmokeDistributionAccumulator(
  grid: readonly [number, number, number],
  domainMinimum: readonly [number, number, number],
  domainSize: readonly [number, number, number],
  inspectionRegion?: VolumeSmokeInspectionRegion,
) {
  const domainMaximum = domainMinimum.map((value, axis) => value + domainSize[axis]);
  assertBox(domainMinimum, domainMaximum, 'Domaine de la répartition');
  const region: VolumeSmokeInspectionRegion = inspectionRegion ? {
    label: inspectionRegion.label.trim().slice(0, 120) || 'Décor',
    minimum: [...inspectionRegion.minimum], maximum: [...inspectionRegion.maximum],
  } : { label: 'Domaine', minimum: [...domainMinimum], maximum: [...domainMaximum] as [number, number, number] };
  assertBox(region.minimum, region.maximum, 'Région de la répartition');
  // Clamp before normalization: a finite box can lie far outside the domain.
  const cellIndex = (value: number, axis: number) =>
    (Math.max(domainMinimum[axis], Math.min(domainMaximum[axis], value)) - domainMinimum[axis])
    / domainSize[axis] * grid[axis];
  const minimum = region.minimum.map(cellIndex), maximum = region.maximum.map(cellIndex);
  const cellVolume = domainSize.reduce((volume, value, axis) => volume * (value / grid[axis]), 1);
  if (!(Number.isFinite(cellVolume) && cellVolume > 0)) throw new Error('Volume de cellule non fini dans la répartition.');
  const bandHeight = (region.maximum[1] - region.minimum[1]) / HEIGHT_BANDS;
  const bands = Array.from({ length: HEIGHT_BANDS }, (_, index) => ({
    minimumY: region.minimum[1] + index * bandHeight,
    maximumY: index === HEIGHT_BANDS - 1 ? region.maximum[1] : region.minimum[1] + (index + 1) * bandHeight,
    integratedSmokeDensity: 0,
    fractionOfRegion: 0,
  }));
  const bandIndices = bands.map(band => [cellIndex(band.minimumY, 1), cellIndex(band.maximumY, 1)]);
  let inRegion = 0, above = 0, below = 0, beside = 0;
  return {
    addBlock(x: number, y: number, z: number, width: number, height: number, depth: number, density: number) {
      if (density === 0) return;
      const footprint = width * depth;
      const horizontalOverlap = overlap(x, x + width, minimum[0], maximum[0])
        * overlap(z, z + depth, minimum[2], maximum[2]);
      const insideCells = horizontalOverlap * overlap(y, y + height, minimum[1], maximum[1]);
      const aboveCells = footprint * overlap(y, y + height, maximum[1], grid[1]);
      const belowCells = footprint * overlap(y, y + height, 0, minimum[1]);
      const besideCells = Math.max(0, footprint * height - insideCells - aboveCells - belowCells);
      const weight = density * cellVolume;
      inRegion += insideCells * weight;
      above += aboveCells * weight;
      below += belowCells * weight;
      beside += besideCells * weight;
      if (horizontalOverlap > 0) for (let index = 0; index < HEIGHT_BANDS; index++) {
        bands[index].integratedSmokeDensity += horizontalOverlap
          * overlap(y, y + height, bandIndices[index][0], bandIndices[index][1]) * weight;
      }
    },
    finish(integratedSmokeDensity: number): VolumeSmokeDistribution {
      return {
        schemaVersion: 1, method: 'voxel-smoke-box-height-profile-v1', region,
        intersectsDomain: minimum.every((value, axis) => maximum[axis] > value),
        integratedSmokeDensity, integratedSmokeDensityInRegion: inRegion,
        integratedSmokeDensityAbove: above, integratedSmokeDensityBelow: below, integratedSmokeDensityBeside: beside,
        bands: bands.map(band => ({ ...band,
          fractionOfRegion: inRegion > 0 ? Math.min(1, band.integratedSmokeDensity / inRegion) : 0 })),
      };
    },
  };
}
