@group(0) @binding(15) var bed:texture_2d<f32>;
@group(0) @binding(16) var bed_sampler:sampler;
fn bed_dry(point:vec2f)->f32 {
 let uv=(point-u.brushes[1].xz)/(2.0*max(u.brushes[2].xz,vec2f(1e-5)))+0.5;
 return textureSampleLevel(bed,bed_sampler,uv,0).r;
}
@compute @workgroup_size(64) fn react_wet(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 let p=tool_cell_world(q);
 textureStore(out_v,q,react_cell(q,p,native_options.profiles,textureSampleLevel(noise,repeat_s,p*0.3,0).w,u.s2.y>0.0,vec2f(0),bed_dry(p.xz)));
}
