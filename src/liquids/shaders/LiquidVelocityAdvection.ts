/** Optional MAC MacCormack transport. The existing semi-Lagrangian entries stay
 * intact, including their force order and all committed field offsets.
 * Scratch is two U/V pairs appended after the thermal slab fields.
 */
export const VELOCITY_ADVECTION_ENTRIES = [
  'macForwardU', 'macForwardV', 'macReverseU', 'macReverseV', 'macCorrectU', 'macCorrectV',
] as const;

export function liquidVelocityAdvectionWgsl(stride: number, scratchFieldOffset: number): string {
  const [forwardU, forwardV, reverseU, reverseV] = [0, 1, 2, 3]
    .map(index => (scratchFieldOffset + index) * stride);
  return /* wgsl */ `
const MAC_FU:u32=${forwardU}u; const MAC_FV:u32=${forwardV}u;
const MAC_RU:u32=${reverseU}u; const MAC_RV:u32=${reverseV}u;

struct MacBounds { lo:f32, hi:f32, trusted:u32 }
fn mac_fail() { atomicOr(&stateMeta[M_flag],2049u); }

// A trustworthy stencil lies inside the face grid, uses only finite open
// faces, and stays at least one donor row below the open top. The correction
// deliberately falls back at these interfaces; the forward estimate uses the
// original clamped sampler so it remains comparable with the default path.
fn mac_boundsU(px:f32,py:f32,base:u32)->MacBounds {
  if (!valid(px) || !valid(py) || px<0.0 || px>f32(W) || py<0.0 || py>f32(H-1u)) {
    return MacBounds(0.0,0.0,0u);
  }
  let x0=u32(floor(px)); let y0=u32(floor(py));
  let x1=min(x0+1u,W); let y1=min(y0+1u,H-1u);
  if (y1>=H-1u || blockedU(x0,y0) || blockedU(x1,y0)
    || blockedU(x0,y1) || blockedU(x1,y1)) { return MacBounds(0.0,0.0,0u); }
  let a=slab[base+ui(x0,y0)]; let b=slab[base+ui(x1,y0)];
  let c=slab[base+ui(x0,y1)]; let d=slab[base+ui(x1,y1)];
  if (!valid(a) || !valid(b) || !valid(c) || !valid(d)) {
    return MacBounds(0.0,0.0,0u);
  }
  return MacBounds(min(min(a,b),min(c,d)),max(max(a,b),max(c,d)),1u);
}
fn mac_boundsV(px:f32,py:f32,base:u32)->MacBounds {
  if (!valid(px) || !valid(py) || px<0.0 || px>f32(W-1u) || py<0.0 || py>f32(H)) {
    return MacBounds(0.0,0.0,0u);
  }
  let x0=u32(floor(px)); let y0=u32(floor(py));
  let x1=min(x0+1u,W-1u); let y1=min(y0+1u,H);
  if (y1>=H-1u || blockedV(x0,y0) || blockedV(x1,y0)
    || blockedV(x0,y1) || blockedV(x1,y1)) { return MacBounds(0.0,0.0,0u); }
  let a=slab[base+vi(x0,y0)]; let b=slab[base+vi(x1,y0)];
  let c=slab[base+vi(x0,y1)]; let d=slab[base+vi(x1,y1)];
  if (!valid(a) || !valid(b) || !valid(c) || !valid(d)) {
    return MacBounds(0.0,0.0,0u);
  }
  return MacBounds(min(min(a,b),min(c,d)),max(max(a,b),max(c,d)),1u);
}
fn mac_sampleU(base:u32,px:f32,py:f32)->f32 {
  let xx=clamp(px,0.0,f32(W)); let yy=clamp(py,0.0,f32(H-1u));
  let x0=u32(floor(xx)); let y0=u32(floor(yy));
  let x1=min(x0+1u,W); let y1=min(y0+1u,H-1u);
  let tx=xx-f32(x0); let ty=yy-f32(y0);
  return mix(mix(slab[base+ui(x0,y0)],slab[base+ui(x1,y0)],tx),
    mix(slab[base+ui(x0,y1)],slab[base+ui(x1,y1)],tx),ty);
}
fn mac_sampleV(base:u32,px:f32,py:f32)->f32 {
  let xx=clamp(px,0.0,f32(W-1u)); let yy=clamp(py,0.0,f32(H));
  let x0=u32(floor(xx)); let y0=u32(floor(yy));
  let x1=min(x0+1u,W-1u); let y1=min(y0+1u,H);
  let tx=xx-f32(x0); let ty=yy-f32(y0);
  return mix(mix(slab[base+vi(x0,y0)],slab[base+vi(x1,y0)],tx),
    mix(slab[base+vi(x0,y1)],slab[base+vi(x1,y1)],tx),ty);
}
// dtSigned is positive on the forward pass and negative on the return pass.
// Both traces always sample the frozen committed U0/V0 advector.
fn mac_traceU(x:u32,y:u32,dtSigned:f32)->vec2f {
  let ux=slab[U0+ui(x,y)]; let vy=sampleV(f32(x)-0.5,f32(y)+0.5);
  return vec2f(f32(x)-ux*dtSigned/DX,f32(y)-vy*dtSigned/DY);
}
fn mac_traceV(x:u32,y:u32,dtSigned:f32)->vec2f {
  let ux=sampleU(f32(x)+0.5,f32(y)-0.5); let vy=slab[V0+vi(x,y)];
  return vec2f(f32(x)-ux*dtSigned/DX,f32(y)-vy*dtSigned/DY);
}
fn mac_forwardTrustedU(x:u32,y:u32,dt:f32)->bool {
  if (blockedU(x,y) || mac_boundsV(f32(x)-0.5,f32(y)+0.5,V0).trusted==0u) { return false; }
  let p=mac_traceU(x,y,dt);
  return mac_boundsU(p.x,p.y,U0).trusted!=0u;
}
fn mac_forwardTrustedV(x:u32,y:u32,dt:f32)->bool {
  if (blockedV(x,y) || mac_boundsU(f32(x)+0.5,f32(y)-0.5,U0).trusted==0u) { return false; }
  let p=mac_traceV(x,y,dt);
  return mac_boundsV(p.x,p.y,V0).trusted!=0u;
}
fn mac_reverseTrustedU(p:vec2f,dt:f32)->bool {
  if (mac_boundsU(p.x,p.y,MAC_FU).trusted==0u) { return false; }
  let x0=u32(floor(p.x)); let y0=u32(floor(p.y));
  let x1=min(x0+1u,W); let y1=min(y0+1u,H-1u);
  return mac_forwardTrustedU(x0,y0,dt) && mac_forwardTrustedU(x1,y0,dt)
    && mac_forwardTrustedU(x0,y1,dt) && mac_forwardTrustedU(x1,y1,dt);
}
fn mac_reverseTrustedV(p:vec2f,dt:f32)->bool {
  if (mac_boundsV(p.x,p.y,MAC_FV).trusted==0u) { return false; }
  let x0=u32(floor(p.x)); let y0=u32(floor(p.y));
  let x1=min(x0+1u,W-1u); let y1=min(y0+1u,H);
  return mac_forwardTrustedV(x0,y0,dt) && mac_forwardTrustedV(x1,y0,dt)
    && mac_forwardTrustedV(x0,y1,dt) && mac_forwardTrustedV(x1,y1,dt);
}

@compute @workgroup_size(8,8)
fn macForwardU(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  if (blockedU(x,y)) { slab[MAC_FU+i]=0.0; return; }
  let p=mac_traceU(x,y,mf(M_dt));
  if (!valid(p.x) || !valid(p.y)) { mac_fail(); slab[MAC_FU+i]=0.0; return; }
  let value=sampleU(p.x,p.y);
  if (!valid(value)) { mac_fail(); slab[MAC_FU+i]=0.0; return; }
  slab[MAC_FU+i]=value;
}
@compute @workgroup_size(8,8)
fn macForwardV(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  if (blockedV(x,y)) { slab[MAC_FV+i]=0.0; return; }
  let p=mac_traceV(x,y,mf(M_dt));
  if (!valid(p.x) || !valid(p.y)) { mac_fail(); slab[MAC_FV+i]=0.0; return; }
  let value=sampleV(p.x,p.y);
  if (!valid(value)) { mac_fail(); slab[MAC_FV+i]=0.0; return; }
  slab[MAC_FV+i]=value;
}
@compute @workgroup_size(8,8)
fn macReverseU(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=UN) { return; }
  let x=i%UX; let y=i/UX; let original=slab[U0+i];
  if (blockedU(x,y)) { slab[MAC_RU+i]=original; return; }
  let p=mac_traceU(x,y,-mf(M_dt));
  if (!valid(p.x) || !valid(p.y)) { mac_fail(); slab[MAC_RU+i]=original; return; }
  if (!mac_reverseTrustedU(p,mf(M_dt))) { slab[MAC_RU+i]=original; return; }
  let value=mac_sampleU(MAC_FU,p.x,p.y);
  if (!valid(value)) { mac_fail(); slab[MAC_RU+i]=original; return; }
  slab[MAC_RU+i]=value;
}
@compute @workgroup_size(8,8)
fn macReverseV(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=VN) { return; }
  let x=i%W; let y=i/W; let original=slab[V0+i];
  if (blockedV(x,y)) { slab[MAC_RV+i]=original; return; }
  let p=mac_traceV(x,y,-mf(M_dt));
  if (!valid(p.x) || !valid(p.y)) { mac_fail(); slab[MAC_RV+i]=original; return; }
  if (!mac_reverseTrustedV(p,mf(M_dt))) { slab[MAC_RV+i]=original; return; }
  let value=mac_sampleV(MAC_FV,p.x,p.y);
  if (!valid(value)) { mac_fail(); slab[MAC_RV+i]=original; return; }
  slab[MAC_RV+i]=value;
}
@compute @workgroup_size(8,8)
fn macCorrectU(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=UN) { return; }
  let x=i%UX; let y=i/UX;
  if (blockedU(x,y)) { slab[U1+i]=0.0; return; }
  let original=slab[U0+i]; let forward=slab[MAC_FU+i]; let reverse=slab[MAC_RU+i];
  if (!valid(original) || !valid(forward) || !valid(reverse)) { mac_fail(); slab[U1+i]=0.0; return; }
  var value=forward;
  if (mac_forwardTrustedU(x,y,mf(M_dt))) {
    let p=mac_traceU(x,y,mf(M_dt));
    let bounds=mac_boundsU(p.x,p.y,U0);
    let candidate=forward+0.5*(original-reverse);
    if (!valid(candidate)) { mac_fail(); slab[U1+i]=0.0; return; }
    value=clamp(candidate,bounds.lo,bounds.hi);
  }
  slab[U1+i]=value;
}
@compute @workgroup_size(8,8)
fn macCorrectV(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x*8u+gid.y; if (i>=VN) { return; }
  let x=i%W; let y=i/W;
  if (blockedV(x,y)) { slab[V1+i]=0.0; return; }
  let original=slab[V0+i]; let forward=slab[MAC_FV+i]; let reverse=slab[MAC_RV+i];
  if (!valid(original) || !valid(forward) || !valid(reverse)) { mac_fail(); slab[V1+i]=0.0; return; }
  var value=forward;
  if (mac_forwardTrustedV(x,y,mf(M_dt))) {
    let p=mac_traceV(x,y,mf(M_dt));
    let bounds=mac_boundsV(p.x,p.y,V0);
    let candidate=forward+0.5*(original-reverse);
    if (!valid(candidate)) { mac_fail(); slab[V1+i]=0.0; return; }
    value=clamp(candidate,bounds.lo,bounds.hi);
  }
  // Exactly the current gravity, reactive buoyancy and accepted-pour impulse,
  // applied once after advection, before the existing pressure projection.
  let dt=mf(M_dt);
  let lower=rho(ci(x,y-1u));
  var gravityFactor=(lower-AIR)/lower;
  if (y<H) {
    let upper=rho(ci(x,y));
    gravityFactor=((lower-AIR)+(upper-AIR))/(lower+upper);
  }
  value=value-9.81*gravityFactor*dt;
  if (atomicLoad(&stateMeta[M_halt])!=0u || atomicLoad(&stateMeta[M_flag])!=0u) {
    slab[V1+i]=original; return;
  }
  let lowerForce=thf_cellForce(ci(x,y-1u));
  var thermalAcceleration=thf_topAcceleration(lowerForce,lower);
  if (y<H) { thermalAcceleration=thf_faceAcceleration(lowerForce,thf_cellForce(ci(x,y)),lower,rho(ci(x,y))); }
  if (thermalAcceleration.ok==0u) { th_fail(7u,800u,ci(x,y-1u),thermalAcceleration.value,THF_MAX_THERMAL_ACCELERATION); slab[V1+i]=0.0; return; }
  value+=dt*thermalAcceleration.value;
  let count=atomicLoad(&stateMeta[M_commandCount]);
  let px=(f32(x)+0.5)*DX; let py=f32(y)*DY;
  var locallyAccepted=0.0;
  if (y>0u) { locallyAccepted=locallyAccepted+slab[ACCW+ci(x,y-1u)]+slab[ACCF+ci(x,y-1u)]; }
  if (y<H) { locallyAccepted=locallyAccepted+slab[ACCW+ci(x,y)]+slab[ACCF+ci(x,y)]; }
  for (var k=0u;k<count;k=k+1u) {
    let c=commands[2u*k]; let q=commands[2u*k+1u];
    if (c.x<1.5 && q.x>0.0 && locallyAccepted>0.0 && sourceWeight(px,py,c)>0.6) { value=min(value,-0.5); }
  }
  if (!valid(value)) { mac_fail(); slab[V1+i]=0.0; return; }
  slab[V1+i]=value;
}
`;
}
