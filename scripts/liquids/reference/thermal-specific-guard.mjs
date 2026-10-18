/** Relative maximum-principle guard; values are E/alpha, avoiding rho*V
 * intermediates in trace cells. No absolute Kelvin/phase threshold. */
export const ENERGY_FTZ_EVENTS=16,ENERGY_FTZ_BOUND_J=ENERGY_FTZ_EVENTS*2**-126;
export const FRACTION_FTZ_EVENTS=9,FRACTION_FTZ_BOUND=FRACTION_FTZ_EVENTS*2**-126;
export function specificGuard({oldAlpha,oldEnergy,outgoing,incoming,alpha,energy}){
  if(alpha<=0)return {ok:energy===0,reason:energy>0?'orphan':null};
  const values=[];
  if(oldAlpha>0)values.push(oldEnergy/oldAlpha);
  for(const donor of incoming)if(donor.flux>0)values.push(donor.energy/donor.alpha);
  const specific=energy/alpha;
  if(values.length===0||![specific,...values].every(Number.isFinite))return {ok:false,reason:'nonfinite'};
  const retained=oldAlpha>0?(oldAlpha-outgoing)/oldAlpha:1;
  const tolerance=8*2**-23/Math.max(1e-3,retained),low=Math.min(...values),high=Math.max(...values);
  const margin=tolerance*Math.max(Math.abs(low),Math.abs(high));
  const lowEnergy=alpha*low,highEnergy=alpha*high,massFtzEnergy=FRACTION_FTZ_BOUND*Math.max(Math.abs(low),Math.abs(high));
  const marginEnergy=alpha*margin+ENERGY_FTZ_BOUND_J+massFtzEnergy;
  return {ok:energy>=lowEnergy-marginEnergy&&energy<=highEnergy+marginEnergy,
    specific,low,high,margin,tolerance,retained,lowEnergy,highEnergy,marginEnergy,
    relativeEnergyMargin:alpha*margin,directEnergyFtzJ:ENERGY_FTZ_BOUND_J,fractionFtz:FRACTION_FTZ_BOUND,massFtzEnergy};
}
