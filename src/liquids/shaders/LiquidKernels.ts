/** Native WGSL for the provisional cold mixture/VOF candidate. All conserved
 * fields and the ledger are f32 storage, never half precision render targets.
 * A single storage slab keeps the number of WebGPU bindings independent of the
 * number of pressure, flux, and limiter fields.
 */
export const LIQUID_FIELDS = [
  'W0', 'F0', 'W1', 'F1', 'W2', 'F2', 'U0', 'U1', 'V0', 'V1',
  'P', 'P0', 'R', 'Z', 'D', 'AP', 'DIAG', 'RHS', 'NX', 'NY', 'PLANE',
  'FXLW', 'FXLF', 'FXDW', 'FXDF', 'FYLW', 'FYLF', 'FYDW', 'FYDF',
  'FXFW', 'FXFF', 'FYFW', 'FYFF', 'LOWW', 'LOWF',
  'RPW', 'RMW', 'RPF', 'RMF', 'RPG', 'RMG', 'ACCW', 'ACCF', 'SOLID',
] as const;

export type LiquidField = typeof LIQUID_FIELDS[number];
export const LIQUID_META = {
  maxRate: 0, dt: 1, flag: 2, halt: 3, time: 4, timeCompensation: 5,
  steps: 6, initialResidual2: 7, rz: 8, dAp: 9, beta: 10, active: 11,
  iterations: 12, maxCfl: 13, maxDivergenceDt: 14, fractionViolation: 15,
  acceptedWater: 16, acceptedFuel: 17, rejectedWater: 18, rejectedFuel: 19,
  outWater: 20, outFuel: 21, pressureResidual2: 22, pressureFailure: 23,
  correctedFaces: 24, limitedFaces: 25, initialWater: 26, initialFuel: 27,
  commandCount: 28, requestedWater: 29, requestedFuel: 30, lastAttemptDt: 31,
  fluxRepairActive: 32, fluxRepairAttempts: 33, fluxRepairIterations: 34,
  fluxRepairLimitedFaces: 35, fluxRepairFailure: 36,
} as const;
export const LIQUID_META_BYTES = 148;

