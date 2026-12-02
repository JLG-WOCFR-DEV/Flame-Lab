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
 var v=velocity_cell(q,true,deficit).xyz;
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
