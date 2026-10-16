/** Experimental thermal inventory for the cold f32 mixture solver.
 * Concatenate AFTER liquidComputeWgsl. No new bindings/device/textures.
 * Channel units are kg/cell and sensible J/cell. Fractions remain cold fields.
 * This passive capacity-limited gas is not a thermodynamic pressure/EOS model.
 */
const channels = ['EW', 'EF', 'GF', 'GO', 'GP', 'GS', 'GN', 'EG'] as const;
const ledger = ['sourceMass', 'sourceEnergy', 'displacedF', 'displacedO', 'displacedP', 'displacedS', 'displacedN',
  'displacedEnergy', 'inF', 'inO', 'inP', 'inS', 'inN', 'outF', 'outO', 'outP', 'outS', 'outN',
  'inEnergy', 'outEnergy', 'evaporatedWater', 'evaporatedFuel', 'burnedFuel', 'heatLoss', 'igniterEnergy',
  'liquidOutEnergy', 'limitedEnergyTransport'] as const;
export const THERMAL_FIELDS: readonly string[] = [
  ...[0, 1, 2].flatMap(s => channels.map(c => `${c}${s}`)), 'INITIAL_W_K', 'INITIAL_F_K',
  ...['X', 'Y'].flatMap(a => [...channels.map(c => `${a}${c}`), `${a}SCALE`]),
  'GAS_RATIO', 'DONOR_RATIO', 'EW_RATIO', 'EF_RATIO',
  'LIQUID_SPECIFIC_W', 'LIQUID_SPECIFIC_F',
  ...['W', 'F'].flatMap(c => [0, 1, 2, 3, 4].map(d => `EV${c}${d}`)),
  'EV_RECEIVE', 'EV_TW', 'EV_TF',
  ...ledger.map(c => `L_${c}`), 'MASS_ERROR', 'ENERGY_ERROR',
];
export const THERMAL_META = Object.fromEntries([
  ...ledger, 'massResidual', 'energyResidual', 'maxTemperature', 'maxGasRatio', 'maxVapourRatio', 'gasLimiterActivations',
  'failureStage', 'failureReason', 'failureCell', 'failureValue', 'failureLimit',
  'failureAlpha1', 'failureAlpha2', 'failureEnergy1', 'failureEnergy2',
  'failureFluxL', 'failureFluxR', 'failureFluxB', 'failureFluxT',
  'failureEnergyFluxL', 'failureEnergyFluxR', 'failureEnergyFluxB', 'failureEnergyFluxT',
].map((c, i) => [c, i])) as Readonly<Record<string, number>>;
export const THERMAL_META_COUNT = Object.keys(THERMAL_META).length;
export const THERMAL_FAILURE_STAGE = { initialize: 1, prepare: 2, transport: 3, ignite: 4, final: 5, balance: 6, force: 7, evaporationResolve: 8, transportSpecific: 9, heatExchange: 10 } as const;
/** Channel bases add EW,EF,GF,GO,GP,GS,GN,EG index 0..7; phase bases add W,F,G index 0..2. */
export const THERMAL_FAILURE_REASON = { invalidInitialTemperature: 1, invalidSourceTemperature: 2, invalidIgniterPower: 3,
  nonfiniteChannelBase: 100, negativeChannelBase: 200, gasCapacity: 300, vapourCapacity: 301,
  nonfiniteFractionBase: 400, negativeFractionBase: 410, solidInventory: 500, invalidTemperatureBase: 600,
  massBalance: 700, energyBalance: 701, invalidThermalForce: 800,
  invalidEvaporationRemainder: 900, invalidEvaporationEnergy: 901, invalidEvaporationCapacity: 902,
  specificBelowBase: 1000, specificAboveBase: 1010, orphanEnergyBase: 1020,
  unexpectedEnergyLimitingBase: 1030, invalidSpecificBase: 1040,
  invalidHeatTransfer: 1100, invalidHeatSource: 1101 } as const;
export const THERMAL_GAS_LIMIT_SWEEPS = 64;
/** Guard only: no stock/flux mutation. Conservative FTZ event count in J. */
export const THERMAL_ENERGY_FTZ_EVENTS = 16;
export const THERMAL_ENERGY_FTZ_BOUND_J = THERMAL_ENERGY_FTZ_EVENTS * 2 ** -126;
export const THERMAL_FRACTION_FTZ_EVENTS = 9;
export const THERMAL_FRACTION_FTZ_BOUND = THERMAL_FRACTION_FTZ_EVENTS * 2 ** -126;
/** Dispatch sizes use the cold 8x8 flattened convention. Reduce/ledger: ONE group.
 * init is reset only, prepare immediately after cold inject. Everything else
 * below runs AFTER cold gatherValidate and BEFORE cold commit and ledger.
 */
export const THERMAL_ENTRIES = [
  'th_initialize', 'th_prepare', 'th_liquidSpecific', 'th_liquidFluxX', 'th_liquidFluxY', 'th_donorBudget',
  'th_gasFluxX', 'th_gasFluxY', 'th_gasBudget', 'th_limitGasX', 'th_limitGasY',
  'th_gather', 'th_checkTransport', 'th_ignite', 'th_heatLocal', 'th_heatX0', 'th_heatX1', 'th_heatY0', 'th_heatY1',
  'th_evapDemand', 'th_evapBudget', 'th_evapResolve', 'th_evapApply', 'th_reactLoss', 'th_validate', 'th_balance',
  'th_commit', 'th_ledger',
] as const;
export const THERMAL_POST_TRANSPORT: readonly (typeof THERMAL_ENTRIES[number])[] = [
  'th_liquidSpecific', 'th_liquidFluxX', 'th_liquidFluxY', 'th_donorBudget', 'th_gasFluxX', 'th_gasFluxY',
  ...Array.from({ length: THERMAL_GAS_LIMIT_SWEEPS }, () =>
    ['th_gasBudget', 'th_limitGasX', 'th_limitGasY'] as const).flat(),
  'th_gather', 'th_checkTransport', 'th_ignite', 'th_heatLocal', 'th_heatX0', 'th_heatX1', 'th_heatY0', 'th_heatY1',
  'th_evapDemand', 'th_evapBudget', 'th_evapResolve', 'th_evapApply', 'th_reactLoss', 'th_validate', 'th_balance',
] as const;
export interface LiquidThermalWgslConfig { stride: number; fieldOffset: number; metaOffset: number; ambientK?: number }