export function liquidComputeWgsl(nx: number, ny: number, dx: number, dy: number,
  depth: number, stride: number, pressureLanes: 64 | 256, thermalForce = false): string {
  const pressureSide = pressureLanes === 256 ? 16 : 8;
  const fields = LIQUID_FIELDS.map((name, i) => `const ${name}:u32=${i * stride}u;`).join('\n');
  const metaConstants = Object.entries(LIQUID_META).map(([name, value]) => `const M_${name}:u32=${value}u;`).join('\n');
  return /* wgsl */ `
const W:u32=${nx}u; const H:u32=${ny}u; const N:u32=${nx * ny}u;
const DX:f32=${dx}; const DY:f32=${dy}; const DEPTH:f32=${depth};
const CELL:f32=${dx * dy * depth};
const UX:u32=${nx + 1}u; const UN:u32=${(nx + 1) * ny}u;
const VN:u32=${nx * (ny + 1)}u;
const CFL_ACCEPT:f32=0.45; const CFL_DT_TARGET:f32=0.42;
const MAX_DT:f32=0.008333333333333333;
const MAX_DTDIV:f32=1e-5;
${thermalForce ? 'const THERMAL_DONOR_RETENTION:f32=0.001;' : ''}
const AIR:f32=1.2; const WATER:f32=1000.0; const FUEL:f32=750.0;
${fields}
${metaConstants}
@group(0) @binding(0) var<storage,read_write> slab:array<f32>;
@group(0) @binding(1) var<storage,read_write> stateMeta:array<atomic<u32>>;
@group(0) @binding(2) var<storage,read> commands:array<vec4f>;

fn mf(k:u32)->f32 { return bitcast<f32>(atomicLoad(&stateMeta[k])); }
fn ms(k:u32,v:f32) { atomicStore(&stateMeta[k],bitcast<u32>(v)); }
fn valid(v:f32)->bool { return v==v && abs(v)<3.402823e38; }
fn ci(x:u32,y:u32)->u32 { return y*W+x; }
fn ui(x:u32,y:u32)->u32 { return y*UX+x; }
fn vi(x:u32,y:u32)->u32 { return y*W+x; }
fn solid(i:u32)->bool { return slab[SOLID+i]>0.5; }
fn rho(i:u32)->f32 {
  let w=slab[W1+i]; let f=slab[F1+i];
  return AIR+(WATER-AIR)*w+(FUEL-AIR)*f;
}
fn coeff(a:u32,b:u32,spacing:f32)->f32 {
  return 2.0/(rho(a)+rho(b))/(spacing*spacing);
}
fn total(i:u32)->f32 { return slab[W1+i]+slab[F1+i]; }
fn totalNeighbor(x:i32,y:i32,original:u32)->f32 {
  if (x<0 || x>=i32(W) || y<0 || y>=i32(H)) { return total(original); }
  let i=ci(u32(x),u32(y));
  if (solid(i)) { return total(original); }
  return total(i);
}
fn sourceWeight(x:f32,y:f32,cmd:vec4f)->f32 {
  let sigma=max(cmd.w*0.5,max(DX,DY)*0.7);
  let d=distance(vec2f(x,y),cmd.yz);
  if (d>3.0*sigma) { return 0.0; }
  let q=d/sigma;
  return exp(-0.5*q*q);
}

// The rate reduction never reads back to the CPU. Positive f32 bit patterns
// preserve order under atomicMax; each substep receives its own frozen dt.
@compute @workgroup_size(8,8)
fn beginFrame(@builtin(global_invocation_id) gid:vec3u) {
  if ((gid.x*8u+gid.y)==0u) { atomicStore(&stateMeta[M_halt],0u); }
}
@compute @workgroup_size(8,8)
fn beginStep(@builtin(global_invocation_id) gid:vec3u) {
  if ((gid.x*8u+gid.y)==0u) {
    if (atomicLoad(&stateMeta[M_halt])!=0u) { return; }
    atomicStore(&stateMeta[M_maxRate],0u);
    atomicStore(&stateMeta[M_maxCfl],0u);
    atomicStore(&stateMeta[M_maxDivergenceDt],0u);
    atomicStore(&stateMeta[M_fractionViolation],0u);
    atomicStore(&stateMeta[M_pressureFailure],0u);
    atomicStore(&stateMeta[M_correctedFaces],0u);
    atomicStore(&stateMeta[M_limitedFaces],0u);
    atomicStore(&stateMeta[M_fluxRepairActive],0u);
    atomicStore(&stateMeta[M_fluxRepairIterations],0u);
    atomicStore(&stateMeta[M_fluxRepairLimitedFaces],0u);
    atomicStore(&stateMeta[M_fluxRepairFailure],0u);
    atomicStore(&stateMeta[M_flag],0u);
  }
}
@compute @workgroup_size(8,8)
fn rate(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y);
  if (i>=N || atomicLoad(&stateMeta[M_halt])!=0u) { return; }
  let x=i%W; let y=i/W;
  let u=max(abs(slab[U0+ui(x,y)]),abs(slab[U0+ui(x+1u,y)]));
  let v=max(abs(slab[V0+vi(x,y)]),abs(slab[V0+vi(x,y+1u)]));
  atomicMax(&stateMeta[M_maxRate],bitcast<u32>(u/DX+v/DY));
}
@compute @workgroup_size(8,8)
fn freezeDt(@builtin(global_invocation_id) gid:vec3u) {
  if ((gid.x*8u+gid.y)!=0u) { return; }
  if (atomicLoad(&stateMeta[M_halt])!=0u) { ms(M_dt,0.0); return; }
  var r=mf(M_maxRate);
  let count=atomicLoad(&stateMeta[M_commandCount]);
  for (var k=0u;k<count;k=k+1u) {
    let c=commands[2u*k]; let q=commands[2u*k+1u];
    if (c.x<1.5 && q.x>0.0 && q.y>0.0) { r=max(r,0.5/DY); }
  }
  let a=${thermalForce ? 'THF_MAX_COMBINED_ACCELERATION' : '9.81'}/DY;
  // r is measured on committed pre-projection velocities. The upcoming
  // pressure solve can raise a local outgoing sum, so dt reserves 0.03 CFL
  // before the strict projected-velocity check below. This is a provisional
  // measured margin, not a proof for every imported scene.
  let wave=2.0*CFL_DT_TARGET/(r+sqrt(r*r+4.0*a*CFL_DT_TARGET));
  let dt=min(MAX_DT,wave);
  ms(M_dt,dt);
  ms(M_lastAttemptDt,dt);
}
@compute @workgroup_size(8,8)
fn inject(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=N) { return; }
  let x=i%W; let y=i/W;
  var w=slab[W0+i]; var f=slab[F0+i];
  var acceptedW=0.0; var acceptedF=0.0;
  if (atomicLoad(&stateMeta[M_halt])==0u && !solid(i)) {
    let px=(f32(x)+0.5)*DX; let py=(f32(y)+0.5)*DY;
    let count=atomicLoad(&stateMeta[M_commandCount]);
    let dt=mf(M_dt);
    for (var k=0u;k<count;k=k+1u) {
      let c=commands[2u*k]; let q=commands[2u*k+1u];
      if (c.x>1.5 || q.y<=0.0 || q.x<=0.0) { continue; }
      let requested=q.x*0.001*dt*q.y*sourceWeight(px,py,c)/CELL;
      let available=max(0.0,1.0-w-f);
      let added=min(requested,available);
      if (c.x<0.5) { w=w+added; acceptedW=acceptedW+added*CELL; }
      else { f=f+added; acceptedF=acceptedF+added*CELL; }
    }
  }
  slab[W1+i]=w; slab[F1+i]=f;
  slab[ACCW+i]=acceptedW; slab[ACCF+i]=acceptedF;
}

fn sampleU(px:f32,py:f32)->f32 {
  let xx=clamp(px,0.0,f32(W)); let yy=clamp(py,0.0,f32(H-1u));
  let x0=u32(floor(xx)); let y0=u32(floor(yy));
  let x1=min(x0+1u,W); let y1=min(y0+1u,H-1u);
  let tx=xx-f32(x0); let ty=yy-f32(y0);
  return mix(mix(slab[U0+ui(x0,y0)],slab[U0+ui(x1,y0)],tx),
    mix(slab[U0+ui(x0,y1)],slab[U0+ui(x1,y1)],tx),ty);
}
fn sampleV(px:f32,py:f32)->f32 {
  let xx=clamp(px,0.0,f32(W-1u)); let yy=clamp(py,0.0,f32(H));
  let x0=u32(floor(xx)); let y0=u32(floor(yy));
  let x1=min(x0+1u,W-1u); let y1=min(y0+1u,H);
  let tx=xx-f32(x0); let ty=yy-f32(y0);
  return mix(mix(slab[V0+vi(x0,y0)],slab[V0+vi(x1,y0)],tx),
    mix(slab[V0+vi(x0,y1)],slab[V0+vi(x1,y1)],tx),ty);
}
fn blockedU(x:u32,y:u32)->bool {
  if (x==0u || x==W) { return true; }
  return solid(ci(x-1u,y)) || solid(ci(x,y));
}
fn blockedV(x:u32,y:u32)->bool {
  if (y==0u) { return true; }
  if (solid(ci(x,y-1u))) { return true; }
  return y<H && solid(ci(x,y));
}
@compute @workgroup_size(8,8)
fn advectU(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  if (blockedU(x,y)) { slab[U1+i]=0.0; return; }
  let dt=mf(M_dt);
  let ux=slab[U0+i]; let vy=sampleV(f32(x)-0.5,f32(y)+0.5);
  slab[U1+i]=sampleU(f32(x)-ux*dt/DX,f32(y)-vy*dt/DY);
}
@compute @workgroup_size(8,8)
fn advectV(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  if (blockedV(x,y)) { slab[V1+i]=0.0; return; }
  let dt=mf(M_dt);
  let ux=sampleU(f32(x)+0.5,f32(y)-0.5); let vy=slab[V0+i];
  // p = p' + rho_air*g*(domainTop-y). Algebraically this removes the ambient
  // hydrostatic column from the pressure unknown while retaining the same
  // variable-density face beta and atmospheric p'=0 top boundary. Pure air
  // receives exactly zero force, without altering any phase density.
  let lower=rho(ci(x,y-1u));
  var gravityFactor=(lower-AIR)/lower;
  if (y<H) {
    let upper=rho(ci(x,y));
    gravityFactor=((lower-AIR)+(upper-AIR))/(lower+upper);
  }
  var value=sampleV(f32(x)-ux*dt/DX,f32(y)-vy*dt/DY)-9.81*gravityFactor*dt;
${thermalForce ? `  if (atomicLoad(&stateMeta[M_halt])!=0u || atomicLoad(&stateMeta[M_flag])!=0u) {
    slab[V1+i]=slab[V0+i]; return;
  }
  let lowerForce=thf_cellForce(ci(x,y-1u));
  var thermalAcceleration=thf_topAcceleration(lowerForce,lower);
  if (y<H) { thermalAcceleration=thf_faceAcceleration(lowerForce,thf_cellForce(ci(x,y)),lower,rho(ci(x,y))); }
  if (thermalAcceleration.ok==0u) { th_fail(7u,800u,ci(x,y-1u),thermalAcceleration.value,THF_MAX_THERMAL_ACCELERATION); slab[V1+i]=0.0; return; }
  value+=dt*thermalAcceleration.value;` : ''}
  let count=atomicLoad(&stateMeta[M_commandCount]);
  let px=(f32(x)+0.5)*DX; let py=f32(y)*DY;
  var locallyAccepted=0.0;
  if (y>0u) { locallyAccepted=locallyAccepted+slab[ACCW+ci(x,y-1u)]+slab[ACCF+ci(x,y-1u)]; }
  if (y<H) { locallyAccepted=locallyAccepted+slab[ACCW+ci(x,y)]+slab[ACCF+ci(x,y)]; }
  for (var k=0u;k<count;k=k+1u) {
    let c=commands[2u*k]; let q=commands[2u*k+1u];
    if (c.x<1.5 && q.x>0.0 && locallyAccepted>0.0 && sourceWeight(px,py,c)>0.6) { value=min(value,-0.5); }
  }
  slab[V1+i]=value;
}

// Full mixture includes air. The top is p=0 at a half-cell face; side and
// bottom boundaries and all grid-aligned solids are exact zero-normal faces.
fn diagonal(i:u32,x:u32,y:u32)->f32 {
  if (solid(i)) { return 1.0; }
  var result=0.0;
  if (x>0u && !solid(i-1u)) { result=result+coeff(i,i-1u,DX); }
  if (x+1u<W && !solid(i+1u)) { result=result+coeff(i,i+1u,DX); }
  if (y>0u && !solid(i-W)) { result=result+coeff(i,i-W,DY); }
  if (y+1u<H) {
    if (!solid(i+W)) { result=result+coeff(i,i+W,DY); }
  } else { result=result+2.0/(rho(i)*DY*DY); }
  return result;
}
fn matrixD(i:u32,x:u32,y:u32)->f32 {
  if (solid(i)) { return 0.0; }
  var result=slab[DIAG+i]*slab[D+i];
  if (x>0u && !solid(i-1u)) { result=result-coeff(i,i-1u,DX)*slab[D+i-1u]; }
  if (x+1u<W && !solid(i+1u)) { result=result-coeff(i,i+1u,DX)*slab[D+i+1u]; }
  if (y>0u && !solid(i-W)) { result=result-coeff(i,i-W,DY)*slab[D+i-W]; }
  if (y+1u<H && !solid(i+W)) { result=result-coeff(i,i+W,DY)*slab[D+i+W]; }
  return result;
}
fn matrixCommittedPressure(i:u32,x:u32,y:u32,d:f32)->f32 {
  if (solid(i)) { return 0.0; }
  var result=d*slab[P0+i];
  if (x>0u && !solid(i-1u)) { result=result-coeff(i,i-1u,DX)*slab[P0+i-1u]; }
  if (x+1u<W && !solid(i+1u)) { result=result-coeff(i,i+1u,DX)*slab[P0+i+1u]; }
  if (y>0u && !solid(i-W)) { result=result-coeff(i,i-W,DY)*slab[P0+i-W]; }
  if (y+1u<H && !solid(i+W)) { result=result-coeff(i,i+W,DY)*slab[P0+i+W]; }
  return result;
}
var<workgroup> reductionA:array<f32,${pressureLanes}>;
var<workgroup> reductionB:array<f32,${pressureLanes}>;
var<workgroup> scalarA:f32;
var<workgroup> scalarB:f32;
var<workgroup> solveActive:u32;
fn reducePair(t:u32) {
  workgroupBarrier();
  var stride=${pressureLanes / 2}u;
  loop {
    if (stride==0u) { break; }
    if (t<stride) { reductionA[t]=reductionA[t]+reductionA[t+stride]; reductionB[t]=reductionB[t]+reductionB[t+stride]; }
    workgroupBarrier();
    stride=stride/2u;
  }
}
// One workgroup performs the entire PCG solve. workgroupUniformLoad gives all
// lanes the same stop decision before the next set of barriers. 512 iterations
// is a failure ceiling, not a claim of convergence or acceptable cost.
@compute @workgroup_size(${pressureSide},${pressureSide})
fn pressure(@builtin(local_invocation_index) t:u32) {
  let dt=mf(M_dt);
  let halted=atomicLoad(&stateMeta[M_halt])!=0u;
  var localR2=0.0; var localRz=0.0;
  for (var i=t;i<N;i=i+${pressureLanes}u) {
    let x=i%W; let y=i/W;
    let d=diagonal(i,x,y);
    var rhs=0.0;
    if (!solid(i) && dt>0.0) {
      let divergence=(slab[U1+ui(x+1u,y)]-slab[U1+ui(x,y)])/DX
        +(slab[V1+vi(x,y+1u)]-slab[V1+vi(x,y)])/DY;
      rhs=-divergence/dt;
    }
    // P0 belongs to the last accepted state. Recompute the residual with
    // this substep's density coefficients; a rejected candidate never warms
    // the next solve.
    let residual=rhs-matrixCommittedPressure(i,x,y,d);
    let z=residual/d;
    slab[DIAG+i]=d; slab[RHS+i]=rhs; slab[P+i]=slab[P0+i];
    slab[R+i]=residual; slab[Z+i]=z; slab[D+i]=z;
    localR2=localR2+residual*residual; localRz=localRz+residual*z;
  }
  storageBarrier();
  reductionA[t]=localR2; reductionB[t]=localRz;
  reducePair(t);
  if (t==0u) {
    let r2=reductionA[0]; let rz=reductionB[0];
    if (!halted) {
      ms(M_initialResidual2,r2); ms(M_pressureResidual2,r2);
      ms(M_rz,rz); atomicStore(&stateMeta[M_iterations],0u);
    }
    var needsSolve=false;
    if (dt>0.0 && !halted) {
      // r = rhs-Ap = -div(u_projected)/dt; dt²*sqrt(sum r²)
      // bounds every cell's |dt*div|. Reserve 75% for f32 drift;
      // gatherValidate checks the actual projected field before commit.
      let residualTarget=0.25*MAX_DTDIV/(dt*dt);
      needsSolve=r2>residualTarget*residualTarget;
    }
    solveActive=select(0u,1u,needsSolve);
  }
  workgroupBarrier();
  for (var iteration=0u;iteration<512u;iteration=iteration+1u) {
    if (workgroupUniformLoad(&solveActive)==0u) { break; }
    var localDAp=0.0;
    if (solveActive!=0u) {
      for (var i=t;i<N;i=i+${pressureLanes}u) {
        let ap=matrixD(i,i%W,i/W);
        slab[AP+i]=ap;
        localDAp=localDAp+slab[D+i]*ap;
      }
    }
    storageBarrier();
    reductionA[t]=localDAp; reductionB[t]=0.0;
    reducePair(t);
    if (t==0u) {
      scalarA=0.0;
      if (solveActive!=0u) {
        let dAp=reductionA[0];
        if (!valid(dAp) || dAp<=0.0 || !valid(mf(M_rz))) {
          solveActive=0u; atomicStore(&stateMeta[M_pressureFailure],1u);
        } else { scalarA=mf(M_rz)/dAp; }
      }
    }
    workgroupBarrier();
    var newR2=0.0; var newRz=0.0;
    if (solveActive!=0u) {
      for (var i=t;i<N;i=i+${pressureLanes}u) {
        let p=slab[P+i]+scalarA*slab[D+i];
        let r=slab[R+i]-scalarA*slab[AP+i];
        let z=r/slab[DIAG+i];
        slab[P+i]=p; slab[R+i]=r; slab[Z+i]=z;
        newR2=newR2+r*r; newRz=newRz+r*z;
      }
    }
    storageBarrier();
    reductionA[t]=newR2; reductionB[t]=newRz;
    reducePair(t);
    if (t==0u && solveActive!=0u) {
      let r2=reductionA[0]; let rzNew=reductionB[0]; let rzOld=mf(M_rz);
      ms(M_pressureResidual2,r2);
      atomicStore(&stateMeta[M_iterations],iteration+1u);
      if (!valid(r2) || !valid(rzNew) || rzOld<=0.0) {
        atomicStore(&stateMeta[M_pressureFailure],1u); solveActive=0u; scalarB=0.0;
      } else {
        scalarB=rzNew/rzOld;
        ms(M_rz,rzNew);
        let residualTarget=0.25*MAX_DTDIV/(dt*dt);
        if (r2<=residualTarget*residualTarget) { solveActive=0u; }
      }
    }
    workgroupBarrier();
    if (solveActive!=0u) {
      for (var i=t;i<N;i=i+${pressureLanes}u) { slab[D+i]=slab[Z+i]+scalarB*slab[D+i]; }
    }
    storageBarrier();
    workgroupBarrier();
  }
  if (t==0u && solveActive!=0u) { atomicStore(&stateMeta[M_pressureFailure],2u); }
}

@compute @workgroup_size(8,8)
fn projectU(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  if (blockedU(x,y)) { slab[U1+i]=0.0; return; }
  let a=ci(x-1u,y); let b=ci(x,y);
  let beta=2.0/(rho(a)+rho(b));
  slab[U1+i]=slab[U1+i]-mf(M_dt)*beta*(slab[P+b]-slab[P+a])/DX;
}
@compute @workgroup_size(8,8)
fn projectV(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  if (blockedV(x,y)) { slab[V1+i]=0.0; return; }
  let a=ci(x,y-1u); let pa=slab[P+a];
  if (y==H) {
    slab[V1+i]=slab[V1+i]+mf(M_dt)*2.0*pa/(rho(a)*DY);
  } else {
    let b=ci(x,y); let beta=2.0/(rho(a)+rho(b));
    slab[V1+i]=slab[V1+i]-mf(M_dt)*beta*(slab[P+b]-pa)/DY;
  }
}

// Exact area of a half-plane in a unit square for non-negative coefficients.
fn areaPositive(c:f32,aInput:f32,bInput:f32)->f32 {
  let a=max(aInput,bInput); let b=min(aInput,bInput);
  if (a<1e-12) { return select(0.0,1.0,c>=0.0); }
  if (c<=0.0) { return 0.0; }
  if (c>=a+b) { return 1.0; }
  // The nearly axial limit avoids subtracting two almost identical squares.
  if (b<=max(a*1e-6,1e-12)) { return clamp((c-0.5*b)/a,0.0,1.0); }
  if (c<b) { return clamp(c*c/(2.0*a*b),0.0,1.0); }
  if (c<=a) { return clamp((c-0.5*b)/a,0.0,1.0); }
  let tail=a+b-c;
  return clamp(1.0-tail*tail/(2.0*a*b),0.0,1.0);
}
fn areaRectangle(n:vec2f,plane:f32,lo:vec2f,size:vec2f)->f32 {
  let a=abs(n.x)*size.x; let b=abs(n.y)*size.y;
  let shifted=plane-dot(n,lo)-min(n.x,0.0)*size.x-min(n.y,0.0)*size.y;
  return areaPositive(shifted,a,b)*size.x*size.y;
}
@compute @workgroup_size(8,8)
fn reconstruct(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=N) { return; }
  let x=i%W; let y=i/W; let fraction=total(i);
  let n=vec2f(totalNeighbor(i32(x)-1,i32(y),i)-totalNeighbor(i32(x)+1,i32(y),i),
    totalNeighbor(i32(x),i32(y)-1,i)-totalNeighbor(i32(x),i32(y)+1,i));
  slab[NX+i]=n.x; slab[NY+i]=n.y;
  if (solid(i) || fraction<=0.0 || fraction>=1.0 || dot(n,n)<1e-20) {
    slab[PLANE+i]=0.0; return;
  }
  var lo=min(n.x,0.0)+min(n.y,0.0);
  var hi=max(n.x,0.0)+max(n.y,0.0);
  for (var k=0u;k<24u;k=k+1u) {
    let mid=0.5*(lo+hi);
    if (areaRectangle(n,mid,vec2f(0.0),vec2f(1.0))<fraction) { lo=mid; }
    else { hi=mid; }
  }
  slab[PLANE+i]=0.5*(lo+hi);
}
fn plicFlux(i:u32,c:f32,axis:u32)->f32 {
  let a=total(i);
  if (a<=0.0 || a>=1.0 || slab[NX+i]*slab[NX+i]+slab[NY+i]*slab[NY+i]<1e-20) { return c*a; }
  let width=abs(c);
  var lo=vec2f(0.0); var size=vec2f(1.0);
  if (axis==0u) { size.x=width; if (c>0.0) { lo.x=1.0-width; } }
  else { size.y=width; if (c>0.0) { lo.y=1.0-width; } }
  let area=areaRectangle(vec2f(slab[NX+i],slab[NY+i]),slab[PLANE+i],lo,size);
  return select(-area,area,c>=0.0);
}
@compute @workgroup_size(8,8)
fn fluxX(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  var lowW=0.0; var lowF=0.0; var dw=0.0; var df=0.0;
  if (!blockedU(x,y)) {
    let c=slab[U1+i]*mf(M_dt)/DX;
    let donor=select(ci(x,y),ci(x-1u,y),c>=0.0);
    let a=total(donor);
    lowW=c*slab[W1+donor]; lowF=c*slab[F1+donor];
    let high=plicFlux(donor,c,0u);
    if (a>0.0) { dw=high*slab[W1+donor]/a-lowW; df=high*slab[F1+donor]/a-lowF; }
  }
  slab[FXLW+i]=lowW; slab[FXLF+i]=lowF;
  slab[FXDW+i]=dw; slab[FXDF+i]=df;
}
@compute @workgroup_size(8,8)
fn fluxY(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  var lowW=0.0; var lowF=0.0; var dw=0.0; var df=0.0;
  if (!blockedV(x,y)) {
    let c=slab[V1+i]*mf(M_dt)/DY;
    if (y<H || c>0.0) {
      let donor=select(ci(x,y),ci(x,y-1u),c>=0.0);
      lowW=c*slab[W1+donor]; lowF=c*slab[F1+donor];
      if (y<H) {
        let a=total(donor); let high=plicFlux(donor,c,1u);
        if (a>0.0) { dw=high*slab[W1+donor]/a-lowW; df=high*slab[F1+donor]/a-lowF; }
      }
    }
  }
  slab[FYLW+i]=lowW; slab[FYLF+i]=lowF;
  slab[FYDW+i]=dw; slab[FYDF+i]=df;
}
fn limits(value:f32,plus:f32,minus:f32)->vec2f {
  let rp=select(1.0,min(1.0,max(0.0,1.0-value)/plus),plus>0.0);
  let rm=select(1.0,min(1.0,max(0.0,value)/minus),minus>0.0);
  return vec2f(rp,rm);
}
fn addBudgets(d:vec3f,plus:ptr<function,vec3f>,minus:ptr<function,vec3f>) {
  *plus=*plus+max(d,vec3f(0.0));
  *minus=*minus+max(-d,vec3f(0.0));
}
@compute @workgroup_size(8,8)
fn lowAndBudgets(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=N) { return; }
  let x=i%W; let y=i/W;
  let l=ui(x,y); let r=ui(x+1u,y); let b=vi(x,y); let t=vi(x,y+1u);
  let w=slab[W1+i]+((slab[FXLW+l]+slab[FYLW+b])-(slab[FXLW+r]+slab[FYLW+t]));
  let f=slab[F1+i]+((slab[FXLF+l]+slab[FYLF+b])-(slab[FXLF+r]+slab[FYLF+t]));
  slab[LOWW+i]=w; slab[LOWF+i]=f;
  var plus=vec3f(0.0); var minus=vec3f(0.0);
  let dl=vec3f(slab[FXDW+l],slab[FXDF+l],-slab[FXDW+l]-slab[FXDF+l]);
  let dr=vec3f(-slab[FXDW+r],-slab[FXDF+r],slab[FXDW+r]+slab[FXDF+r]);
  let db=vec3f(slab[FYDW+b],slab[FYDF+b],-slab[FYDW+b]-slab[FYDF+b]);
  let dt=vec3f(-slab[FYDW+t],-slab[FYDF+t],slab[FYDW+t]+slab[FYDF+t]);
  addBudgets(dl,&plus,&minus); addBudgets(dr,&plus,&minus);
  addBudgets(db,&plus,&minus); addBudgets(dt,&plus,&minus);
  let rw=limits(w,plus.x,minus.x); let rf=limits(f,plus.y,minus.y);
  let rg=limits(1.0-w-f,plus.z,minus.z);
  slab[RPW+i]=rw.x; slab[RMW+i]=rw.y;
  slab[RPF+i]=rf.x; slab[RMF+i]=rf.y;
  slab[RPG+i]=rg.x; slab[RMG+i]=rg.y;
}
fn faceScale(a:u32,b:u32,dw:f32,df:f32)->f32 {
  let dg=-dw-df;
  var scale=1.0;
  if (dw>0.0) { scale=min(scale,slab[RMW+a]); scale=min(scale,slab[RPW+b]); }
  else if (dw<0.0) { scale=min(scale,slab[RPW+a]); scale=min(scale,slab[RMW+b]); }
  if (df>0.0) { scale=min(scale,slab[RMF+a]); scale=min(scale,slab[RPF+b]); }
  else if (df<0.0) { scale=min(scale,slab[RPF+a]); scale=min(scale,slab[RMF+b]); }
  if (dg>0.0) { scale=min(scale,slab[RMG+a]); scale=min(scale,slab[RPG+b]); }
  else if (dg<0.0) { scale=min(scale,slab[RPG+a]); scale=min(scale,slab[RMG+b]); }
  return scale;
}
@compute @workgroup_size(8,8)
fn limitX(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  let dw=slab[FXDW+i]; let df=slab[FXDF+i];
  var scale=0.0;
  if (x>0u && x<W && !blockedU(x,y)) {
    scale=faceScale(ci(x-1u,y),ci(x,y),dw,df);
    if (dw!=0.0 || df!=0.0) {
      atomicAdd(&stateMeta[M_correctedFaces],1u);
      if (scale<1.0) { atomicAdd(&stateMeta[M_limitedFaces],1u); }
    }
  }
  // f32 correction headroom is applied only to face anti-diffusion.
  scale=scale*(1.0-7.6293945e-6);
  slab[FXFW+i]=slab[FXLW+i]+scale*dw;
  slab[FXFF+i]=slab[FXLF+i]+scale*df;
}
@compute @workgroup_size(8,8)
fn limitY(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  let dw=slab[FYDW+i]; let df=slab[FYDF+i];
  var scale=0.0;
  if (y>0u && y<H && !blockedV(x,y)) {
    scale=faceScale(ci(x,y-1u),ci(x,y),dw,df);
    if (dw!=0.0 || df!=0.0) {
      atomicAdd(&stateMeta[M_correctedFaces],1u);
      if (scale<1.0) { atomicAdd(&stateMeta[M_limitedFaces],1u); }
    }
  }
  scale=scale*(1.0-7.6293945e-6);
  slab[FYFW+i]=slab[FYLW+i]+scale*dw;
  slab[FYFF+i]=slab[FYLF+i]+scale*df;
}
@compute @workgroup_size(8,8)
fn gatherValidate(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y); if (i>=N) { return; }
  let x=i%W; let y=i/W;
  let l=ui(x,y); let r=ui(x+1u,y); let b=vi(x,y); let t=vi(x,y+1u);
  let w=slab[W1+i]+((slab[FXFW+l]+slab[FYFW+b])-(slab[FXFW+r]+slab[FYFW+t]));
  let f=slab[F1+i]+((slab[FXFF+l]+slab[FYFF+b])-(slab[FXFF+r]+slab[FYFF+t]));
  slab[W2+i]=w; slab[F2+i]=f;
  let div=abs((slab[U1+r]-slab[U1+l])*mf(M_dt)/DX
    +(slab[V1+t]-slab[V1+b])*mf(M_dt)/DY);
  let cfl=max(0.0,-slab[U1+l]*mf(M_dt)/DX)+max(0.0,slab[U1+r]*mf(M_dt)/DX)
    +max(0.0,-slab[V1+b]*mf(M_dt)/DY)+max(0.0,slab[V1+t]*mf(M_dt)/DY);
  if (!solid(i)) {
    if (valid(div)) { atomicMax(&stateMeta[M_maxDivergenceDt],bitcast<u32>(div)); }
    if (valid(cfl)) { atomicMax(&stateMeta[M_maxCfl],bitcast<u32>(cfl)); }
  }
  let violation=max(max(-w,-f),w+f-1.0);
  if (valid(violation)) { atomicMax(&stateMeta[M_fractionViolation],bitcast<u32>(max(0.0,violation))); }
  var reasons=0u;
  if (!valid(w) || !valid(f)) { reasons=reasons|4u; }
  if (!valid(div)) { reasons=reasons|8u; }
  if (!valid(cfl)) { reasons=reasons|16u; }
  if (violation>1e-6) { reasons=reasons|32u; }
  if (!solid(i) && div>MAX_DTDIV) { reasons=reasons|64u; }
  if (!solid(i) && cfl>CFL_ACCEPT*(1.0+1e-5)) { reasons=reasons|128u; }
  if (solid(i) && (abs(w)+abs(f)>1e-6)) { reasons=reasons|256u; }
  if (reasons!=0u) { atomicOr(&stateMeta[M_flag],reasons|1u); }
}

// The low-order donor flux is not automatically admissible when a projected
// velocity retains f32 divergence. Repair the SAME face fluxes, never cell
// stocks. A receiver may spend its void PLUS actual outgoing liquid flux.
// Cold donors may spend stock plus incoming material. Reactive donors spend
// only their OLD stock, retaining 0.1% to make specific-energy advection
// convex even when incoming liquid finances simultaneous outgoing liquid.
// Shared face reductions preserve each phase and the gas-flux complement.
// Repeating monotone reductions propagates capacity through full-cell chains.
@compute @workgroup_size(8,8)
fn beginFluxRepair(@builtin(global_invocation_id) gid:vec3u) {
  if (gid.x*8u+gid.y!=0u) { return; }
  let flag=atomicLoad(&stateMeta[M_flag]);
  let violation=mf(M_fractionViolation);
  if (atomicLoad(&stateMeta[M_halt])==0u && atomicLoad(&stateMeta[M_pressureFailure])==0u
    && (flag==0u || flag==33u) && ${thermalForce ? 'true' : 'violation>0.0'}) {
    atomicStore(&stateMeta[M_fluxRepairActive],1u);
    atomicAdd(&stateMeta[M_fluxRepairAttempts],1u);
    atomicStore(&stateMeta[M_flag],0u);
    atomicStore(&stateMeta[M_fractionViolation],0u);
  }
}
fn repairBudget(i:u32) {
  let x=i%W; let y=i/W;
  let l=ui(x,y); let r=ui(x+1u,y); let b=vi(x,y); let top=vi(x,y+1u);
  let fw=vec4f(slab[FXFW+l],-slab[FXFW+r],slab[FYFW+b],-slab[FYFW+top]);
  let ff=vec4f(slab[FXFF+l],-slab[FXFF+r],slab[FYFF+b],-slab[FYFF+top]);
  let totalFlux=fw+ff;
  let one=vec4f(1.0);
  let inW=dot(max(fw,vec4f(0.0)),one); let outW=dot(max(-fw,vec4f(0.0)),one);
  let inF=dot(max(ff,vec4f(0.0)),one); let outF=dot(max(-ff,vec4f(0.0)),one);
  let inTotal=dot(max(totalFlux,vec4f(0.0)),one);
  let outTotal=dot(max(-totalFlux,vec4f(0.0)),one);
  var rw=1.0; var rf=1.0; var rg=1.0;
  if (outW>0.0) { rw=min(1.0,${thermalForce ? 'max(0.0,slab[W1+i])* (1.0-THERMAL_DONOR_RETENTION)' : 'max(0.0,slab[W1+i]+inW)'}/outW); }
  if (outF>0.0) { rf=min(1.0,${thermalForce ? 'max(0.0,slab[F1+i])* (1.0-THERMAL_DONOR_RETENTION)' : 'max(0.0,slab[F1+i]+inF)'}/outF); }
  if (inTotal>0.0) { rg=min(1.0,max(0.0,1.0-slab[W1+i]-slab[F1+i]+outTotal)/inTotal); }
  // Headroom applies only where a face actually needs reduction.
  slab[RPW+i]=select(rw,rw*(1.0-2e-6),rw<1.0);
  slab[RPF+i]=select(rf,rf*(1.0-2e-6),rf<1.0);
  slab[RPG+i]=select(rg,rg*(1.0-2e-6),rg<1.0);
}
fn repairFaceScale(a:i32,b:i32,fw:f32,ff:f32)->f32 {
  var scale=1.0;
  if (fw>0.0 && a>=0) { scale=min(scale,slab[RPW+u32(a)]); }
  if (fw<0.0 && b>=0) { scale=min(scale,slab[RPW+u32(b)]); }
  if (ff>0.0 && a>=0) { scale=min(scale,slab[RPF+u32(a)]); }
  if (ff<0.0 && b>=0) { scale=min(scale,slab[RPF+u32(b)]); }
  let totalFlux=fw+ff;
  if (totalFlux>0.0 && b>=0) { scale=min(scale,slab[RPG+u32(b)]); }
  if (totalFlux<0.0 && a>=0) { scale=min(scale,slab[RPG+u32(a)]); }
  return scale;
}
var<workgroup> repairRunning:u32;
@compute @workgroup_size(${pressureSide},${pressureSide})
fn repairFlux(@builtin(local_invocation_index) t:u32) {
  if (t==0u) { repairRunning=atomicLoad(&stateMeta[M_fluxRepairActive]); }
  workgroupBarrier();
  if (workgroupUniformLoad(&repairRunning)==0u) { return; }
  for (var sweep=0u;sweep<${nx + ny + 2}u;sweep++) {
    for (var i=t;i<N;i+=${pressureLanes}u) { repairBudget(i); }
    storageBarrier();
    for (var i=t;i<UN;i+=${pressureLanes}u) {
      let x=i%UX; let y=i/UX;
      if (x>0u && x<W && !blockedU(x,y)) {
        let fw=slab[FXFW+i]; let ff=slab[FXFF+i];
        let scale=repairFaceScale(i32(ci(x-1u,y)),i32(ci(x,y)),fw,ff);
        if (scale<1.0) { atomicAdd(&stateMeta[M_fluxRepairLimitedFaces],1u); }
        slab[FXFW+i]=fw*scale; slab[FXFF+i]=ff*scale;
      }
    }
    for (var i=t;i<VN;i+=${pressureLanes}u) {
      let x=i%W; let y=i/W;
      if (y>0u && !blockedV(x,y)) {
        let fw=slab[FYFW+i]; let ff=slab[FYFF+i];
        let receiver=select(-1,i32(ci(x,y)),y<H);
        let scale=repairFaceScale(i32(ci(x,y-1u)),receiver,fw,ff);
        if (scale<1.0) { atomicAdd(&stateMeta[M_fluxRepairLimitedFaces],1u); }
        slab[FYFW+i]=fw*scale; slab[FYFF+i]=ff*scale;
      }
    }
    storageBarrier();
    var localMaximum=0.0;
    for (var i=t;i<N;i+=${pressureLanes}u) {
      let x=i%W; let y=i/W;
      let l=ui(x,y); let r=ui(x+1u,y); let b=vi(x,y); let top=vi(x,y+1u);
      let w=slab[W1+i]+((slab[FXFW+l]+slab[FYFW+b])-(slab[FXFW+r]+slab[FYFW+top]));
      let f=slab[F1+i]+((slab[FXFF+l]+slab[FYFF+b])-(slab[FXFF+r]+slab[FYFF+top]));
      localMaximum=max(localMaximum,max(max(-w,-f),w+f-1.0));
${thermalForce ? `      // Ratio check scales with a tiny donor stock; an absolute 1-ulp
      // fraction check would miss catastrophic specific-energy amplification.
      let outgoingW=max(0.0,-slab[FXFW+l])+max(0.0,slab[FXFW+r])+max(0.0,-slab[FYFW+b])+max(0.0,slab[FYFW+top]);
      let outgoingF=max(0.0,-slab[FXFF+l])+max(0.0,slab[FXFF+r])+max(0.0,-slab[FYFF+b])+max(0.0,slab[FYFF+top]);
      var donorExcess=0.0;
      if (outgoingW>0.0) {
        if (slab[W1+i]>0.0) { donorExcess=max(0.0,outgoingW/slab[W1+i]-(1.0-0.5*THERMAL_DONOR_RETENTION)); }
        else { donorExcess=1.0; }
      }
      if (outgoingF>0.0) {
        if (slab[F1+i]>0.0) { donorExcess=max(donorExcess,max(0.0,outgoingF/slab[F1+i]-(1.0-0.5*THERMAL_DONOR_RETENTION))); }
        else { donorExcess=1.0; }
      }
      localMaximum=max(localMaximum,donorExcess);` : ''}
    }
    reductionA[t]=localMaximum;
    workgroupBarrier();
    var span=${pressureLanes / 2}u;
    loop {
      if (span==0u) { break; }
      if (t<span) { reductionA[t]=max(reductionA[t],reductionA[t+span]); }
      workgroupBarrier(); span/=2u;
    }
    if (t==0u) {
      atomicStore(&stateMeta[M_fluxRepairIterations],sweep+1u);
      if (reductionA[0]<=1.1920929e-7) { repairRunning=0u; }
      else if (sweep+1u==${nx + ny + 2}u) {
        atomicStore(&stateMeta[M_fluxRepairFailure],1u);
        atomicOr(&stateMeta[M_flag],513u);
        repairRunning=0u;
      }
    }
    workgroupBarrier();
    if (workgroupUniformLoad(&repairRunning)==0u) { break; }
  }
}
@compute @workgroup_size(8,8)
fn commit(@builtin(global_invocation_id) gid:vec3u) {
  let i=(gid.x*8u+gid.y);
  if (atomicLoad(&stateMeta[M_flag])!=0u || atomicLoad(&stateMeta[M_pressureFailure])!=0u) {
    if (i==0u) { atomicStore(&stateMeta[M_flag],atomicLoad(&stateMeta[M_flag])|2u); atomicStore(&stateMeta[M_halt],1u); }
    return;
  }
  if (i<N) {
    slab[W0+i]=slab[W2+i]; slab[F0+i]=slab[F2+i];
    slab[P0+i]=slab[P+i];
  }
  if (i<UN) { slab[U0+i]=slab[U1+i]; }
  if (i<VN) { slab[V0+i]=slab[V1+i]; }
}
var<workgroup> ledgerW:array<f32,64>;
var<workgroup> ledgerF:array<f32,64>;
var<workgroup> outW:array<f32,64>;
var<workgroup> outF:array<f32,64>;
@compute @workgroup_size(8,8)
fn ledger(@builtin(local_invocation_index) t:u32) {
  let ledgerActive=atomicLoad(&stateMeta[M_halt])==0u && mf(M_dt)>0.0;
  var aw=0.0; var af=0.0; var ow=0.0; var localOutFuel=0.0;
  if (ledgerActive) {
    for (var i=t;i<N;i=i+64u) {
      aw=aw+slab[ACCW+i]; af=af+slab[ACCF+i];
    }
    for (var x=t;x<W;x=x+64u) {
      let face=vi(x,H);
      ow=ow+slab[FYFW+face]*CELL;
      localOutFuel=localOutFuel+slab[FYFF+face]*CELL;
    }
  }
  ledgerW[t]=aw; ledgerF[t]=af; outW[t]=ow; outF[t]=localOutFuel;
  workgroupBarrier();
  var stride=32u;
  loop {
    if (stride==0u) { break; }
    if (t<stride) {
      ledgerW[t]=ledgerW[t]+ledgerW[t+stride];
      ledgerF[t]=ledgerF[t]+ledgerF[t+stride];
      outW[t]=outW[t]+outW[t+stride];
      outF[t]=outF[t]+outF[t+stride];
    }
    workgroupBarrier(); stride=stride/2u;
  }
  if (t==0u && ledgerActive) {
    let dt=mf(M_dt);
    var requestW=0.0; var requestF=0.0;
    let count=atomicLoad(&stateMeta[M_commandCount]);
    for (var k=0u;k<count;k=k+1u) {
      let c=commands[2u*k]; let q=commands[2u*k+1u];
      if (c.x<0.5) { requestW=requestW+q.x*0.001*dt; }
      else if (c.x<1.5) { requestF=requestF+q.x*0.001*dt; }
    }
    ms(M_requestedWater,mf(M_requestedWater)+requestW);
    ms(M_requestedFuel,mf(M_requestedFuel)+requestF);
    ms(M_acceptedWater,mf(M_acceptedWater)+ledgerW[0]);
    ms(M_acceptedFuel,mf(M_acceptedFuel)+ledgerF[0]);
    ms(M_rejectedWater,mf(M_rejectedWater)+requestW-ledgerW[0]);
    ms(M_rejectedFuel,mf(M_rejectedFuel)+requestF-ledgerF[0]);
    ms(M_outWater,mf(M_outWater)+outW[0]);
    ms(M_outFuel,mf(M_outFuel)+outF[0]);
    let increment=dt-mf(M_timeCompensation);
    let next=mf(M_time)+increment;
    ms(M_timeCompensation,(next-mf(M_time))-increment);
    ms(M_time,next);
    atomicAdd(&stateMeta[M_steps],1u);
  }
}
`;
}

