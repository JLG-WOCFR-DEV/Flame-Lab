@group(0) @binding(15) var<uniform> bed:array<vec4f,64>;
fn bed_cell(p:vec2i)->f32 {
 let xy=clamp(p,vec2i(0),vec2i(15));
 let i=u32(xy.y*16+xy.x);
 return bed[i/4u][i%4u];
}
fn bed_dry(point:vec2f)->f32 {
 let uv=(point-u.brushes[1].xz)/(2.0*max(u.brushes[2].xz,vec2f(1e-5)))+0.5;
 let texel=clamp(uv,vec2f(0),vec2f(1))*16.0-0.5;
 let p=vec2i(floor(texel));let f=fract(texel);
 return mix(mix(bed_cell(p),bed_cell(p+vec2i(1,0)),f.x),mix(bed_cell(p+vec2i(0,1)),bed_cell(p+vec2i(1)),f.x),f.y);
}
@compute @workgroup_size(64) fn react_wet(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 textureStore(out_v,q,react_cell(q,native_options.profiles,textureSampleLevel(noise,repeat_s,world(uvw(q))*0.3,0).w,u.s2.y>0.0,vec2f(0),bed_dry(world(uvw(q)).xz)));
}