export function liquidThermalWgsl({ stride, fieldOffset, metaOffset, ambientK = 293.15 }: LiquidThermalWgslConfig): string {
  if (![stride, fieldOffset, metaOffset].every(v => Number.isSafeInteger(v) && v >= 0) || stride === 0)
    throw new RangeError('thermal slab offsets');
  if (!Number.isFinite(ambientK) || ambientK < 293.15) throw new RangeError('thermal ambient temperature');
  const constants = THERMAL_FIELDS.map((c, i) => `const TH_${c}:u32=${(fieldOffset + i) * stride}u;`).join('\n');
  const metas = Object.entries(THERMAL_META).map(([c, i]) => `const TH_M_${c}:u32=${metaOffset + i}u;`).join('\n');
  const offsets = (s: number) => channels.map(c => `TH_${c}${s}`).join(',');
  const ledgers = ledger.map(c => `TH_L_${c}`).join(',');
  const ledgerMetas = ledger.map(c => `TH_M_${c}`).join(',');
  const fluxKernel = (axis: 'X' | 'Y') => {
    const x = axis === 'X';
    return `
@compute @workgroup_size(8,8)
fn th_liquidFlux${axis}(@builtin(global_invocation_id) th_gid:vec3u) {
  let th_i=th_gid.x*8u+th_gid.y; if(th_i>=${x ? 'UN' : 'VN'} || !th_live()){return;}
  let th_pair=th_face(${x ? '0u' : '1u'},th_i);
  let th_fs=array<f32,2>(slab[${x ? 'FXFW' : 'FYFW'}+th_i],slab[${x ? 'FXFF' : 'FYFF'}+th_i]);
  let th_offsets=array<u32,2>(TH_${axis}EW,TH_${axis}EF);
  for(var th_k=0u;th_k<2u;th_k++){
    let th_d=select(th_pair.y,th_pair.x,th_fs[th_k]>=0.0);
    var th_e=0.0;
    if(th_d>=0){
      // The quotient was materialized by an earlier dispatch. The compiler
      // cannot fold this memory read back into an underflowing q*E/alpha.
      th_e=th_fs[th_k]*slab[select(TH_LIQUID_SPECIFIC_F,TH_LIQUID_SPECIFIC_W,th_k==0u)+u32(th_d)];}
    slab[th_offsets[th_k]+th_i]=th_e;
  }
}
@compute @workgroup_size(8,8)
fn th_gasFlux${axis}(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y; if(th_i>=${x ? 'UN' : 'VN'} || !th_live()){return;}
  let th_pair=th_face(${x ? '0u' : '1u'},th_i); let th_q=th_gasVolume(${x ? '0u' : '1u'},th_i);
  let th_d=select(th_pair.y,th_pair.x,th_q>=0.0);
  let th_offsets=array<u32,6>(${channels.slice(2).map(c => `TH_${axis}${c}`).join(',')});
  var th_scale=1.0;
  if(th_d>=0){th_scale=slab[TH_DONOR_RATIO+u32(th_d)];}
  slab[TH_${axis}SCALE+th_i]=th_scale;
  for(var th_k=0u;th_k<6u;th_k++){
    var th_concentration=0.0;
    if(th_d>=0){let th_v=th_volume1(u32(th_d));
      if(th_v>0.0){th_concentration=slab[TH_STATE1[th_k+2u]+u32(th_d)]/th_v;}}
    else{if(th_k==1u){th_concentration=1.2*0.233;} if(th_k==4u){th_concentration=1.2*0.767;} if(th_k==5u){th_concentration=1.2*(0.233*918.0+0.767*1040.0)*(TH_AMBIENT-TH_REF);}}
    slab[th_offsets[th_k]+th_i]=th_q*th_concentration;
  }
}
@compute @workgroup_size(8,8)
fn th_limitGas${axis}(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y; if(th_i>=${x ? 'UN' : 'VN'} || !th_live()){return;}
  let th_pair=th_face(${x ? '0u' : '1u'},th_i); let th_q=th_gasVolume(${x ? '0u' : '1u'},th_i);
  let th_r=select(th_pair.x,th_pair.y,th_q>=0.0);
  if(th_r>=0){slab[TH_${axis}SCALE+th_i]=slab[TH_${axis}SCALE+th_i]*slab[TH_GAS_RATIO+u32(th_r)];}
}
`;
  };
  const heat = (axis: 'X' | 'Y', parity: number) => `
@compute @workgroup_size(8,8)
fn th_heat${axis}${parity}(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y; if(th_i>=N || !th_live() || solid(th_i)){return;}
  let th_pos=${axis === 'X' ? 'th_i%W' : 'th_i/W'};
  if(th_pos%2u!=${parity}u || th_pos+1u>=${axis === 'X' ? 'W' : 'H'}){return;}
  let th_j=th_i+${axis === 'X' ? '1u' : 'W'}; if(solid(th_j)){return;}
  let th_conduct=array<f32,3>(0.6,0.13,0.03);
  for(var th_a=0u;th_a<3u;th_a++){for(var th_b=0u;th_b<3u;th_b++){
    var th_h=2.0*th_conduct[th_a]*th_conduct[th_b]/(th_conduct[th_a]+th_conduct[th_b])/${axis === 'X' ? 'DX' : 'DY'};
    if((th_a==2u)!=(th_b==2u)){th_h=200.0;}
    th_exchange(th_i,th_a,th_j,th_b,th_fraction(th_i,th_a)*th_fraction(th_j,th_b)*${axis === 'X' ? 'DY' : 'DX'}*DEPTH*th_h);
  }}
}
`;
  return /* wgsl */ `
${constants}
${metas}
const TH_STATE0:array<u32,8> = array<u32,8>(${offsets(0)});
const TH_STATE1:array<u32,8> = array<u32,8>(${offsets(1)});
const TH_STATE2:array<u32,8> = array<u32,8>(${offsets(2)});
const TH_X:array<u32,8> = array<u32,8>(${channels.map(c => `TH_X${c}`).join(',')});
const TH_Y:array<u32,8> = array<u32,8>(${channels.map(c => `TH_Y${c}`).join(',')});
const TH_L:array<u32,${ledger.length}> = array<u32,${ledger.length}>(${ledgers});
const TH_LM:array<u32,${ledger.length}> = array<u32,${ledger.length}>(${ledgerMetas});
const TH_CP:array<f32,5> = array<f32,5>(2000.0,918.0,1500.0,1860.0,1040.0);
const TH_REF:f32=293.15;
const TH_AMBIENT:f32=${ambientK};
const TH_ENERGY_FTZ_BOUND:f32=${THERMAL_ENERGY_FTZ_BOUND_J};
const TH_FRACTION_FTZ_BOUND:f32=${THERMAL_FRACTION_FTZ_BOUND};
fn th_live()->bool{return atomicLoad(&stateMeta[M_halt])==0u && atomicLoad(&stateMeta[M_flag])==0u && atomicLoad(&stateMeta[M_pressureFailure])==0u && mf(M_dt)>0.0;}
fn th_failContext(th_stage:u32,th_reason:u32,th_cell:u32,th_value:f32,th_limit:f32,th_state:vec4f,th_massFaces:vec4f,th_energyFaces:vec4f){
  let th_previous=atomicOr(&stateMeta[M_flag],1025u);
  // atomicOr elects one reporter without a weak-CAS retry or a cross-workgroup
  // barrier. Later dispatches observe the complete diagnostic payload.
  if((th_previous&1024u)==0u){
    atomicStore(&stateMeta[TH_M_failureStage],th_stage);
    atomicStore(&stateMeta[TH_M_failureReason],th_reason);
    atomicStore(&stateMeta[TH_M_failureCell],th_cell);
    ms(TH_M_failureValue,th_value);ms(TH_M_failureLimit,th_limit);
    ms(TH_M_failureAlpha1,th_state.x);ms(TH_M_failureAlpha2,th_state.y);
    ms(TH_M_failureEnergy1,th_state.z);ms(TH_M_failureEnergy2,th_state.w);
    ms(TH_M_failureFluxL,th_massFaces.x);ms(TH_M_failureFluxR,th_massFaces.y);
    ms(TH_M_failureFluxB,th_massFaces.z);ms(TH_M_failureFluxT,th_massFaces.w);
    ms(TH_M_failureEnergyFluxL,th_energyFaces.x);ms(TH_M_failureEnergyFluxR,th_energyFaces.y);
    ms(TH_M_failureEnergyFluxB,th_energyFaces.z);ms(TH_M_failureEnergyFluxT,th_energyFaces.w);
  }
}
fn th_fail(th_stage:u32,th_reason:u32,th_cell:u32,th_value:f32,th_limit:f32){
  th_failContext(th_stage,th_reason,th_cell,th_value,th_limit,vec4f(0.0),vec4f(0.0),vec4f(0.0));
}
fn th_failSpecific(th_reason:u32,th_i:u32,th_p:u32,th_value:f32,th_limit:f32){
  let th_f=th_four(th_i);let th_x=select(FXFF,FXFW,th_p==0u);let th_y=select(FYFF,FYFW,th_p==0u);
  // Raw positive-axis values; no negation/multiply in this diagnostic path.
  let th_state=vec4f(slab[select(F1,W1,th_p==0u)+th_i],slab[select(F2,W2,th_p==0u)+th_i],slab[TH_STATE1[th_p]+th_i],slab[TH_STATE2[th_p]+th_i]);
  let th_mass=vec4f(slab[th_x+th_f.x],slab[th_x+th_f.y],slab[th_y+th_f.z],slab[th_y+th_f.w]);
  let th_energy=vec4f(slab[TH_X[th_p]+th_f.x],slab[TH_X[th_p]+th_f.y],slab[TH_Y[th_p]+th_f.z],slab[TH_Y[th_p]+th_f.w]);
  th_failContext(9u,th_reason,th_i,th_value,th_limit,th_state,th_mass,th_energy);
}
fn th_volume1(th_i:u32)->f32{return max(0.0,1.0-slab[W1+th_i]-slab[F1+th_i])*CELL;}
fn th_volume2(th_i:u32)->f32{return max(0.0,1.0-slab[W2+th_i]-slab[F2+th_i])*CELL;}
fn th_gasMass(th_i:u32,th_s:u32)->f32{
  var th_m=0.0; for(var th_k=2u;th_k<7u;th_k++){th_m+=slab[TH_STATE0[th_k]+th_s*${8 * stride}u+th_i];} return th_m;
}
fn th_capacity(th_i:u32,th_p:u32)->f32{
  if(th_p==0u){return max(0.0,slab[W2+th_i])*CELL*1000.0*4180.0;}
  if(th_p==1u){return max(0.0,slab[F2+th_i])*CELL*750.0*2200.0;}
  var th_c=0.0;for(var th_k=0u;th_k<5u;th_k++){th_c+=TH_CP[th_k]*slab[TH_STATE2[th_k+2u]+th_i];}return th_c;
}
fn th_energyOffset(th_p:u32)->u32{if(th_p==0u){return TH_EW2;}if(th_p==1u){return TH_EF2;}return TH_EG2;}
fn th_temperature(th_i:u32,th_p:u32)->f32{let th_c=th_capacity(th_i,th_p);if(th_c<=0.0){return TH_REF;}return TH_REF+slab[th_energyOffset(th_p)+th_i]/th_c;}
fn th_fraction(th_i:u32,th_p:u32)->f32{if(th_p==0u){return max(0.0,slab[W2+th_i]);}if(th_p==1u){return max(0.0,slab[F2+th_i]);}return th_volume2(th_i)/CELL;}
fn th_face(th_axis:u32,th_f:u32)->vec2i{
  if(th_axis==0u){let th_x=th_f%UX;let th_y=th_f/UX;return vec2i(select(-1,i32(ci(th_x-1u,th_y)),th_x>0u),select(-1,i32(ci(th_x,th_y)),th_x<W));}
  let th_x=th_f%W;let th_y=th_f/W;return vec2i(select(-1,i32(ci(th_x,th_y-1u)),th_y>0u),select(-1,i32(ci(th_x,th_y)),th_y<H));
}
// Complement of the FINAL liquid volume flux, including its correction.
// This preserves gas volume changes at moving interfaces. Newly empty cells
// receive species only through actual fluxes; no local ambient reset exists.
fn th_gasVolume(th_axis:u32,th_f:u32)->f32{
  if(th_axis==0u){if(blockedU(th_f%UX,th_f/UX)){return 0.0;}return (slab[U1+th_f]*mf(M_dt)/DX-slab[FXFW+th_f]-slab[FXFF+th_f])*CELL;}
  if(blockedV(th_f%W,th_f/W)){return 0.0;}return (slab[V1+th_f]*mf(M_dt)/DY-slab[FYFW+th_f]-slab[FYFF+th_f])*CELL;
}
fn th_four(th_i:u32)->vec4u{let th_x=th_i%W;let th_y=th_i/W;return vec4u(ui(th_x,th_y),ui(th_x+1u,th_y),vi(th_x,th_y),vi(th_x,th_y+1u));}
fn th_flux(th_k:u32,th_axis:u32,th_faceIndex:u32)->f32{
  if(th_k<2u){
    let th_raw=slab[select(TH_Y[th_k],TH_X[th_k],th_axis==0u)+th_faceIndex];
    let th_pair=th_face(th_axis,th_faceIndex);let th_donor=select(th_pair.y,th_pair.x,th_raw>=0.0);
    if(th_donor<0){return th_raw;}
    return th_raw*slab[select(TH_EF_RATIO,TH_EW_RATIO,th_k==0u)+u32(th_donor)];
  }
  if(th_axis==0u){return slab[TH_X[th_k]+th_faceIndex]*select(1.0,slab[TH_XSCALE+th_faceIndex],th_k>=2u);}
  return slab[TH_Y[th_k]+th_faceIndex]*select(1.0,slab[TH_YSCALE+th_faceIndex],th_k>=2u);
}
@compute @workgroup_size(8,8)
fn th_initialize(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N){return;}
  let th_tw=slab[TH_INITIAL_W_K+th_i];let th_tf=slab[TH_INITIAL_F_K+th_i];
  if(!valid(th_tw) || th_tw<TH_REF){th_fail(1u,1u,th_i,th_tw,TH_REF);return;}
  if(!valid(th_tf) || th_tf<TH_REF){th_fail(1u,1u,th_i,th_tf,TH_REF);return;}
  for(var th_k=0u;th_k<8u;th_k++){slab[TH_STATE0[th_k]+th_i]=0.0;}
  if(!solid(th_i)){
    slab[TH_EW0+th_i]=slab[W0+th_i]*CELL*1000.0*4180.0*(th_tw-TH_REF);
    slab[TH_EF0+th_i]=slab[F0+th_i]*CELL*750.0*2200.0*(th_tf-TH_REF);
    let th_m=max(0.0,1.0-slab[W0+th_i]-slab[F0+th_i])*CELL*1.2;
    slab[TH_GO0+th_i]=th_m*0.233;slab[TH_GN0+th_i]=th_m*0.767;
    slab[TH_EG0+th_i]=th_m*(0.233*918.0+0.767*1040.0)*(TH_AMBIENT-TH_REF);
  }
  if(th_i==0u){for(var th_k=0u;th_k<${THERMAL_META_COUNT}u;th_k++){ms(${metaOffset}u+th_k,0.0);}}
}
@compute @workgroup_size(8,8)
fn th_prepare(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_k=0u;th_k<${ledger.length}u;th_k++){slab[TH_L[th_k]+th_i]=0.0;}
  for(var th_k=0u;th_k<8u;th_k++){slab[TH_STATE1[th_k]+th_i]=slab[TH_STATE0[th_k]+th_i];}
  if(solid(th_i)){return;}
  var th_w=slab[W0+th_i];var th_f=slab[F0+th_i];
  let th_x=(f32(th_i%W)+0.5)*DX;let th_y=(f32(th_i/W)+0.5)*DY;
  for(var th_k=0u;th_k<atomicLoad(&stateMeta[M_commandCount]);th_k++){
    let th_c=commands[2u*th_k];let th_q=commands[2u*th_k+1u];
    if(th_c.x>1.5 || th_q.x<=0.0 || th_q.y<=0.0){continue;}
    if(!valid(th_q.w) || th_q.w<TH_REF){th_fail(2u,2u,th_i,th_q.w,TH_REF);return;}
    let th_add=min(th_q.x*0.001*mf(M_dt)*th_q.y*sourceWeight(th_x,th_y,th_c)/CELL,max(0.0,1.0-th_w-th_f));
    let th_isW=th_c.x<0.5;let th_mass=th_add*CELL*select(750.0,1000.0,th_isW);
    let th_e=th_mass*select(2200.0,4180.0,th_isW)*(th_q.w-TH_REF);
    let th_field=select(TH_EF1,TH_EW1,th_isW);slab[th_field+th_i]+=th_e;
    slab[TH_L_sourceMass+th_i]+=th_mass;
    slab[TH_L_sourceEnergy+th_i]+=th_e+select(th_mass*3e7,0.0,th_isW);
    if(th_isW){th_w+=th_add;}else{th_f+=th_add;}
  }
  let th_old=max(0.0,1.0-slab[W0+th_i]-slab[F0+th_i])*CELL;
  let th_new=th_volume1(th_i);
  // Equal gas volumes must preserve every stock exactly. Subtract before
  // dividing: 1 - (new / old) can create a phantom signed displacement.
  var th_removedFraction=0.0;
  if(th_old>0.0 && th_new<th_old){th_removedFraction=min(1.0,(th_old-th_new)/th_old);}
  var th_de=0.0;
  for(var th_k=2u;th_k<8u;th_k++){
    let th_removed=slab[TH_STATE0[th_k]+th_i]*th_removedFraction;
    slab[TH_STATE1[th_k]+th_i]-=th_removed;
    if(th_k<7u){slab[TH_L[th_k]+th_i]=th_removed;}
    if(th_k==2u){th_de+=th_removed*3.03e7;}if(th_k==5u){th_de+=th_removed*2.26e6;}if(th_k==7u){th_de+=th_removed;}
  }
  slab[TH_L_displacedEnergy+th_i]=th_de;
}
// Separate dispatch is intentional: parentheses alone did not preserve the
// required arithmetic order on the instrumented Chrome/Metal trace case.
@compute @workgroup_size(8,8)
fn th_liquidSpecific(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_p=0u;th_p<2u;th_p++){
    let th_a=slab[select(F1,W1,th_p==0u)+th_i];let th_e=slab[TH_STATE1[th_p]+th_i];
    var th_specific=0.0;
    if(th_a>0.0){th_specific=th_e/th_a;}
    else if(th_e>0.0){th_fail(9u,1020u+th_p,th_i,th_e,0.0);return;}
    if(!valid(th_specific)){th_fail(9u,1040u+th_p,th_i,th_specific,0.0);return;}
    slab[select(TH_LIQUID_SPECIFIC_F,TH_LIQUID_SPECIFIC_W,th_p==0u)+th_i]=th_specific;
  }
}
${fluxKernel('X')}
${fluxKernel('Y')}
@compute @workgroup_size(8,8)
fn th_donorBudget(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_f=th_four(th_i);
  let th_out=max(0.0,-th_gasVolume(0u,th_f.x))+max(0.0,th_gasVolume(0u,th_f.y))+max(0.0,-th_gasVolume(1u,th_f.z))+max(0.0,th_gasVolume(1u,th_f.w));
  var th_r=1.0;if(th_out>0.0){th_r=min(1.0,th_volume1(th_i)/th_out)*(1.0-1e-6);}
  slab[TH_DONOR_RATIO+th_i]=th_r;
  // Audit the historical energy-only fallback against the reactive mass cap.
  // Final phase faces already retain old stock; any required energy reduction
  // now rejects the attempt instead of concealing an inconsistent transport.
  var th_limited=0.0;
  for(var th_k=0u;th_k<2u;th_k++){
    let th_outE=max(0.0,-slab[TH_X[th_k]+th_f.x])+max(0.0,slab[TH_X[th_k]+th_f.y])+max(0.0,-slab[TH_Y[th_k]+th_f.z])+max(0.0,slab[TH_Y[th_k]+th_f.w]);
    var th_er=1.0;if(th_outE>0.0){th_er=min(1.0,max(0.0,slab[TH_STATE1[th_k]+th_i])*(1.0-1e-6)/th_outE);}
    slab[select(TH_EF_RATIO,TH_EW_RATIO,th_k==0u)+th_i]=th_er;th_limited+=th_outE*(1.0-th_er);
    // Reactive mass faces retain >=1e-3 of old donor stock. Upwind energy
    // therefore must not need this historical positivity fallback anymore.
    if(th_er<1.0){th_fail(9u,1030u+th_k,th_i,th_er,1.0);return;}
  }
  slab[TH_L_limitedEnergyTransport+th_i]=th_limited;
}
@compute @workgroup_size(8,8)
fn th_gasBudget(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_f=th_four(th_i);var th_in=vec2f(0.0);var th_out=vec2f(0.0);
  for(var th_k=2u;th_k<7u;th_k++){
    let th_vals=vec4f(th_flux(th_k,0u,th_f.x),-th_flux(th_k,0u,th_f.y),th_flux(th_k,1u,th_f.z),-th_flux(th_k,1u,th_f.w));
    let th_a=dot(max(th_vals,vec4f(0.0)),vec4f(1.0));let th_b=dot(max(-th_vals,vec4f(0.0)),vec4f(1.0));
    th_in.x+=th_a;th_out.x+=th_b;if(th_k==2u || th_k==5u){th_in.y+=th_a;th_out.y+=th_b;}
  }
  let th_start=vec2f(th_gasMass(th_i,1u),slab[TH_GF1+th_i]+slab[TH_GS1+th_i]);
  let th_room=max(vec2f(0.0),th_volume2(th_i)*1.2*vec2f(1.1,0.1)-th_start+th_out);
  var th_r=1.0;for(var th_k=0u;th_k<2u;th_k++){if(th_in[th_k]>th_room[th_k] && th_in[th_k]>0.0){th_r=min(th_r,th_room[th_k]/th_in[th_k]*(1.0-1e-6));}}
  slab[TH_GAS_RATIO+th_i]=th_r;
  if(th_r<1.0){atomicAdd(&stateMeta[TH_M_gasLimiterActivations],1u);}
}
@compute @workgroup_size(8,8)
fn th_gather(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_f=th_four(th_i);
  for(var th_k=0u;th_k<8u;th_k++){
    slab[TH_STATE2[th_k]+th_i]=slab[TH_STATE1[th_k]+th_i]+th_flux(th_k,0u,th_f.x)-th_flux(th_k,0u,th_f.y)+th_flux(th_k,1u,th_f.z)-th_flux(th_k,1u,th_f.w);
    if(th_i/W==H-1u){let th_v=th_flux(th_k,1u,th_f.w);
      if(th_k>=2u && th_k<7u){slab[TH_L[8u+th_k-2u]+th_i]=max(0.0,-th_v);slab[TH_L[13u+th_k-2u]+th_i]=max(0.0,th_v);}
      let th_form=select(select(0.0,2.26e6,th_k==5u),3.03e7,th_k==2u);
      if(th_k>=2u){let th_e=th_v*select(th_form,1.0,th_k==7u);slab[TH_L_inEnergy+th_i]+=max(0.0,-th_e);slab[TH_L_outEnergy+th_i]+=max(0.0,th_e);}
      else{slab[TH_L_liquidOutEnergy+th_i]+=th_v;}
    }
  }
  if(th_i/W==H-1u){slab[TH_L_liquidOutEnergy+th_i]+=max(0.0,slab[FYFF+th_f.w])*CELL*750.0*3e7;}
}
// Reject unresolved transport BEFORE heat/reaction could conceal an invalid
// intermediate mass or sensible energy. No channel is clamped back to zero.
fn th_checkSpecific(th_i:u32,th_p:u32){
  let th_a1=slab[select(F1,W1,th_p==0u)+th_i];let th_a2=slab[select(F2,W2,th_p==0u)+th_i];
  let th_e2=slab[TH_STATE2[th_p]+th_i];
  if(th_a2<=0.0){if(th_e2>0.0){th_failSpecific(1020u+th_p,th_i,th_p,th_e2,0.0);}return;}
  let th_faces=th_four(th_i);let th_x=th_i%W;let th_y=th_i/W;
  let th_neighbors=array<i32,4>(select(-1,i32(th_i)-1,th_x>0u),select(-1,i32(th_i)+1,th_x+1u<W),
    select(-1,i32(th_i)-i32(W),th_y>0u),select(-1,i32(th_i)+i32(W),th_y+1u<H));
  let th_xfield=select(FXFF,FXFW,th_p==0u);let th_yfield=select(FYFF,FYFW,th_p==0u);
  let th_q=vec4f(slab[th_xfield+th_faces.x],-slab[th_xfield+th_faces.y],slab[th_yfield+th_faces.z],-slab[th_yfield+th_faces.w]);
  var th_min=0.0;var th_max=0.0;var th_have=false;
  if(th_a1>0.0){
    let th_e=slab[TH_STATE1[th_p]+th_i]/th_a1;
    if(!valid(th_e)){th_failSpecific(1040u+th_p,th_i,th_p,th_e,0.0);return;}
    th_min=th_e;th_max=th_e;th_have=true;
  }
  for(var th_d=0u;th_d<4u;th_d++){
    if(th_q[th_d]<=0.0 || th_neighbors[th_d]<0){continue;}
    let th_j=u32(th_neighbors[th_d]);let th_a=slab[select(F1,W1,th_p==0u)+th_j];
    if(th_a<=0.0){th_failSpecific(1040u+th_p,th_i,th_p,th_a,0.0);return;}
    let th_e=slab[TH_STATE1[th_p]+th_j]/th_a;
    if(!valid(th_e)){th_failSpecific(1040u+th_p,th_i,th_p,th_e,0.0);return;}
    if(th_have){th_min=min(th_min,th_e);th_max=max(th_max,th_e);}else{th_min=th_e;th_max=th_e;th_have=true;}
  }
  if(!th_have){th_failSpecific(1040u+th_p,th_i,th_p,th_e2,0.0);return;}
  let th_out=dot(max(-th_q,vec4f(0.0)),vec4f(1.0));
  var th_retainedRatio=1.0;if(th_a1>0.0){th_retainedRatio=(th_a1-th_out)/th_a1;}
  // Eight f32 ULPs at unity, amplified by retained-mass cancellation. This is a
  // relative arithmetic tolerance, not an absolute temperature clipping rule.
  let th_tolerance=9.5367431640625e-7/max(1e-3,th_retainedRatio);
  // Compare J, not E/alpha: a representable phase flux can carry subnormal
  // energy, which GPU FTZ may erase. Absolute allowance counts at most 16
  // small-result/input events: donor E reads 4, face formation 4, local E 1,
  // gather results 4, bound products 2, final comparison arithmetic 1.
  // The q/alpha<=1 donor cap bounds amplification of a flushed donor E.
  // Fraction FTZ contributes separately: four phase-face inputs, one old
  // fraction input and four canonical gather operations, times upstream E/a.
  let th_lowEnergy=th_a2*th_min;let th_highEnergy=th_a2*th_max;
  let th_ftzMargin=TH_ENERGY_FTZ_BOUND+TH_FRACTION_FTZ_BOUND*max(abs(th_min),abs(th_max));
  let th_margin=th_tolerance*max(abs(th_lowEnergy),abs(th_highEnergy))+th_ftzMargin;
  if(th_e2<th_lowEnergy-th_margin){th_failSpecific(1000u+th_p,th_i,th_p,th_e2,th_lowEnergy-th_margin);return;}
  if(th_e2>th_highEnergy+th_margin){th_failSpecific(1010u+th_p,th_i,th_p,th_e2,th_highEnergy+th_margin);return;}
}
@compute @workgroup_size(8,8)
fn th_checkTransport(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_k=0u;th_k<8u;th_k++){let th_v=slab[TH_STATE2[th_k]+th_i];
    if(!valid(th_v)){th_fail(3u,100u+th_k,th_i,th_v,0.0);return;}
    if(th_v<0.0){th_fail(3u,200u+th_k,th_i,th_v,0.0);return;}}
  let th_ref=th_volume2(th_i)*1.2;
  let th_gas=th_gasMass(th_i,2u);let th_vap=slab[TH_GF2+th_i]+slab[TH_GS2+th_i];
  if(th_gas>1.1*th_ref+CELL*1.2*2e-6){th_fail(3u,300u,th_i,th_gas,1.1*th_ref+CELL*1.2*2e-6);return;}
  if(th_vap>0.1*th_ref+CELL*1.2*2e-6){th_fail(3u,301u,th_i,th_vap,0.1*th_ref+CELL*1.2*2e-6);return;}
  if(slab[W2+th_i]<0.0){th_fail(3u,410u,th_i,slab[W2+th_i],0.0);return;}
  if(slab[F2+th_i]<0.0){th_fail(3u,411u,th_i,slab[F2+th_i],0.0);return;}
  th_checkSpecific(th_i,0u);th_checkSpecific(th_i,1u);
}
// q.y is the sum-normalization of geometric weights; no cross-cell race.
// Energy is allocated per-cell by footprint, then by local phase capacity.
// Empty-cell shares are not delivered and are absent from igniter ledger.
@compute @workgroup_size(8,8)
fn th_ignite(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live() || solid(th_i)){return;}
  let th_x=(f32(th_i%W)+0.5)*DX;let th_y=(f32(th_i/W)+0.5)*DY;
  let th_caps=vec3f(th_capacity(th_i,0u),th_capacity(th_i,1u),th_capacity(th_i,2u));let th_sum=dot(th_caps,vec3f(1.0));if(th_sum<=0.0){return;}
  for(var th_k=0u;th_k<atomicLoad(&stateMeta[M_commandCount]);th_k++){
    let th_c=commands[2u*th_k];let th_q=commands[2u*th_k+1u];if(th_c.x<1.5){continue;}
    if(!valid(th_q.z) || th_q.z<0.0 || th_q.z>5000.0){th_fail(4u,3u,th_i,th_q.z,5000.0);return;}
    let th_e=th_q.z*mf(M_dt)*th_q.y*sourceWeight(th_x,th_y,th_c);
    for(var th_p=0u;th_p<3u;th_p++){slab[th_energyOffset(th_p)+th_i]+=th_e*th_caps[th_p]/th_sum;}
    slab[TH_L_igniterEnergy+th_i]+=th_e;
  }
}
fn th_exchange(th_i:u32,th_a:u32,th_j:u32,th_b:u32,th_h:f32){
  let th_ca=th_capacity(th_i,th_a);let th_cb=th_capacity(th_j,th_b);if(th_ca<=0.0 || th_cb<=0.0 || th_h<=0.0){return;}
  let th_ea=th_energyOffset(th_a)+th_i;let th_eb=th_energyOffset(th_b)+th_j;
  var th_q=(slab[th_ea]/th_ca-slab[th_eb]/th_cb)*(1.0-exp(-th_h*mf(M_dt)*(1.0/th_ca+1.0/th_cb)))/(1.0/th_ca+1.0/th_cb);
  if(!valid(th_q)){th_fail(10u,1100u,th_i,th_q,0.0);return;}
  let th_source=select(slab[th_eb],slab[th_ea],th_q>=0.0);
  if(!valid(th_source) || th_source<0.0){th_fail(10u,1101u,th_i,th_source,0.0);return;}
  // Limit one shared transfer, not either resulting stock. Rounding the
  // exponential solution can otherwise overspend a tiny hot capacity.
  if(th_q>=0.0){th_q=min(th_q,th_source);}else{th_q=-min(-th_q,th_source);}
  slab[th_ea]-=th_q;slab[th_eb]+=th_q;
}
@compute @workgroup_size(8,8)
fn th_heatLocal(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live() || solid(th_i)){return;}
  for(var th_a=0u;th_a<3u;th_a++){for(var th_b=th_a+1u;th_b<3u;th_b++){
    th_exchange(th_i,th_a,th_i,th_b,DEPTH*min(DX,DY)*min(th_fraction(th_i,th_a),th_fraction(th_i,th_b))*select(100.0,200.0,th_b==2u));
  }}
}
${heat('X', 0)}${heat('X', 1)}${heat('Y', 0)}${heat('Y', 1)}
// Five receiver slots: local, left, right, bottom, top. Demand and capacity
// passes gather every donor of BOTH liquids before any mutation.
fn th_neighbor(th_i:u32,th_d:u32)->i32{
  if(th_d==0u){return i32(th_i);}if(th_d==1u && th_i%W>0u){return i32(th_i)-1;}if(th_d==2u && th_i%W+1u<W){return i32(th_i)+1;}
  if(th_d==3u && th_i/W>0u){return i32(th_i)-i32(W);}if(th_d==4u && th_i/W+1u<H){return i32(th_i)+i32(W);}return -1;
}
fn th_evfield(th_p:u32,th_d:u32)->u32{return TH_EVW0+(th_p*5u+th_d)*${stride}u;}
fn th_room(th_i:u32)->f32{return max(0.0,min(th_volume2(th_i)*1.2*0.1-slab[TH_GF2+th_i]-slab[TH_GS2+th_i],th_volume2(th_i)*1.2*1.1-th_gasMass(th_i,2u)));}
@compute @workgroup_size(8,8)
fn th_evapDemand(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_total=max(0.0,slab[W2+th_i]+slab[F2+th_i]);
  for(var th_p=0u;th_p<2u;th_p++){
    let th_t=th_temperature(th_i,th_p);slab[select(TH_EV_TF,TH_EV_TW,th_p==0u)+th_i]=th_t;
    let th_onset=select(340.0,373.15,th_p==0u);let th_mass=th_fraction(th_i,th_p)*CELL*select(750.0,1000.0,th_p==0u);
    var th_requests=array<f32,5>(0.0,0.0,0.0,0.0,0.0);var th_sum=0.0;
    if(!solid(th_i) && th_t>th_onset && th_mass>0.0 && th_total>0.0){
      for(var th_d=0u;th_d<5u;th_d++){
        let th_jj=th_neighbor(th_i,th_d);if(th_jj<0){continue;}let th_j=u32(th_jj);if(solid(th_j) || th_volume2(th_j)<=CELL*1e-6){continue;}
        var th_area=select(DX,DY,th_d==1u || th_d==2u)*DEPTH*th_total*th_fraction(th_j,2u);
        if(th_d==0u){th_area=DX*DEPTH*min(th_total,th_fraction(th_j,2u));}
        let th_density=slab[select(TH_GF2,TH_GS2,th_p==0u)+th_j]/th_volume2(th_j);
        let th_request=select(0.002,0.001,th_p==0u)*th_area*th_fraction(th_i,th_p)/th_total*(th_t-th_onset)*max(0.0,1.0-th_density/select(2.0,0.6,th_p==0u))*mf(M_dt);
        th_requests[th_d]=min(th_request,th_room(th_j));th_sum+=th_requests[th_d];
      }
    }
    let th_cp=select(2200.0,4180.0,th_p==0u);let th_latent=select(3e5,2.26e6,th_p==0u);let th_vcp=select(2000.0,1860.0,th_p==0u);
    let th_above=max(0.0,slab[th_energyOffset(th_p)+th_i]-th_mass*th_cp*(th_onset-TH_REF));
    let th_maximum=min(th_mass,th_above/max(1.0,th_latent+th_vcp*(th_t-TH_REF)-th_cp*(th_onset-TH_REF)));
    var th_scale=0.0;if(th_sum>0.0){th_scale=min(1.0,th_maximum/th_sum)*(1.0-1e-6);}
    for(var th_d=0u;th_d<5u;th_d++){slab[th_evfield(th_p,th_d)+th_i]=th_requests[th_d]*th_scale;}
  }
}
@compute @workgroup_size(8,8)
fn th_evapBudget(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_opposite=array<u32,5>(0u,2u,1u,4u,3u);var th_sum=0.0;
  for(var th_d=0u;th_d<5u;th_d++){let th_j=th_neighbor(th_i,th_d);if(th_j<0){continue;}
    for(var th_p=0u;th_p<2u;th_p++){th_sum+=slab[th_evfield(th_p,th_opposite[th_d])+u32(th_j)];}}
  var th_scale=1.0;if(th_sum>0.0){th_scale=min(1.0,th_room(th_i)/th_sum)*(1.0-1e-6);}slab[TH_EV_RECEIVE+th_i]=th_scale;
}
fn th_acceptedEvaporation(th_i:u32,th_p:u32)->f32{
  var th_out=0.0;
  for(var th_d=0u;th_d<5u;th_d++){let th_j=th_neighbor(th_i,th_d);if(th_j>=0){
    th_out+=slab[th_evfield(th_p,th_d)+th_i]*slab[TH_EV_RECEIVE+u32(th_j)];}}
  return th_out;
}
// Resolve donor enthalpy before any receiver gathers. EV_TW/TF are scratch:
// demand writes old K; resolve replaces them with common excess K above REF.
// Keeping excess directly avoids subtracting two nearby absolute temperatures.
@compute @workgroup_size(8,8)
fn th_evapResolve(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_p=0u;th_p<2u;th_p++){
    let th_offset=select(TH_EV_TF,TH_EV_TW,th_p==0u)+th_i;
    let th_out=th_acceptedEvaporation(th_i,th_p);slab[th_offset]=0.0;
    if(th_out<=0.0){continue;}
    let th_rho=select(750.0,1000.0,th_p==0u);let th_cp=select(2200.0,4180.0,th_p==0u);
    let th_vcp=select(2000.0,1860.0,th_p==0u);let th_latent=select(3e5,2.26e6,th_p==0u);
    let th_remaining=slab[select(F2,W2,th_p==0u)+th_i]-th_out/(CELL*th_rho);
    let th_sensible=slab[th_energyOffset(th_p)+th_i]-th_latent*th_out;
    let th_capacity=th_remaining*CELL*th_rho*th_cp+th_out*th_vcp;
    if(!valid(th_remaining) || th_remaining<0.0){th_fail(8u,900u,th_i,th_remaining,0.0);return;}
    if(!valid(th_sensible) || th_sensible<0.0){th_fail(8u,901u,th_i,th_sensible,0.0);return;}
    if(!valid(th_capacity) || th_capacity<=0.0){th_fail(8u,902u,th_i,th_capacity,0.0);return;}
    let th_excess=th_sensible/th_capacity;
    if(!valid(th_excess)){th_fail(8u,901u,th_i,th_excess,0.0);return;}
    slab[th_offset]=th_excess;
  }
}
@compute @workgroup_size(8,8)
fn th_evapApply(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  let th_opposite=array<u32,5>(0u,2u,1u,4u,3u);
  for(var th_p=0u;th_p<2u;th_p++){
    var th_out=0.0;var th_in=0.0;var th_e=0.0;let th_cp=select(2000.0,1860.0,th_p==0u);
    for(var th_d=0u;th_d<5u;th_d++){let th_jj=th_neighbor(th_i,th_d);if(th_jj<0){continue;}let th_j=u32(th_jj);
      th_out+=slab[th_evfield(th_p,th_d)+th_i]*slab[TH_EV_RECEIVE+th_j];
      let th_m=slab[th_evfield(th_p,th_opposite[th_d])+th_j]*slab[TH_EV_RECEIVE+th_i];th_in+=th_m;
      th_e+=th_m*th_cp*slab[select(TH_EV_TF,TH_EV_TW,th_p==0u)+th_j];
    }
    if(th_out>0.0){
      let th_rho=select(750.0,1000.0,th_p==0u);let th_lcp=select(2200.0,4180.0,th_p==0u);
      let th_remaining=slab[select(F2,W2,th_p==0u)+th_i]-th_out/(CELL*th_rho);
      slab[select(F2,W2,th_p==0u)+th_i]=th_remaining;
      slab[th_energyOffset(th_p)+th_i]=th_remaining*CELL*th_rho*th_lcp*slab[select(TH_EV_TF,TH_EV_TW,th_p==0u)+th_i];
    }
    slab[select(TH_GF2,TH_GS2,th_p==0u)+th_i]+=th_in;slab[TH_EG2+th_i]+=th_e;
    slab[select(TH_L_evaporatedFuel,TH_L_evaporatedWater,th_p==0u)+th_i]=th_out;
  }
}
@compute @workgroup_size(8,8)
fn th_reactLoss(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live() || solid(th_i)){return;}
  if(th_temperature(th_i,2u)>=600.0){
    // f32 reciprocal immediately BELOW 1/3; multiplication has a tighter WGSL
    // accuracy contract than division (which permits 2.5 ULP error).
    var th_dm=min(min(slab[TH_GF2+th_i],slab[TH_GO2+th_i]*0x1.555554p-2),slab[TH_GF2+th_i]*(1.0-exp(-20.0*mf(M_dt))));
    // Round the shared reaction extent DOWN by one positive f32 ULP. This
    // also protects a fused O-3*dm subtraction without clamping its result.
    // This limits the transfer, never clamps either remaining species stock.
    if(th_dm>0.0){th_dm=bitcast<f32>(bitcast<u32>(th_dm)-1u);}
    let th_oxygenTransfer=3.0*th_dm;
    slab[TH_GF2+th_i]-=th_dm;slab[TH_GO2+th_i]-=th_oxygenTransfer;
    slab[TH_GP2+th_i]+=th_dm+th_oxygenTransfer;
    slab[TH_EG2+th_i]+=3.03e7*th_dm;slab[TH_L_burnedFuel+th_i]=th_dm;
  }
  for(var th_p=0u;th_p<3u;th_p++){
    let th_t=th_temperature(th_i,th_p);let th_e=th_energyOffset(th_p)+th_i;
    let th_power=2.0*DX*DY*th_fraction(th_i,th_p)*(2.0*max(0.0,th_t-TH_AMBIENT)+0.15*5.670374419e-8*max(0.0,pow(th_t,4.0)-pow(TH_AMBIENT,4.0)));
    let th_loss=min(max(0.0,slab[th_e]),th_power*mf(M_dt));slab[th_e]-=th_loss;slab[TH_L_heatLoss+th_i]+=th_loss;
  }
}
fn th_inventory(th_i:u32,th_s:u32)->vec2f{
  var th_offsets=TH_STATE0;if(th_s==2u){th_offsets=TH_STATE2;}
  let th_w=slab[select(W0,W2,th_s==2u)+th_i]*CELL*1000.0;let th_f=slab[select(F0,F2,th_s==2u)+th_i]*CELL*750.0;
  var th_m=th_w+th_f;for(var th_k=2u;th_k<7u;th_k++){th_m+=slab[th_offsets[th_k]+th_i];}
  let th_e=slab[th_offsets[0]+th_i]+slab[th_offsets[1]+th_i]+slab[th_offsets[7]+th_i]+th_f*3e7+slab[th_offsets[2]+th_i]*3.03e7+slab[th_offsets[5]+th_i]*2.26e6;
  return vec2f(th_m,th_e);
}
@compute @workgroup_size(8,8)
fn th_validate(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_k=0u;th_k<8u;th_k++){let th_v=slab[TH_STATE2[th_k]+th_i];
    if(!valid(th_v)){th_fail(5u,100u+th_k,th_i,th_v,0.0);return;}
    if(th_v<0.0){th_fail(5u,200u+th_k,th_i,th_v,0.0);return;}}
  let th_ref=th_volume2(th_i)*1.2;let th_m=th_gasMass(th_i,2u);let th_vap=slab[TH_GF2+th_i]+slab[TH_GS2+th_i];
  if(th_m>1.1*th_ref+CELL*1.2*2e-6){th_fail(5u,300u,th_i,th_m,1.1*th_ref+CELL*1.2*2e-6);return;}
  if(th_vap>0.1*th_ref+CELL*1.2*2e-6){th_fail(5u,301u,th_i,th_vap,0.1*th_ref+CELL*1.2*2e-6);return;}
  for(var th_p=0u;th_p<2u;th_p++){let th_a=slab[select(W2,F2,th_p==1u)+th_i];
    if(!valid(th_a)){th_fail(5u,400u+th_p,th_i,th_a,0.0);return;}
    if(th_a<0.0){th_fail(5u,410u+th_p,th_i,th_a,0.0);return;}}
  if(solid(th_i) && (th_m>0.0 || slab[TH_EW2+th_i]+slab[TH_EF2+th_i]+slab[TH_EG2+th_i]>0.0)){th_fail(5u,500u,th_i,th_m,0.0);return;}
  if(th_ref>0.0 && valid(th_m) && valid(th_vap)){
    atomicMax(&stateMeta[TH_M_maxGasRatio],bitcast<u32>(max(0.0,th_m/th_ref)));
    atomicMax(&stateMeta[TH_M_maxVapourRatio],bitcast<u32>(max(0.0,th_vap/th_ref)));
  }
  for(var th_p=0u;th_p<3u;th_p++){let th_t=th_temperature(th_i,th_p);if(valid(th_t) && th_t>=0.0){atomicMax(&stateMeta[TH_M_maxTemperature],bitcast<u32>(th_t));}else{th_fail(5u,600u+th_p,th_i,th_t,0.0);return;}}
  let th_old=th_inventory(th_i,0u);let th_new=th_inventory(th_i,2u);
  var th_mout=0.0;for(var th_k=2u;th_k<7u;th_k++){th_mout+=slab[TH_L[th_k]+th_i]+slab[TH_L[13u+th_k-2u]+th_i]-slab[TH_L[8u+th_k-2u]+th_i];}
  if(th_i/W==H-1u){let th_faceIndex=vi(th_i%W,H);th_mout+=CELL*(1000.0*slab[FYFW+th_faceIndex]+750.0*slab[FYFF+th_faceIndex]);}
  slab[TH_MASS_ERROR+th_i]=th_new.x-th_old.x+th_mout-slab[TH_L_sourceMass+th_i];
  slab[TH_ENERGY_ERROR+th_i]=th_new.y-th_old.y+slab[TH_L_displacedEnergy+th_i]+slab[TH_L_outEnergy+th_i]+slab[TH_L_liquidOutEnergy+th_i]+slab[TH_L_heatLoss+th_i]-slab[TH_L_sourceEnergy+th_i]-slab[TH_L_inEnergy+th_i]-slab[TH_L_igniterEnergy+th_i];
}
var<workgroup> th_sums:array<vec4f,64>;
// Global conservative residual, before either cold or thermal commit.
@compute @workgroup_size(8,8)
fn th_balance(@builtin(local_invocation_index) th_t:u32){
  var th_v=vec4f(0.0);let th_active=th_live();
  if(th_active){for(var th_i=th_t;th_i<N;th_i+=64u){th_v+=vec4f(slab[TH_MASS_ERROR+th_i],slab[TH_ENERGY_ERROR+th_i],abs(th_inventory(th_i,0u)));}}
  th_sums[th_t]=th_v;workgroupBarrier();
  for(var th_s=32u;th_s>0u;th_s/=2u){if(th_t<th_s){th_sums[th_t]+=th_sums[th_t+th_s];}workgroupBarrier();}
  if(th_t==0u && th_active){ms(TH_M_massResidual,th_sums[0].x);ms(TH_M_energyResidual,th_sums[0].y);
    if(!valid(th_sums[0].x) || abs(th_sums[0].x)>max(CELL*1e-5,th_sums[0].z*5e-5)){th_fail(6u,700u,0xffffffffu,th_sums[0].x,max(CELL*1e-5,th_sums[0].z*5e-5));}
    if(!valid(th_sums[0].y) || abs(th_sums[0].y)>max(1e-5,th_sums[0].w*5e-5)){th_fail(6u,701u,0xffffffffu,th_sums[0].y,max(1e-5,th_sums[0].w*5e-5));}}
}
@compute @workgroup_size(8,8)
fn th_commit(@builtin(global_invocation_id) th_gid:vec3u){
  let th_i=th_gid.x*8u+th_gid.y;if(th_i>=N || !th_live()){return;}
  for(var th_k=0u;th_k<8u;th_k++){slab[TH_STATE0[th_k]+th_i]=slab[TH_STATE2[th_k]+th_i];}
}
@compute @workgroup_size(8,8)
fn th_ledger(@builtin(local_invocation_index) th_t:u32){
  let th_active=th_live();
  for(var th_k=0u;th_k<${ledger.length}u;th_k++){
    var th_sum=0.0;if(th_active){for(var th_i=th_t;th_i<N;th_i+=64u){th_sum+=slab[TH_L[th_k]+th_i];}}
    th_sums[th_t]=vec4f(th_sum,0.0,0.0,0.0);workgroupBarrier();
    for(var th_s=32u;th_s>0u;th_s/=2u){if(th_t<th_s){th_sums[th_t]+=th_sums[th_t+th_s];}workgroupBarrier();}
    if(th_t==0u && th_active){ms(TH_LM[th_k],mf(TH_LM[th_k])+th_sums[0].x);}workgroupBarrier();
  }
}
`;
}
