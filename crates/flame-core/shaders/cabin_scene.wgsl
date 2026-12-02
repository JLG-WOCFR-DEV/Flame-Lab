struct LogGroup { pivot_drop:vec4f, axis_angle:vec4f }
@group(2) @binding(0) var<storage,read> stock:array<vec4f>;
@group(2) @binding(1) var<storage,read> cell_data:array<vec2u>;
@group(2) @binding(2) var<storage,read> fall_times:array<f32>;
@group(2) @binding(3) var<storage,read> draws:array<vec2i>;
@group(2) @binding(4) var<storage,read> groups:array<LogGroup>;
@group(2) @binding(5) var<uniform> sim_clock:vec4f;
@group(2) @binding(6) var log_noise:texture_3d<f32>;
@group(2) @binding(7) var noise_sampler:sampler;
struct LogFragment {
 @builtin(position) clip:vec4f,@location(0) position:vec3f,@location(1) normal:vec3f,
 @location(2) rest:vec3f,@location(3) rest_normal:vec3f,@location(4) color:vec4f,
 @location(5) @interpolate(flat) combustible:i32,
}
@vertex fn cabin_vertex(v:Vertex,@builtin(instance_index) index:u32)->LogFragment{
 var p=v.position;let draw=draws[index];
 if draw.y!=0 {
   let id=u32(abs(draw.y)-1);let fall=fall_times[id];
   let t=clamp((sim_clock.x-fall)/0.8,0.,1.);let done=fall>=0. && t>=1.;
   if (draw.y<0 && !done) || (draw.y>0 && done) {p=vec3f(0);}
   else if draw.y>0 && fall>=0. {
     let g=groups[id];let k=normalize(g.axis_angle.xyz);let a=t*t*g.axis_angle.w;
     let r=v.position-g.pivot_drop.xyz;
     p=g.pivot_drop.xyz+r*cos(a)+cross(k,r)*sin(a)+k*dot(k,r)*(1.-cos(a))-vec3f(0,t*t*g.pivot_drop.w,0);
   }
 }
 return LogFragment(frame.projection*frame.view*vec4f(p,1),p,normalize((frame.view*vec4f(v.normal,0)).xyz),v.position,v.normal,v.color,draw.x);
}
fn log_index(p:vec3f)->u32 {
 let c=clamp(vec3i(floor((p-LOG_ORIGIN)/LOG_H)),vec3i(0),LOG_D-1);
 return u32(c.x+LOG_D.x*(c.y+LOG_D.y*c.z));
}
struct Surface { base:vec3f, emission:vec3f }
fn cabin_surface(p:LogFragment)->Surface {
 var base=material.color.rgb*p.color.rgb;var emission=material.emissive.rgb*p.color.a;
 if p.combustible!=0 {
   let n=normalize(p.rest_normal);
   let a=log_index(p.rest-n*(LOG_H*0.35));let b=log_index(p.rest-n*(LOG_H*1.1));
   let outer=stock[a];let inner=stock[b];let charred=smoothstep(0.,0.8,max(outer.w,inner.w));
   if (cell_data[a].y>>8u)>127u && outer.x<=0.02 && ((cell_data[b].y>>8u)<=127u || inner.x<=0.02){discard;}
   base=mix(base,vec3f(0.03,0.026,0.024),charred);
   let vein=abs(textureSampleLevel(log_noise,noise_sampler,p.position*14.,0.).x-0.5);
   let cracks=1.-smoothstep(0.015,0.07,vein);
   emission=vec3f(1.,0.27,0.04)*0.9*smoothstep(0.,0.0025,max(outer.z,inner.z))*charred*(0.25+0.75*cracks);
 }
 return Surface(base,emission);
}
@fragment fn cabin_fragment(p:LogFragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
 let s=cabin_surface(p);
 return point_shade(Fragment(p.clip,p.position,p.normal,p.color),front,s.base,s.emission);
}
@fragment fn cabin_field_fragment(p:LogFragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
 let s=cabin_surface(p);
 return field_shade(Fragment(p.clip,p.position,p.normal,p.color),front,s.base,s.emission);
}
