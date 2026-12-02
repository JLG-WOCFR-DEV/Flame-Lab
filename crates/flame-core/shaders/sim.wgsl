@group(0) @binding(1) var linear_s:sampler;
@group(0) @binding(2) var repeat_s:sampler;
@group(0) @binding(3) var a:texture_3d<f32>;
@group(0) @binding(4) var b:texture_3d<f32>;
@group(0) @binding(5) var c:texture_3d<f32>;
@group(0) @binding(6) var solid:texture_3d<f32>;
@group(0) @binding(7) var mask:texture_3d<f32>;
@group(0) @binding(8) var noise:texture_3d<f32>;
@group(0) @binding(9) var out_v:texture_storage_3d<rgba16float,write>;
@group(0) @binding(10) var out_s:texture_storage_3d<r32float,write>;

fn backtrace(v:vec3f)->vec3f {
 let v0=textureSampleLevel(a,linear_s,v,0).xyz;
 let mid=v-v0/SIZE*(u.clock.y*0.5);
 let v1=textureSampleLevel(a,linear_s,mid,0).xyz;
 let back=v-v1/SIZE*u.clock.y;
 return select(back,v,textureSampleLevel(mask,linear_s,back,0).r>0.5);
}
fn inside(back:vec3f)->f32 {
 let margin=0.5/f32(max(D.x,max(D.y,D.z)));
 let side=back.x < -margin || back.x > 1.0+margin || back.z < -margin || back.z > 1.0+margin;
 return 1.0-max(select(0.0,u.boundary.y,side),select(0.0,u.boundary.x,back.y>1.0+margin));
}
@compute @workgroup_size(64) fn clear_v(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;} textureStore(out_v,coord(invocation_index(id),D),vec4f(0));
}
@compute @workgroup_size(64) fn curl(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let ih=0.5/u.clock.z;
 let dx=(textureLoad(a,at(q+vec3i(1,0,0)),0)-textureLoad(a,at(q-vec3i(1,0,0)),0))*ih;
 let dy=(textureLoad(a,at(q+vec3i(0,1,0)),0)-textureLoad(a,at(q-vec3i(0,1,0)),0))*ih;
 let dz=(textureLoad(a,at(q+vec3i(0,0,1)),0)-textureLoad(a,at(q-vec3i(0,0,1)),0))*ih;
 let w=vec3f(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x);textureStore(out_v,q,vec4f(w,length(w)));
}
@compute @workgroup_size(64) fn advect(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let back=backtrace(uvw(q));
 textureStore(out_v,q,textureSampleLevel(b,linear_s,back,0)*inside(back));
}
// Native variants use existing scalar and velocity alpha channels.
@group(0) @binding(11) var transported:texture_3d<f32>;
struct NativeOptions { pressure:vec4f, profiles:array<vec4f,8> }
@group(0) @binding(12) var<uniform> native_options:NativeOptions;

