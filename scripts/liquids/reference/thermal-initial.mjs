/** Independent initializer oracle. Fractions are pre-clipped overlap volumes;
 * the caller owns geometry and supplies non-overlapping material coverage.
 */
export function seedThermalTemperatures({ cells, ambientK = 293.15, cellVolume, portions }) {
  if (!Number.isSafeInteger(cells) || cells < 1 || !Number.isFinite(ambientK) || ambientK < 293.15
    || !Number.isFinite(cellVolume) || cellVolume <= 0) throw new RangeError('thermal seed domain');
  const water = new Float64Array(cells), fuel = new Float64Array(cells);
  const EW = new Float64Array(cells), EF = new Float64Array(cells);
  for (const { cell, material, fraction, temperatureK } of portions) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= cells || !['water', 'fuel'].includes(material)
      || !Number.isFinite(fraction) || fraction < 0 || fraction > 1 || !Number.isFinite(temperatureK) || temperatureK < 293.15)
      throw new RangeError('thermal seed portion');
    const isWater = material === 'water', alpha = isWater ? water : fuel, energy = isWater ? EW : EF;
    alpha[cell] += fraction;
    energy[cell] += fraction * cellVolume * (isWater ? 1000 * 4180 : 750 * 2200) * (temperatureK - 293.15);
    if (water[cell] + fuel[cell] > 1 + 1e-12) throw new RangeError('thermal seed capacity');
  }
  const initialWaterK = Float64Array.from(water, (a, i) => a > 0 ? 293.15 + EW[i] / (a * cellVolume * 1000 * 4180) : ambientK);
  const initialFuelK = Float64Array.from(fuel, (a, i) => a > 0 ? 293.15 + EF[i] / (a * cellVolume * 750 * 2200) : ambientK);
  const EG = Float64Array.from(water, (a, i) => Math.max(0, 1 - a - fuel[i]) * cellVolume * 1.2 * (.233 * 918 + .767 * 1040) * (ambientK - 293.15));
  return { water, fuel, EW, EF, EG, initialWaterK, initialFuelK };
}
