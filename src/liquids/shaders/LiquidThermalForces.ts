/** Optional reduced thermal body force, kept separate until thermal parity.
 * No storage/bindings/dispatches and no activation side effects. Caller uses
 * the same face beta as the cold mechanical projection and freezes dt with
 * the sum of absolute acceleration bounds BEFORE any source or force update.
 * This is an empirical passive-gas force, not an EOS/low-Mach closure.
 */
export const THERMAL_FORCE = Object.freeze({
  gravity: 9.81, rhoAir: 1.2, referenceK: 293.15,
  maxThermalAcceleration: 9.81,
  maxCombinedAcceleration: 19.62,
});
export interface ThermalVolumeForceInput {
  gasFraction: number;
  gasEnergy: number;
  gasCapacity: number;
  ambientK: number;
}
/** f64 reference; invalid inventories must fail the caller's transaction. */
export function thermalVolumeForce({ gasFraction, gasEnergy, gasCapacity, ambientK }: ThermalVolumeForceInput): number {
  if (![gasFraction, gasEnergy, gasCapacity, ambientK].every(Number.isFinite)
    || gasFraction < 0 || gasFraction > 1 || gasEnergy < 0 || gasCapacity < 0 || ambientK < THERMAL_FORCE.referenceK)
    throw new RangeError('thermal body-force inventory');
  if (gasCapacity === 0) {
    if (gasEnergy !== 0) throw new RangeError('gas energy without capacity');
    return 0; // A newly vacated empty cell is not an ambient gas reservoir.
  }
  if (gasFraction === 0) return 0;
  const temperature = THERMAL_FORCE.referenceK + gasEnergy / gasCapacity;
  if (!Number.isFinite(temperature)) throw new RangeError('thermal body-force temperature');
  const contrast = Math.max(-1, Math.min(1, 1 - ambientK / temperature));
  return THERMAL_FORCE.gravity * THERMAL_FORCE.rhoAir * gasFraction * contrast;
}
export function thermalFaceAcceleration(forceLower: number, forceUpper: number, rhoLower: number, rhoUpper: number): number {
  if (![forceLower, forceUpper, rhoLower, rhoUpper].every(Number.isFinite)
    || rhoLower < THERMAL_FORCE.rhoAir || rhoUpper < THERMAL_FORCE.rhoAir
    || Math.abs(forceLower) > THERMAL_FORCE.gravity * THERMAL_FORCE.rhoAir * (1 + 1e-12)
    || Math.abs(forceUpper) > THERMAL_FORCE.gravity * THERMAL_FORCE.rhoAir * (1 + 1e-12))
    throw new RangeError('thermal face coefficient');
  return (forceLower + forceUpper) / (rhoLower + rhoUpper);
}
export function thermalTopAcceleration(forceLower: number, rhoLower: number): number {
  return thermalFaceAcceleration(forceLower, forceLower, rhoLower, rhoLower);
}
/** Same quadratic CFL bound as the cold solver, now including thermal force.
 * If disabled, reproduce the old g bound. No post-source dt reduction allowed.
 */
export function thermalForceDt({ rate, dy, cfl = .45, maxDt = 1 / 120, enabled = true }:
  { rate: number; dy: number; cfl?: number; maxDt?: number; enabled?: boolean }): number {
  if (![rate, dy, cfl, maxDt].every(Number.isFinite) || rate < 0 || dy <= 0 || cfl <= 0 || maxDt <= 0)
    throw new RangeError('thermal force dt');
  const a = (enabled ? THERMAL_FORCE.maxCombinedAcceleration : THERMAL_FORCE.gravity) / dy;
  return Math.min(maxDt, 2 * cfl / (rate + Math.sqrt(rate * rate + 4 * a * cfl)));
}

export function liquidThermalForcesWgsl({ ambientK }: { ambientK: number }): string {
  if (!Number.isFinite(ambientK) || ambientK < THERMAL_FORCE.referenceK) throw new RangeError('thermal force ambient');
  return /* wgsl */ `
const THF_AMBIENT:f32=${ambientK};
const THF_REFERENCE:f32=293.15;
const THF_AIR:f32=1.2;
const THF_G:f32=9.81;
const THF_MAX_THERMAL_ACCELERATION:f32=9.81;
const THF_MAX_COMBINED_ACCELERATION:f32=19.62;
struct ThfValue { value:f32, ok:u32 }
fn thf_finite(thf_v:f32)->bool{return thf_v==thf_v && abs(thf_v)<3.402823e38;}
fn thf_volumeForce(thf_alpha:f32,thf_energy:f32,thf_capacity:f32)->ThfValue{
  if(!thf_finite(thf_alpha) || !thf_finite(thf_energy) || !thf_finite(thf_capacity)
    || thf_alpha<0.0 || thf_alpha>1.0 || thf_energy<0.0 || thf_capacity<0.0){return ThfValue(0.0,0u);}
  if(thf_capacity==0.0){return ThfValue(0.0,select(0u,1u,thf_energy==0.0));}
  if(thf_alpha==0.0){return ThfValue(0.0,1u);}
  let thf_temperature=THF_REFERENCE+thf_energy/thf_capacity;
  if(!thf_finite(thf_temperature)){return ThfValue(0.0,0u);}
  // Signed cold anomaly is bounded too. This clip limits a MODEL FORCE;
  // it does not alter any mass, heat, phase fraction, or gas inventory.
  let thf_contrast=clamp(1.0-THF_AMBIENT/thf_temperature,-1.0,1.0);
  return ThfValue(THF_G*THF_AIR*thf_alpha*thf_contrast,1u);
}
fn thf_faceAcceleration(thf_lower:ThfValue,thf_upper:ThfValue,thf_rhoLower:f32,thf_rhoUpper:f32)->ThfValue{
  if(thf_lower.ok==0u || thf_upper.ok==0u || !thf_finite(thf_rhoLower) || !thf_finite(thf_rhoUpper)
    || thf_rhoLower<THF_AIR || thf_rhoUpper<THF_AIR){return ThfValue(0.0,0u);}
  let thf_a=(thf_lower.value+thf_upper.value)/(thf_rhoLower+thf_rhoUpper);
  if(!thf_finite(thf_a) || abs(thf_a)>THF_MAX_THERMAL_ACCELERATION*(1.0+1e-6)){return ThfValue(0.0,0u);}
  return ThfValue(thf_a,1u);
}
fn thf_topAcceleration(thf_lower:ThfValue,thf_rhoLower:f32)->ThfValue{
  return thf_faceAcceleration(thf_lower,thf_lower,thf_rhoLower,thf_rhoLower);
}
`;
}