fn transported_deficit(q:vec3i)->f32 {
 if textureLoad(solid,q,0).r>0.5 { return 1.0; }
 let vel=textureLoad(a,q,0);
 let dc=clamp(vel.w,0.0,1.0);
 let mix_share=min((1.0-exp(-u.s2.w*u.clock.y))/6.0,1.0/12.0);
 let cap=1.0/6.0-mix_share;
 let ratio=u.clock.y/u.clock.z;
 let curl_here=textureLoad(c,q,0).w;
 var delta=0.0;
 for(var axis=0u;axis<3u;axis++){
   for(var dir=-1;dir<=1;dir+=2){
     let nc=q+offset(axis,dir);
     if any(nc!=at(nc)) {
       if !(axis==1u && dir<0) && select(u.boundary.y,u.boundary.x,axis==1u)>0.5 {
         delta-=clamp(vel[axis]*f32(dir)*ratio,0.0,cap)*dc;
       }
     } else if textureLoad(solid,nc,0).r<=0.5 {
       let other=textureLoad(a,nc,0);
       let dn=clamp(other.w,0.0,1.0);
       let cfl=clamp(0.5*(vel[axis]+other[axis])*f32(dir)*ratio,-cap,cap);
       let flux=select(-min(-cfl*dn,cap*(1.0-dc)),min(cfl*dc,cap*(1.0-dn)),cfl>0.0);
       let curl_factor=clamp(min(curl_here,textureLoad(c,nc,0).w)/8.0,0.0,1.0);
       delta+=mix_share*curl_factor*(dn-dc)-flux;
     }
   }
 }
 return clamp(dc+delta,0.0,1.0);
}
@compute @workgroup_size(64) fn advect_native(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 let back=backtrace(uvw(q));
 var value=textureSampleLevel(b,linear_s,back,0)*inside(back);
 if u.s2.y>0.0 { value.w=transported_deficit(q); }
 textureStore(out_v,q,value);
}
@compute @workgroup_size(64) fn maccormack(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let v=uvw(q);
 let forward=textureLoad(c,q,0);let ahead=v+textureLoad(a,q,0).xyz/SIZE*u.clock.y;
 let corrected=forward+0.5*(textureLoad(b,q,0)-textureSampleLevel(c,linear_s,ahead,0));
 let back=backtrace(v);let base=vec3i(floor(back*vec3f(D)-0.5));
 var lo=vec4f(1e9);var hi=vec4f(-1e9);
 for(var o=0u;o<8u;o++){let tap=textureLoad(b,at(base+vec3i(i32(o&1u),i32((o>>1u)&1u),i32((o>>2u)&1u))),0);lo=min(lo,tap);hi=max(hi,tap);}
 var result=clamp(corrected,lo,hi)*inside(back);
 if u.s2.y>0.0 { result.w=forward.w; }
 textureStore(out_v,q,result);
}
// Preserve the rounded cell UV before the world-space multiply-add.
fn tool_cell_world(q:vec3i)->vec3f {
 let uv=(vec3f(q)+0.5)*(vec3f(1.0)/vec3f(D));
 return fma(uv,SIZE,ORIGIN);
}
fn profiled_weight(slot:u32,p:vec3f,weight:f32,profile:vec4f,edge_noise:f32)->f32 {
 if profile.z==0.0 || weight==0.0 { return weight; }
 let aa=u.brushes[slot*5+1];let bb=u.brushes[slot*5+2];
 var dist=brush_distance(slot,p);
 var extent=aa.w;
 if u.brushes[slot*5].y>1.5 {
   let planar=abs(p.xz-aa.xz)-bb.xz;
   dist=length(max(planar,vec2f(0)))+min(max(planar.x,planar.y),0.0)-aa.w;
   extent+=min(bb.x,bb.z);
 }
 let retreat=profile.x*smoothstep(0.45,0.75,edge_noise);
 let mask_weight=1.0-smoothstep(-bb.w*0.5,bb.w*0.5,dist+retreat);
 return profile.z*min(weight,mask_weight)*(1.0-profile.y*smoothstep(0.0,1.0,1.0+dist/max(extent,1e-4)));
}
@compute @workgroup_size(64) fn react(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;} let q=coord(invocation_index(id),D); textureStore(out_v,q,react_cell(q,world(uvw(q)),array<vec4f,8>(),0.0,false,vec2f(0),1.0));
}
@compute @workgroup_size(64) fn react_native(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 textureStore(out_v,q,react_cell(q,world(uvw(q)),native_options.profiles,textureSampleLevel(noise,repeat_s,world(uvw(q))*0.3,0).w,u.s2.y>0.0,vec2f(0),1.0));
}
fn react_cell(q:vec3i,p:vec3f,profiles:array<vec4f,8>,edge_noise:f32,oxygen:bool,wood_injection:vec2f,dry:f32)->vec4f {
 let s=textureLoad(b,q,0);let dt=u.clock.y;
 var fuel=max(s.x,0.0);var heat=max(s.y,0.0);var soot=max(s.z,0.0);
 let flicker_noise=textureSampleLevel(noise,repeat_s,p*2.5+vec3f(0,-u.clock.x*1.7,0),0).x*2.0-1.0;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let rates=u.brushes[slot*5+4];let w=brush_weight(slot,p);let local_dry=select(1.0,dry,slot==0u);
   if brush_info.x<0.5 {fuel+=rates.x*profiled_weight(slot,p,w,profiles[slot],edge_noise)*local_dry*max(1.0+flicker_noise*brush_info.w,0.0)*dt;}
   if brush_info.x<0.5 || brush_info.x>2.5 {heat=max(heat,rates.y*w*local_dry);}
   if brush_info.x>1.5 && brush_info.x<2.5 {let quench=exp(-rates.z*w*dt);heat*=quench;fuel*=quench;}
 }
 fuel+=wood_injection.x;heat=max(heat,wood_injection.y);
 let gate=smoothstep(u.k0.y,u.k0.y+u.k0.z,heat);var burn=fuel*(1.0-exp(-u.k0.x*gate*dt));
 let demand=max(u.s2.y,1e-6);
 if oxygen { burn=min(burn,(1.0-clamp(s.w,0.0,1.0))/demand); }
 fuel-=burn;heat+=u.k0.w*burn;
 var spent=0.0;
 var formed=0.0;
 if oxygen {
   spent=min(1.0,s.w+demand*burn);
   formed=fuel*(1.0-exp(-u.s2.z*gate*spent*dt));
   fuel-=formed;
 }
 soot+=u.k1.x*(burn+formed);
 let reaction=burn/max(dt,1e-6);
 heat=heat/pow(1.0+3.0*u.k1.y*heat*heat*heat*dt,1.0/3.0);heat*=exp(-u.k1.z*dt);
 let oxidation=u.k1.w*smoothstep(u.k2.x,u.k2.x+0.4,heat)*select(1.0-smoothstep(0.0,u.k2.y,fuel),1.0-spent,oxygen);
 soot*=exp(-(u.k2.z+oxidation)*dt);fuel*=exp(-u.k2.w*dt);
 // C48 top sponge: soot fades over the top 2*cells cells.
 var soot_out=min(soot,4.0);
 if u.s1.w>0.0 {let width=u.s2.x*2.0;let ramp=select(0.0,1.0-smoothstep(0.0,width,f32(D.y)-0.5-f32(q.y)),width>0.0);soot_out*=exp(-u.s1.w*ramp*dt);}
 return vec4f(min(fuel,4.0),min(heat,4.0),soot_out,reaction)*(1.0-textureLoad(solid,q,0).r);
}
@compute @workgroup_size(64) fn velocity(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D); textureStore(out_v,q,velocity_cell(q,false,0.0));
}
@compute @workgroup_size(64) fn velocity_native(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 var deficit=0.0;
 if u.s2.y>0.0 {
   deficit=select(clamp(textureLoad(transported,q,0).w+u.s2.y*u.clock.y*textureLoad(b,q,0).w,0.0,1.0),1.0,textureLoad(solid,q,0).r>0.5);
 }
 textureStore(out_v,q,velocity_cell(q,false,deficit));
}
fn velocity_cell(q:vec3i,paddle_forces:bool,deficit:f32)->vec4f {
 let vuvw=uvw(q);let p=world(vuvw);let dt=u.clock.y;
 var v=textureSampleLevel(a,linear_s,backtrace(vuvw),0).xyz;let s=textureLoad(b,q,0);let hot=smoothstep(0.15,0.9,s.y);
 v.y+=(u.f0.y*s.y-u.f0.z*s.z)*dt;
 // C48 hot-gas viscosity: 7-point Laplacian of the previous velocity, solid neighbours at rest.
 if u.s1.x>0.0 {
   var lap=-6.0*textureLoad(a,q,0).xyz;
   for(var axis=0u;axis<3u;axis++){for(var k=0;k<2;k++){let nc=at(q+offset(axis,select(-1,1,k==0)));lap+=select(textureLoad(a,nc,0).xyz,vec3f(0),textureLoad(solid,nc,0).r>0.5);}}
   let nu=u.s1.x*(1.0+u.s1.y*max(s.y,0.0));v+=lap*min(nu*dt/(u.clock.z*u.clock.z),0.15);
 }
 let w=textureLoad(c,q,0);
 let gradient=vec3f(textureLoad(c,at(q+vec3i(1,0,0)),0).w-textureLoad(c,at(q-vec3i(1,0,0)),0).w,
 textureLoad(c,at(q+vec3i(0,1,0)),0).w-textureLoad(c,at(q-vec3i(0,1,0)),0).w,
 textureLoad(c,at(q+vec3i(0,0,1)),0).w-textureLoad(c,at(q-vec3i(0,0,1)),0).w);
 let n=gradient/max(length(gradient),1e-5);
 let confinement=cross(n,w.xyz)*u.f0.w*u.clock.z*(1.0+u.f1.x*hot);
 // C48 gate: heat band, cut near fuel sources, floor ramp; neutral settings keep the original update.
 if u.s0.y>u.s0.x || u.s0.z>0.0 || u.s0.w>0.0 {
   let band=select(1.0,smoothstep(u.s0.x,u.s0.y,s.y),u.s0.y>u.s0.x);
   var source=0.0;
   for(var slot=0u;slot<8u;slot++){if u.brushes[slot*5].x<0.5 {source=max(source,brush_weight(slot,p));}}
   let ramp=select(1.0,smoothstep(0.0,u.s0.w,vuvw.y*SIZE.y),u.s0.w>0.0);
   v+=confinement*(band*(1.0-u.s0.z*clamp(source,0.0,1.0))*ramp)*dt;
 } else if paddle_forces {
   // Keep the cell-size/time product rounded before adding the force to the velocity.
   v=fma(cross(n,w.xyz)*(u.clock.z*dt),vec3f(u.f0.w*(1.0+u.f1.x*hot)),v);
 } else {v+=confinement*dt;}
 let turbulence=textureSampleLevel(noise,repeat_s,p*u.f1.z+vec3f(0,-u.clock.x*u.f1.w*u.f1.z,0),0).xyz*2.0-1.0;
 v+=turbulence*u.f1.y*hot*dt+u.wind.xyz*dt;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let dir=u.brushes[slot*5+3];let rates=u.brushes[slot*5+4];var wgt:f32;
   if paddle_forces && brush_info.x>0.5 && brush_info.x<1.5 && brush_info.y<0.5 && brush_info.z>0.5 {
     let sphere=u.brushes[slot*5+1];let delta=tool_cell_world(q)-sphere.xyz;let sq=dot(delta,delta);
     // Fuse the radius subtraction with the reconstructed sphere distance.
     let distance=fma(sq,inverseSqrt(max(sq,1.17549435e-38)),-sphere.w);
     let width=u.brushes[slot*5+2].w;wgt=1.0-smoothstep(-0.5*width,0.5*width,distance);
   } else {wgt=brush_weight(slot,p);}
   if brush_info.x<0.5 && dir.w>0.0 {v=mix(v,dir.xyz*dir.w,wgt*rates.w);}
   if brush_info.x>0.5 && brush_info.x<1.5 {v+=dir.xyz*rates.z*wgt*dt;}
 }
 v*=exp(-u.wind.w*dt)*(1.0-textureLoad(solid,q,0).r);
 // C48 side sponge: horizontal velocity relaxes to rest within cells of the x/z faces.
 if u.s1.z>0.0 {
   let cx=f32(q.x);let cz=f32(q.z);
   let distance=min(min(cx+0.5,f32(D.x)-0.5-cx),min(cz+0.5,f32(D.z)-0.5-cz));
   let ramp=select(0.0,1.0-smoothstep(0.0,u.s2.x,distance),u.s2.x>0.0);
   let k=exp(-u.s1.z*ramp*dt);v.x*=k;v.z*=k;
 }
 return vec4f(v,deficit);
}
fn div_side(q:vec3i,axis:u32,dir:i32)->f32 {
 let raw=q+offset(axis,dir);let nc=at(raw);let center=textureLoad(a,q,0).xyz;
 if any(raw!=nc) {return select(center[axis],-center[axis],(axis==1u && dir<0) || (u.boundary.z>0.5 && select(u.boundary.y,u.boundary.x,axis==1u)<0.5));}
 return select(textureLoad(a,nc,0)[axis],0.0,textureLoad(solid,nc,0).r>0.5);
}
@compute @workgroup_size(64) fn divergence(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);var div=0.0;
 for(var axis=0u;axis<3u;axis++){div+=div_side(q,axis,1)-div_side(q,axis,-1);}
 let rhs=div/(2.0*u.clock.z)-u.f0.x*textureLoad(b,q,0).w;
 textureStore(out_s,q,vec4f(select(rhs,0.0,textureLoad(solid,q,0).r>=0.999),0,0,0));
}
fn pressure_side(q:vec3i,axis:u32,dir:i32)->f32 {
 let qc=textureLoad(b,q,0).r;let raw=q+offset(axis,dir);let nc=at(raw);
 if any(raw!=nc) {if axis==1u && dir<0 {return qc;}return qc*(1.0-2.0*select(u.boundary.y,u.boundary.x,axis==1u));}
 return select(textureLoad(b,nc,0).r,qc,textureLoad(solid,nc,0).r>0.5);
}
@compute @workgroup_size(64) fn project(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);var g=vec3f(0);
 for(var axis=0u;axis<3u;axis++){g[axis]=(pressure_side(q,axis,1)-pressure_side(q,axis,-1))/(2.0*u.clock.z);}
 var v=textureLoad(a,q,0).xyz-g;if q.y==0 {v.y=max(v.y,0.0);}
 if u.boundary.z>0.5 {
   for(var axis=0u;axis<3u;axis++){
     if select(u.boundary.y,u.boundary.x,axis==1u)<0.5 {
       if q[axis]==0 { v[axis]=max(v[axis],0.0); }
       if q[axis]==D[axis]-1 { v[axis]=min(v[axis],0.0); }
     }
   }
 }
 textureStore(out_v,q,vec4f(v*(1.0-textureLoad(solid,q,0).r),select(0.0,textureLoad(a,q,0).w,u.s2.y>0.0)));
}
