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
@compute @workgroup_size(64) fn maccormack(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let v=uvw(q);
 let forward=textureLoad(c,q,0);let ahead=v+textureLoad(a,q,0).xyz/SIZE*u.clock.y;
 let corrected=forward+0.5*(textureLoad(b,q,0)-textureSampleLevel(c,linear_s,ahead,0));
 let back=backtrace(v);let base=vec3i(floor(back*vec3f(D)-0.5));
 var lo=vec4f(1e9);var hi=vec4f(-1e9);
 for(var o=0u;o<8u;o++){let tap=textureLoad(b,at(base+vec3i(i32(o&1u),i32((o>>1u)&1u),i32((o>>2u)&1u))),0);lo=min(lo,tap);hi=max(hi,tap);}
 textureStore(out_v,q,clamp(corrected,lo,hi)*inside(back));
}
@compute @workgroup_size(64) fn react(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let p=world(uvw(q));let s=textureLoad(b,q,0);let dt=u.clock.y;
 var fuel=max(s.x,0.0);var heat=max(s.y,0.0);var soot=max(s.z,0.0);
 let flicker_noise=textureSampleLevel(noise,repeat_s,p*2.5+vec3f(0,-u.clock.x*1.7,0),0).x*2.0-1.0;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let rates=u.brushes[slot*5+4];let w=brush_weight(slot,p);
   if brush_info.x<0.5 {fuel+=rates.x*w*max(1.0+flicker_noise*brush_info.w,0.0)*dt;}
   if brush_info.x<0.5 || brush_info.x>2.5 {heat=max(heat,rates.y*w);}
   if brush_info.x>1.5 && brush_info.x<2.5 {let quench=exp(-rates.z*w*dt);heat*=quench;fuel*=quench;}
 }
 let gate=smoothstep(u.k0.y,u.k0.y+u.k0.z,heat);let burn=fuel*(1.0-exp(-u.k0.x*gate*dt));
 fuel-=burn;heat+=u.k0.w*burn;soot+=u.k1.x*burn;
 let reaction=burn/max(dt,1e-6);
 heat=heat/pow(1.0+3.0*u.k1.y*heat*heat*heat*dt,1.0/3.0);heat*=exp(-u.k1.z*dt);
 let oxidation=u.k1.w*smoothstep(u.k2.x,u.k2.x+0.4,heat)*(1.0-smoothstep(0.0,u.k2.y,fuel));
 soot*=exp(-(u.k2.z+oxidation)*dt);fuel*=exp(-u.k2.w*dt);
 // C48 top sponge: soot fades over the top 2*cells cells.
 var soot_out=min(soot,4.0);
 if u.s1.w>0.0 {let width=u.s2.x*2.0;let ramp=select(0.0,1.0-smoothstep(0.0,width,f32(D.y)-0.5-f32(q.y)),width>0.0);soot_out*=exp(-u.s1.w*ramp*dt);}
 textureStore(out_v,q,vec4f(min(fuel,4.0),min(heat,4.0),soot_out,reaction)*(1.0-textureLoad(solid,q,0).r));
}
@compute @workgroup_size(64) fn velocity(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}let q=coord(invocation_index(id),D);let vuvw=uvw(q);let p=world(vuvw);let dt=u.clock.y;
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
 } else {v+=confinement*dt;}
 let turbulence=textureSampleLevel(noise,repeat_s,p*u.f1.z+vec3f(0,-u.clock.x*u.f1.w*u.f1.z,0),0).xyz*2.0-1.0;
 v+=turbulence*u.f1.y*hot*dt+u.wind.xyz*dt;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let dir=u.brushes[slot*5+3];let rates=u.brushes[slot*5+4];let wgt=brush_weight(slot,p);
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
 textureStore(out_v,q,vec4f(v,0));
}
fn div_side(q:vec3i,axis:u32,dir:i32)->f32 {
 let raw=q+offset(axis,dir);let nc=at(raw);let center=textureLoad(a,q,0).xyz;
 if any(raw!=nc) {return select(center[axis],-center[axis],axis==1u && dir<0);}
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
 textureStore(out_v,q,vec4f(v*(1.0-textureLoad(solid,q,0).r),0));
}
