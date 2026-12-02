// Direct visual port of Flame Core v2. Domain constants supplied by pipeline::shader_sources.
struct Params {
 clock:vec4f, k0:vec4f, k1:vec4f, k2:vec4f, f0:vec4f, f1:vec4f, wind:vec4f,
 r0:vec4f, r1:vec4f, r2:vec4f, r3:vec4f, light_dir:vec4f, light_color:vec4f,
 ambient:vec4f, blue_color:vec4f, eye:vec4f, forward:vec4f, right:vec4f, up:vec4f,
 viewport:vec4f, background:vec4f, boundary:vec4f, brushes:array<vec4f,40>,
 // C48 stabilizers: (heat min, heat max, source cut, floor), (viscosity, per heat, side, top), (cells, -, -, -).
 s0:vec4f, s1:vec4f, s2:vec4f,
}
@group(0) @binding(0) var<uniform> u:Params;
fn coord(i:u32,d:vec3i)->vec3i {return vec3i(vec3u(i%u32(d.x),(i/u32(d.x))%u32(d.y),i/u32(d.x*d.y)));}
fn uvw(c:vec3i)->vec3f {return (vec3f(c)+0.5)/vec3f(D);}
fn world(v:vec3f)->vec3f {return ORIGIN+v*SIZE;}
fn at(c:vec3i)->vec3i {return clamp(c,vec3i(0),D-1);}
fn offset(axis:u32,dir:i32)->vec3i {var v=vec3i(0);v[axis]=dir;return v;}
fn brush_distance(slot:u32,p:vec3f)->f32 {
 let brush_info=u.brushes[slot*5];let a=u.brushes[slot*5+1];let b=u.brushes[slot*5+2];
 let pa=p-a.xyz;let ba=b.xyz-a.xyz;
 var dist=length(pa)-a.w;
 if brush_info.y>0.5 && brush_info.y<1.5 {dist=length(pa-ba*clamp(dot(pa,ba)/max(dot(ba,ba),1e-12),0.0,1.0))-a.w;}
 if brush_info.y>1.5 {let q=abs(pa)-b.xyz;dist=length(max(q,vec3f(0)))+min(max(q.x,max(q.y,q.z)),0.0)-a.w;}
 return dist;
}
fn brush_weight(slot:u32,p:vec3f)->f32 {
 if u.brushes[slot*5].z<0.5 {return 0.0;}
 let softness=u.brushes[slot*5+2].w;
 return 1.0-smoothstep(-softness*0.5,softness*0.5,brush_distance(slot,p));
}

fn invocation_index(id:vec3u)->u32 {return id.x+id.y*4194240u;}
