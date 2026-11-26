// BloomNode r185 adaptation (MIT, Copyright 2010-2026 three.js authors).
// Full licence: THIRD_PARTY_NOTICES.md. Kernel radii 6/10/14/18/22,
// sigma = radius/3; intentionally NOT normalized after truncation.
struct Post { size:vec4f, settings:vec4f }
@group(0) @binding(0) var<uniform> p:Post;
@group(0) @binding(1) var linear_s:sampler;
@group(0) @binding(2) var source:texture_2d<f32>;
@group(0) @binding(3) var previous:texture_2d<f32>;
@group(0) @binding(4) var mip1:texture_2d<f32>;
@group(0) @binding(5) var mip2:texture_2d<f32>;
@group(0) @binding(6) var mip3:texture_2d<f32>;
@group(0) @binding(7) var mip4:texture_2d<f32>;
override RADIUS:u32=6u;
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 let xy=vec2f(f32((i<<1u)&2u),f32(i&2u));return vec4f(xy*2.0-1.0,0,1);
}
@fragment fn temporal(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let c=vec2i(pixel.xy);let current=textureLoad(source,c,0);var out=current;
 if p.settings.x>0.0 {
  var lo=current;var hi=current;let last=vec2i(textureDimensions(source))-1;
  for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
   let tap=textureLoad(source,clamp(c+vec2i(x,y),vec2i(0),last),0);lo=min(lo,tap);hi=max(hi,tap);
  }}
  out=mix(current,clamp(textureLoad(previous,c,0),lo,hi),p.settings.x);
 }return out;
}
@fragment fn high_pass(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let v=textureSampleLevel(source,linear_s,pixel.xy/p.size.xy,0);
 return v*smoothstep(p.settings.z,p.settings.z+0.01,dot(v.rgb,vec3f(0.2126,0.7152,0.0722)));
}
@fragment fn blur(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let uv=pixel.xy/p.size.xy;let sigma=f32(RADIUS)/3.0;
 var color=textureSampleLevel(source,linear_s,uv,0).rgb*(0.39894/sigma);
 for(var i=1u;i<RADIUS;i++){
  let x=f32(i);let weight=0.39894*exp(-0.5*x*x/(sigma*sigma))/sigma;
  let offset=p.size.zw/p.size.xy*x;
  color+=(textureSampleLevel(source,linear_s,uv+offset,0).rgb+textureSampleLevel(source,linear_s,uv-offset,0).rgb)*weight;
 }return vec4f(color,1);
}
fn factor(f:f32)->f32{return mix(f,1.2-f,p.settings.y);}
@fragment fn bloom_composite(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let uv=pixel.xy/p.size.xy;
 let color=textureSampleLevel(source,linear_s,uv,0)*factor(1.0)
 +textureSampleLevel(mip1,linear_s,uv,0)*factor(0.8)
 +textureSampleLevel(mip2,linear_s,uv,0)*factor(0.6)
 +textureSampleLevel(mip3,linear_s,uv,0)*factor(0.4)
 +textureSampleLevel(mip4,linear_s,uv,0)*factor(0.2);
 return color*p.settings.x;
}
