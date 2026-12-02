// Specializations used only while a structural paddle is installed.
struct PaddleWall {
 center_angle: vec4f, shape: vec4f, origin_depth: vec4f, velocity_spin: vec4f, water:array<vec4f,3>, rotation:vec2f
}
@group(0) @binding(13) var<uniform> blade: PaddleWall;
@group(0) @binding(14) var static_mask: texture_3d<f32>;

fn blade_distance(p:vec3f)->f32 {
 let v=p-blade.center_angle.xyz;
 let c=blade.rotation.x; let s=blade.rotation.y;
 let q=abs(vec3f(c*v.x+s*v.y,c*v.y-s*v.x,v.z))-vec3f(blade.shape.xy,blade.origin_depth.w);
 return length(max(q,vec3f(0)))+min(max(q.x,max(q.y,q.z)),0.0);
}
fn wall_velocity(q:vec3i)->vec3f {
 let r=world(uvw(q))-blade.center_angle.xyz;
 return select(blade.velocity_spin.xyz+vec3f(-r.y,r.x,0)*blade.velocity_spin.w,vec3f(0),textureLoad(static_mask,q,0).r>0.5);
}
@compute @workgroup_size(64) fn velocity_paddle(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 let blocked=textureLoad(solid,q,0).r>0.5;
 var deficit=0.0;
 if u.s2.y>0.0 {deficit=select(clamp(textureLoad(transported,q,0).w+u.s2.y*u.clock.y*textureLoad(b,q,0).w,0.0,1.0),1.0,blocked);}
 let p=tool_cell_world(q);
 var v=velocity_cell_tool(q,deficit).xyz;
 let wall=wall_velocity(q);
 let weight=(1.0-smoothstep(0.0,2.0*u.clock.z,blade_distance(p)))*(1.0-exp(-35.0*u.clock.y));
 textureStore(out_v,q,vec4f(select(mix(v,wall,weight),wall,blocked),deficit));
}
fn paddle_div_side(q:vec3i,axis:u32,dir:i32)->f32 {
 let raw=q+offset(axis,dir);let nc=at(raw);
 let wall=all(raw==nc) && textureLoad(solid,nc,0).r>0.5;
 return select(div_side(q,axis,dir),wall_velocity(nc)[axis],wall);
}
@compute @workgroup_size(64) fn divergence_paddle(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D); var div=0.0;
 for(var axis=0u;axis<3u;axis++){div+=paddle_div_side(q,axis,1)-paddle_div_side(q,axis,-1);}
 let rhs=div/(2.0*u.clock.z)-u.f0.x*textureLoad(b,q,0).w;
 textureStore(out_s,q,vec4f(select(rhs,0.0,textureLoad(solid,q,0).r>=0.999),0,0,0));
}
fn projected_velocity(q:vec3i)->vec3f {
 var delta=vec3f(0);
 for(var axis=0u;axis<3u;axis++){delta[axis]=pressure_side(q,axis,1)-pressure_side(q,axis,-1);}
 let inverse_spacing=1.0/(2.0*u.clock.z);
 var v=fma(-delta,vec3f(inverse_spacing),textureLoad(a,q,0).xyz);if q.y==0 {v.y=max(v.y,0.0);}
 if u.boundary.z>0.5 {
   for(var axis=0u;axis<3u;axis++){
     if select(u.boundary.y,u.boundary.x,axis==1u)<0.5 {
       if q[axis]==0 { v[axis]=max(v[axis],0.0); }
       if q[axis]==D[axis]-1 { v[axis]=min(v[axis],0.0); }
     }
   }
 }
 return v;
}
@compute @workgroup_size(64) fn project_paddle(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 var v=projected_velocity(q);
 for(var axis=0u;axis<3u;axis++){for(var dir=-1;dir<=1;dir+=2){
   let raw=q+offset(axis,dir);let nc=at(raw);
   if all(raw==nc) && textureLoad(solid,nc,0).r>0.5 {
     let wall=wall_velocity(nc)[axis];
     v[axis]=select(max(v[axis],wall),min(v[axis],wall),dir>0);
   }
 }}
 textureStore(out_v,q,vec4f(select(v,wall_velocity(q),textureLoad(solid,q,0).r>0.5),select(0.0,textureLoad(a,q,0).w,u.s2.y>0.0)));
}

fn tool_cell_world(q:vec3i)->vec3f {
 let uv=(vec3f(q)+0.5)*(vec3f(1.0)/vec3f(D));
 return fma(uv,SIZE,ORIGIN);
}

fn velocity_cell_tool(q:vec3i,deficit:f32)->vec4f {
 let vuvw=uvw(q);let p=world(vuvw);let dt=u.clock.y;
 var v=textureSampleLevel(a,linear_s,backtrace(vuvw),0).xyz;let s=textureLoad(b,q,0);let hot=smoothstep(0.15,0.9,s.y);
 v.y+=(u.f0.y*s.y-u.f0.z*s.z)*dt;
 // C48 hot-gas viscosity: 7-point Laplacian of the previous velocity, moving solid neighbours contribute their wall velocity.
 if u.s1.x>0.0 {
   var lap=-6.0*textureLoad(a,q,0).xyz;
   for(var axis=0u;axis<3u;axis++){for(var k=0;k<2;k++){let nc=at(q+offset(axis,select(-1,1,k==0)));lap+=select(textureLoad(a,nc,0).xyz,wall_velocity(nc),textureLoad(solid,nc,0).r>0.5);}}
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
 } else {
   // Keep the cell-size/time product rounded before adding the force to the velocity.
   v=fma(cross(n,w.xyz)*(u.clock.z*dt),vec3f(u.f0.w*(1.0+u.f1.x*hot)),v);
 }
 let turbulence=textureSampleLevel(noise,repeat_s,p*u.f1.z+vec3f(0,-u.clock.x*u.f1.w*u.f1.z,0),0).xyz*2.0-1.0;
 v+=turbulence*u.f1.y*hot*dt+u.wind.xyz*dt;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let dir=u.brushes[slot*5+3];let rates=u.brushes[slot*5+4];var wgt:f32;
   if brush_info.x>0.5 && brush_info.x<1.5 && brush_info.y<0.5 && brush_info.z>0.5 {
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
