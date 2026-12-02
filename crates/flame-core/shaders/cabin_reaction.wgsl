// Feed C52 wood into the same reaction as the gas brushes, after quenching.
@group(0) @binding(13) var<storage,read> wood_cells:array<vec4f>;
@compute @workgroup_size(64) fn react_cabin(@builtin(global_invocation_id) id:vec3u){
 let i=invocation_index(id);if i>=CELL_COUNT{return;}
 let p=coord(i,D);var released=0.;
 for(var axis=0u;axis<3u;axis++){for(var dir=-1;dir<=1;dir+=2){
   let n=p+offset(axis,dir);
   if all(n>=vec3i(0)) && all(n<D){released+=wood_cells[u32(n.x+D.x*(n.y+D.y*n.z))].z;}
 }}
 let injection=vec2f(250.*released*u.clock.y,0.9*smoothstep(0.,0.001,released));
 textureStore(out_v,p,react_cell(p,world(uvw(p)),native_options.profiles,textureSampleLevel(noise,repeat_s,world(uvw(p))*0.3,0).w,u.s2.y>0.,injection,1.0));
}