/** The force samples the gas inventory prepared for the same frozen substep.
 * Its two face weights use the mixture densities already used by projection.
 */
export function liquidThermalForceSamplingWgsl(): string {
  return /* wgsl */ `
fn thf_cellForce(thf_i:u32)->ThfValue {
  let thf_w=slab[W1+thf_i]; let thf_f=slab[F1+thf_i];
  let thf_sum=thf_w+thf_f;
  if (!thf_finite(thf_w) || !thf_finite(thf_f) || !thf_finite(thf_sum)
    || thf_w< -1e-6 || thf_f< -1e-6 || thf_w>1.0+1e-6 || thf_f>1.0+1e-6
    || thf_sum< -1e-6 || thf_sum>1.0+1e-6) { return ThfValue(0.0,0u); }
  // Only the force sample tolerates the cold solver's f32 fraction roundoff.
  // No phase fraction or inventory is modified by this local interpretation.
  let thf_alpha=clamp(1.0-thf_sum,0.0,1.0);
  let thf_capacity=slab[TH_GF1+thf_i]*2000.0+slab[TH_GO1+thf_i]*918.0
    +slab[TH_GP1+thf_i]*1500.0+slab[TH_GS1+thf_i]*1860.0+slab[TH_GN1+thf_i]*1040.0;
  return thf_volumeForce(thf_alpha,slab[TH_EG1+thf_i],thf_capacity);
}
`;
}

