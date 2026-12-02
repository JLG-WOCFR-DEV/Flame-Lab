// Fixed C52/C53 Cabane parameters. Layout bytes are generated at initialisation.
@group(0) @binding(1) var<storage,read> cells:array<vec2u>; // groups, occupancy | combustible << 8
@group(0) @binding(2) var<storage,read_write> wood:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> next_wood:array<vec4f>;
@group(0) @binding(4) var mask:texture_3d<f32>;
@group(0) @binding(5) var gas:texture_3d<f32>;
@group(0) @binding(7) var<storage,read_write> falls:array<f32>; // -1 until fall
@group(0) @binding(8) var<storage,read_write> partial:array<f32>;
@group(0) @binding(9) var<storage,read> limits:array<vec2f>;
@group(0) @binding(10) var<storage,read_write> packed_mask:array<u32>;
@group(0) @binding(11) var pressure_mask:texture_storage_3d<r32float,write>;
@group(0) @binding(12) var<storage,read> external_mask:array<u32>;
fn index_at(p:vec3i)->u32 {return u32(p.x+D.x*(p.y+D.y*p.z));}
fn inside(p:vec3i)->bool {return all(p>=vec3i(0)) && all(p<D);}
fn fallen(id:u32)->bool {return id>0 && falls[id-1]>=0.;}
@compute @workgroup_size(64) fn pyrolysis(@builtin(global_invocation_id) id:vec3u) {
 let i=invocation_index(id); if i>=CELL_COUNT {return;}
 let p=coord(i,D); var w=wood[i];
 if cells[i].y>>8u<=127u {next_wood[i]=vec4f(0);return;}
 let debris=(cells[i].x>>16u)&255u;
 if textureLoad(mask,p,0).x<=0.5 {
   w.z=0.; if fallen(debris) {w.y=max(w.y,exp(-max(0.,u.clock.x-falls[debris-1])/12.));}
   next_wood[i]=w;return;
 }
 var hottest=0.;var lap=0.;var faces=0.;
 for(var a=0u;a<3;a++){for(var dir=-1;dir<=1;dir+=2){
   let n=p+offset(a,dir); if !inside(n){continue;}
   if textureLoad(mask,n,0).x<=0.5 {faces+=1.;hottest=max(hottest,textureLoad(gas,n,0).y);}
   else if cells[index_at(n)].y>>8u>127u {lap+=wood[index_at(n)].y-w.y;}
 }}
 let drive=smoothstep(0.35,0.75,hottest); let dt=u.clock.y;
 w.y+=(0.6*drive*(1.-w.y)-0.1*(1.-drive)*w.y)*dt+min(0.15,0.0004*dt/(u.clock.z*u.clock.z))*lap;
 for(var slot=0u;slot<8u;slot++){let kind=u.brushes[slot*5].x;
   if kind>1.5 && kind<2.5 {w.y*=exp(-u.brushes[slot*5+4].z*brush_weight(slot,world(uvw(p)))*dt);}
 }
 w.y=clamp(w.y,0.,1.);let burn=smoothstep(0.45,0.75,w.y);
 let released=select(0.,min(w.x,0.012*burn*min(1.,w.x/0.05)*dt),faces>0.);
 next_wood[i]=vec4f(w.x-released,w.y,released/dt/max(1.,faces),min(1.,w.w+0.25*burn*dt));
}
@compute @workgroup_size(64) fn sum_support(@builtin(global_invocation_id) id:vec3u){
 let z=id.x/8u;let g=id.x%8u;if z>=u32(D.z){return;}
 var sum=0.;for(var y=0;y<D.y;y++){for(var x=0;x<D.x;x++){
 let p=vec3i(x,y,i32(z));let i=index_at(p);
 if ((cells[i].x>>(8u+g))&1u)!=0 && textureLoad(mask,p,0).x>0.5 {sum+=wood[i].x;}
 }}partial[id.x]=sum;
}
@compute @workgroup_size(64) fn decide(@builtin(global_invocation_id) id:vec3u){
 let g=id.x;if g>=8u{return;}var sum=0.;for(var z=0u;z<u32(D.z);z++){sum+=partial[z*8u+g];}
 if falls[g]<0. && limits[g].x>0. && sum<limits[g].x*limits[g].y {falls[g]=u.clock.x;}
}
@compute @workgroup_size(64) fn effective(@builtin(global_invocation_id) id:vec3u){
 let first=4u*invocation_index(id);if first>=CELL_COUNT{return;}var packed=0u;
 for(var k=0u;k<4u;k++){
 let i=first+k;let p=coord(i,D);let data=cells[i];var c=data.y&255u;
 if fallen((data.x>>16u)&255u){c=max(c,data.x>>24u);}
 if fallen(data.x&255u) || ((data.y>>8u)>127u && wood[i].x<=0.02){c=0u;}
 c=max(c,external_mask[i]);packed|=c<<(8u*k);
 textureStore(pressure_mask,p,vec4f(select(0.,1.,c>127u)));
 }
 let p=coord(first,D);packed_mask[u32(p.x)/4u+ROW_WORDS*u32(p.y+D.y*p.z)]=packed;
}
@compute @workgroup_size(64) fn coarse(@builtin(global_invocation_id) id:vec3u){
 let d=vec3i(textureDimensions(pressure_mask));let i=invocation_index(id);if i>=u32(d.x*d.y*d.z){return;}
 let p=coord(i,d);var sum=0.;for(var k=0;k<8;k++){sum+=textureLoad(mask,2*p+vec3i(k&1,(k>>1)&1,k>>2),0).x;}
 textureStore(pressure_mask,p,vec4f(sum/8.));
}
