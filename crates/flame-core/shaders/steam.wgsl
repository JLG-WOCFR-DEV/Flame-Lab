struct Puff { center_size:vec4f, appearance:vec4f }
struct View { vp:mat4x4f, right:vec4f, up:vec4f, puffs:array<Puff,120> }
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var scene_depth:texture_depth_2d;
struct Vertex { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) opacity:f32, @location(2) bead:vec4f }
@vertex fn sprite(@builtin(vertex_index) vertex:u32,@builtin(instance_index) index:u32)->Vertex {
 let corner=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[vertex%6u];
 let p=view.puffs[index]; let c=cos(p.appearance.y);let s=sin(p.appearance.y);
 if p.appearance.w>0.5 {
   let face=vertex/6u;
   let uv=(vec2f(f32(face%8u),f32(face/8u))+corner*0.5+0.5)/vec2f(8,5);
   let a=uv.x*6.2831853;let b=uv.y*3.14159265;
   let n=vec3f(-cos(a)*sin(b),cos(b),sin(a)*sin(b));
   let radii=vec3f(p.appearance.z,0.0035,0.004);
   let local=n*radii*p.center_size.w;
   let rot=mat2x2f(c,s,-s,c);
   let world=p.center_size.xyz+vec3f(rot*local.xy,local.z);
   let normal=normalize(n/radii);
   return Vertex(view.vp*vec4f(world,1),vec2f(0),p.appearance.x,vec4f(rot*normal.xy,normal.z,1));
 }
 let offset=mat2x2f(c,s,-s,c)*corner*p.center_size.w*0.5;
 let world=p.center_size.xyz+offset.x*view.right.xyz+offset.y*view.up.xyz;
 return Vertex(view.vp*vec4f(world,1),corner*vec2f(32,-32)+32,p.appearance.x,vec4f(0));
}
@fragment fn cloud(v:Vertex)->@location(0) vec4f {
 let size=textureDimensions(scene_depth);
 let uv=v.clip.xy/vec2f(view.right.w,view.up.w);
 let depth=textureLoad(scene_depth,min(vec2i(uv*vec2f(size)),vec2i(size)-1),0);
 if v.clip.z>depth {discard;}
 if v.bead.w>0.5 {
   let n=normalize(v.bead.xyz);
   let diffuse=max(0.0,dot(n,normalize(vec3f(0.4,1,0.6))));
   return vec4f((vec3f(70,91,100)+diffuse*vec3f(102,111,114))/255.0,v.opacity);
 }
 var alpha=0.0;
 var rgb=vec3f(0);
 for(var i=0u;i<9u;i++) {
   let phase=f32(i)*2.4;
   let d=clamp(distance(v.uv,vec2f(32+sin(phase)*12,32+cos(phase)*10))/19,0.0,1.0);
   let a=(1.0-d)*0.52;
   let color=mix(vec3f(235,239,241),vec3f(220,228,232),d)/255.0;
   rgb=rgb*(1-a)+color*a;alpha=alpha*(1-a)+a;
 }
 return vec4f(rgb/max(alpha,1e-6),alpha*v.opacity);
}
