/** Shared stoichiometric extent; same positive-f32 predecessor as WGSL. */
const bits=new Uint32Array(1),floats=new Float32Array(bits.buffer),F=Math.fround;
export function previousPositiveF32(x){floats[0]=x;if(floats[0]>0){bits[0]--;}return floats[0];}
export function reactF32(fuel,oxygen,kineticFraction=1){
  fuel=F(fuel);oxygen=F(oxygen);
  if(!Number.isFinite(fuel)||!Number.isFinite(oxygen)||fuel<0||oxygen<0)throw new RangeError('reaction inventory');
  const candidate=Math.min(fuel,F(oxygen*F(0.3333333134651184)),F(fuel*F(kineticFraction)));
  const burned=previousPositiveF32(candidate),usedOxygen=F(3*burned),products=F(burned+usedOxygen);
  return {candidate,burned,usedOxygen,products,fuel:F(fuel-burned),oxygen:F(oxygen-usedOxygen),
    fusedOxygen:F(oxygen-3*burned),heat:F(30300000*burned),
    massResidual:F(fuel-burned)+F(oxygen-usedOxygen)+products-fuel-oxygen};
}