export function liquidRenderWgsl(nx: number, ny: number, stride: number,
  reactive?: { cellVolume: number; thermalFieldIndices: readonly number[] }): string {
  const w = nx, h = ny;
  if (reactive && reactive.thermalFieldIndices.length !== 8) throw new RangeError('thermal render field offsets');
  const thermalConstants = reactive ? [
    'EW0', 'EF0', 'GF0', 'GO0', 'GP0', 'GS0', 'GN0', 'EG0',
  ].map((field, index) => `const TH_${field}:u32=${reactive.thermalFieldIndices[index] * stride}u;`).join('\n') : '';
  const thermalColor = reactive ? `
  // Diagnostic color from committed sensible energies and gas species only.
  let waterCapacity=w*CELL*1000.0*4180.0;
  let fuelCapacity=f*CELL*750.0*2200.0;
  let waterTemperature=293.15+slab[TH_EW0+i]/max(waterCapacity,1e-12);
  let fuelTemperature=293.15+slab[TH_EF0+i]/max(fuelCapacity,1e-12);
  let vapour=slab[TH_GF0+i]; let oxygen=slab[TH_GO0+i];
  let products=slab[TH_GP0+i]; let steam=slab[TH_GS0+i]; let inert=slab[TH_GN0+i];
  let gasMass=vapour+oxygen+products+steam+inert;
  let gasCapacity=vapour*2000.0+oxygen*918.0+products*1500.0+steam*1860.0+inert*1040.0;
  let gasTemperature=293.15+slab[TH_EG0+i]/max(gasCapacity,1e-12);
  let steamTint=gas*smoothstep(0.005,0.16,steam/max(gasMass,1e-12));
  let hotProducts=gas*smoothstep(520.0,820.0,gasTemperature)
    *smoothstep(0.0003,0.03,products/max(gasMass,1e-12));
  color+=w*smoothstep(330.0,373.15,waterTemperature)*vec3f(0.12,0.16,0.13);
  color+=f*smoothstep(330.0,620.0,fuelTemperature)*vec3f(0.20,0.11,0.025);
  color+=steamTint*vec3f(0.16,0.17,0.19);
  color+=hotProducts*vec3f(1.25,0.48,0.07);
  color+=hotProducts*hotProducts*vec3f(0.25,0.35,0.25);` : '';
  return /* wgsl */ `
const W:u32=${w}u; const H:u32=${h}u;
const W0:u32=0u; const F0:u32=${stride}u;
const SOLID:u32=${LIQUID_FIELDS.indexOf('SOLID') * stride}u;
const FLAG:u32=${LIQUID_META.flag}u;
${reactive ? `const CELL:f32=${reactive.cellVolume};` : ''}
${thermalConstants}
@group(0) @binding(0) var<storage,read> slab:array<f32>;
@group(0) @binding(1) var<storage,read> stateMeta:array<u32>;
struct Varying { @builtin(position) position:vec4f, @location(0) uv:vec2f }
@vertex fn vs(@builtin(vertex_index) index:u32)->Varying {
  var vertices=array<vec2f,3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));
  var out:Varying;
  out.position=vec4f(vertices[index],0.0,1.0);
  out.uv=0.5*(vertices[index]+vec2f(1.0));
  return out;
}
@fragment fn fs(in:Varying)->@location(0) vec4f {
  let x=min(u32(clamp(in.uv.x,0.0,0.999999)*f32(W)),W-1u);
  let y=min(u32(clamp(in.uv.y,0.0,0.999999)*f32(H)),H-1u);
  let i=y*W+x;
  let w=clamp(slab[W0+i],0.0,1.0);
  let f=clamp(slab[F0+i],0.0,1.0);
  let gas=clamp(1.0-w-f,0.0,1.0);
  var color=vec3f(0.045,0.065,0.085)*gas
    +vec3f(0.13,0.42,0.78)*w+vec3f(0.9,0.48,0.13)*f;
${thermalColor}
  if (slab[SOLID+i]>0.5) { color=vec3f(0.26,0.29,0.32); }
  let gridX=fract(in.uv.x*f32(W)); let gridY=fract(in.uv.y*f32(H));
  if (min(gridX,gridY)<0.025) { color=color*0.88; }
  if (stateMeta[FLAG]!=0u && (in.uv.x<0.013 || in.uv.x>0.987 || in.uv.y<0.013 || in.uv.y>0.987)) {
    color=vec3f(0.95,0.08,0.08);
  }
  return vec4f(color,1.0);
}
`;
}
