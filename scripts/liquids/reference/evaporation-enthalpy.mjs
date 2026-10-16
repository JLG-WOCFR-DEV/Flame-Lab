/** Donor-local common-temperature closure, with optional scalar f32 mirror.
 * Transfers are accepted kg/receiver AFTER shared receiver capacity limiting.
 */
export function resolveEvaporation({alpha,volume,rho,cpLiquid,cpVapour,latent,energy,transfers,f32=false}){
  const R=f32?Math.fround:x=>x,add=(a,b)=>R(a+b),mul=(a,b)=>R(a*b),sub=(a,b)=>R(a-b),div=(a,b)=>R(a/b);
  alpha=R(alpha);volume=R(volume);rho=R(rho);energy=R(energy);transfers=transfers.map(R);
  const moved=transfers.reduce(add,0);
  if(moved===0)return {alpha,energy,excessK:0,moved,vapourEnergy:transfers.map(()=>0),latentEnergy:0,massResidual:0,energyResidual:0};
  const remaining=sub(alpha,div(moved,mul(volume,rho))),sensible=sub(energy,mul(latent,moved));
  const remainingMass=mul(mul(remaining,volume),rho),capacity=add(mul(remainingMass,cpLiquid),mul(moved,cpVapour));
  if(!Number.isFinite(remaining)||remaining<0||!Number.isFinite(sensible)||sensible<0||!Number.isFinite(capacity)||capacity<=0)
    throw new RangeError('invalid evaporation enthalpy budget');
  const excessK=div(sensible,capacity),remainingEnergy=mul(mul(remainingMass,cpLiquid),excessK);
  const vapourEnergy=transfers.map(m=>mul(mul(m,cpVapour),excessK)),latentEnergy=mul(latent,moved);
  return {alpha:remaining,energy:remainingEnergy,excessK,moved,vapourEnergy,latentEnergy,
    massResidual:remainingMass+moved-mul(mul(alpha,volume),rho),
    energyResidual:remainingEnergy+vapourEnergy.reduce((a,b)=>a+b,0)+latentEnergy-energy};
}
