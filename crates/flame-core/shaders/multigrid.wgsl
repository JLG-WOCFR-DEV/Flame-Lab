// Same weighted-Jacobi, residual, child average and signed ghost prolongation as multigrid.ts.
struct Level {dims:vec4u,settings:vec4f}
@group(0) @binding(0) var<uniform> l:Level; // h², omega, topOpen, sidesOpen
@group(0) @binding(1) var src:texture_3d<f32>;
@group(0) @binding(2) var rhs:texture_3d<f32>;
@group(0) @binding(3) var solid:texture_3d<f32>;
@group(0) @binding(4) var coarse:texture_3d<f32>;
@group(0) @binding(5) var dst:texture_storage_3d<r32float,write>;
@group(0) @binding(6) var zero:texture_storage_3d<r32float,write>;
fn cell(i:u32)->vec3i{return vec3i(vec3u(i%l.dims.x,(i/l.dims.x)%l.dims.y,i/(l.dims.x*l.dims.y)));}
@group(0) @binding(7) var<uniform> native_pressure:vec4f;
fn coverage(q:vec3i,empty:bool)->f32 { if empty { return 0.0; } return textureLoad(solid,q,0).r; }
fn stencil(q:vec3i,empty:bool)->vec2f {
 var sum=0.0;var diag=0.0;let sc=coverage(q,empty);
 for(var axis=0u;axis<3u;axis++){for(var dir=1;dir>=-1;dir-=2){
   var raw=q;raw[axis]+=dir;let nc=clamp(raw,vec3i(0),vec3i(l.dims.xyz)-1);
   if any(nc!=raw) {if axis!=1u || dir>0 {diag+=2.0*select(l.settings.w,l.settings.z,axis==1u);}}
   else {let beta=1.0-max(sc,coverage(nc,empty));diag+=beta;sum+=beta*textureLoad(src,nc,0).r;}
 }}return vec2f(sum,diag);
}
@compute @workgroup_size(64) fn clear(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;}textureStore(dst,cell(invocation_index(id)),vec4f(0));
}
@compute @workgroup_size(64) fn jacobi(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;} let q=cell(invocation_index(id)); textureStore(dst,q,jacobi_cell(q,false));
}
@compute @workgroup_size(64) fn jacobi_native(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;} let q=cell(invocation_index(id)); textureStore(dst,q,jacobi_cell(q,native_pressure.x>0.5));
}
fn jacobi_cell(q:vec3i,empty:bool)->vec4f {
 let st=stencil(q,empty);
 let jacobi=(st.x-textureLoad(rhs,q,0).r*l.settings.x)/max(st.y,1e-6);
 let value=mix(textureLoad(src,q,0).r,jacobi,l.settings.y);
 return vec4f(select(value,0.0,st.y<1e-6 || coverage(q,empty)>=0.999),0,0,0);
}
@compute @workgroup_size(64) fn residual(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;} let q=cell(invocation_index(id)); textureStore(dst,q,residual_cell(q,false));
}
@compute @workgroup_size(64) fn residual_native(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;} let q=cell(invocation_index(id)); textureStore(dst,q,residual_cell(q,native_pressure.x>0.5));
}
fn residual_cell(q:vec3i,empty:bool)->vec4f {
 let st=stencil(q,empty);
 let value=textureLoad(rhs,q,0).r-(st.x-st.y*textureLoad(src,q,0).r)/l.settings.x;
 return vec4f(select(value,0.0,coverage(q,empty)>=0.999),0,0,0);
}
@compute @workgroup_size(64) fn restrict_field(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;}let q=cell(invocation_index(id));var sum=0.0;
 for(var o=0u;o<8u;o++){sum+=textureLoad(src,q*2+vec3i(i32(o&1u),i32((o>>1u)&1u),i32((o>>2u)&1u)),0).r;}
 textureStore(dst,q,vec4f(sum/8.0,0,0,0));textureStore(zero,q,vec4f(0));
}
fn ghost(raw:vec3i)->f32 {
 let cd=vec3i(l.dims.xyz)/2;var sign=1.0;
 if raw.y>=cd.y {sign*=1.0-2.0*l.settings.z;}
 if raw.x<0 || raw.x>=cd.x {sign*=1.0-2.0*l.settings.w;}
 if raw.z<0 || raw.z>=cd.z {sign*=1.0-2.0*l.settings.w;}
 return sign*textureLoad(coarse,clamp(raw,vec3i(0),cd-1),0).r;
}
@compute @workgroup_size(64) fn prolong(@builtin(global_invocation_id) id:vec3u){
 if invocation_index(id)>=l.dims.x*l.dims.y*l.dims.z{return;}let q=cell(invocation_index(id));let p=(vec3f(q)+0.5)/2.0-0.5;let base=vec3i(floor(p));let f=fract(p);
 let e=mix(mix(mix(ghost(base),ghost(base+vec3i(1,0,0)),f.x),mix(ghost(base+vec3i(0,1,0)),ghost(base+vec3i(1,1,0)),f.x),f.y),
 mix(mix(ghost(base+vec3i(0,0,1)),ghost(base+vec3i(1,0,1)),f.x),mix(ghost(base+vec3i(0,1,1)),ghost(base+vec3i(1,1,1)),f.x),f.y),f.z);
 textureStore(dst,q,vec4f(select(textureLoad(src,q,0).r+e,0.0,textureLoad(solid,q,0).r>=0.999),0,0,0));
}

fn invocation_index(id:vec3u)->u32 {return id.x+id.y*4194240u;}
