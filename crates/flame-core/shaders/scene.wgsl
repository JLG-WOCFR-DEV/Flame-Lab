// Three r185 MeshStandardNodeMaterial: GGX + Lambert + DFG multiscatter.
// See THIRD_PARTY_NOTICES.md (MIT). Linear scene colour, no tone mapping here.
struct Frame {view:mat4x4f, projection:mat4x4f, eye:vec4f, key:vec4f, fire:vec4f,
    fire_color:vec4f, sky:vec4f, ground:vec4f, key_color:vec4f}
struct Material {color:vec4f, emissive:vec4f, params:vec4f}
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(1) var dfg_lut:texture_2d<f32>;
@group(0) @binding(2) var linear_s:sampler;
@group(1) @binding(0) var<uniform> material:Material;
struct Vertex { @location(0) position:vec3f, @location(1) normal:vec3f, @location(2) color:vec4f }
struct Fragment { @builtin(position) clip:vec4f, @location(0) position:vec3f, @location(1) normal:vec3f, @location(2) color:vec4f }
@vertex fn scene_vertex(v:Vertex)->Fragment {
    var out:Fragment;out.clip=frame.projection*frame.view*vec4f(v.position,1);out.position=v.position;
    out.normal=normalize((frame.view*vec4f(v.normal,0)).xyz);out.color=v.color;return out;
}
fn dfg(roughness:f32,cosine:f32)->vec2f {return textureSampleLevel(dfg_lut,linear_s,vec2f(roughness,cosine),0).rg;}
fn direct(base:vec3f,metal:f32,rough:f32,n:vec3f,v:vec3f,l:vec3f,light:vec3f)->vec3f {
    let half_sum=v+l;let h=half_sum/max(length(half_sum),1e-20);
    let nl=clamp(dot(n,l),0.0,1.0);let nv=clamp(dot(n,v),0.0,1.0);
    let nh=clamp(dot(n,h),0.0,1.0);let vh=clamp(dot(v,h),0.0,1.0);
    let alpha=rough*rough;let a2=alpha*alpha;
    let f0=mix(vec3f(0.04),base,metal);let f=exp2((-5.55473*vh-6.98316)*vh);
    let fresnel=f0*(1.0-f)+vec3f(f);
    let visibility=0.5/max(nl*sqrt(a2+(1.0-a2)*nv*nv)+nv*sqrt(a2+(1.0-a2)*nl*nl),1e-6);
    let denom=1.0-nh*nh*(1.0-a2);let distribution=a2/(denom*denom)*0.3183098861837907;
    let dv=dfg(rough,nv);let dl=dfg(rough,nl);let ev=1.0-dv.x-dv.y;let el=1.0-dl.x-dl.y;
    let avg=f0+(1.0-f0)*0.047619;
    let ms=(f0*dv.x+dv.y)*(f0*dl.x+dl.y)*avg/(1.0-ev*el*avg*avg+1e-6)*ev*el;
    return light*nl*(base*(1.0-metal)*0.3183098861837907+fresnel*visibility*distribution+ms);
}
@fragment fn scene_fragment(p:Fragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
    return shade_scene(p,front,material.color.rgb*p.color.rgb,material.emissive.rgb*p.color.a);
}
fn shade_scene(p:Fragment,front:bool,base:vec3f,emissive:vec3f)->vec4f {
    let normal_geometry=normalize(p.normal);
    let n=normal_geometry*select(-1.0,1.0,front);
    let dxy=max(abs(dpdx(normal_geometry)),abs(dpdy(normal_geometry)));
    let rough=min(1.0,max(material.params.x,0.0525)+max(dxy.x,max(dxy.y,dxy.z)));
    let metal=material.params.y;
    let delta=frame.eye.xyz-p.position;
    let v=normalize((frame.view*vec4f(delta,0)).xyz);
    let l=normalize((frame.view*vec4f(frame.key.xyz,0)).xyz);
    var color=direct(base,metal,rough,n,v,l,frame.key_color.rgb);
    let fire_delta=frame.fire.xyz-p.position;let distance2=dot(fire_delta,fire_delta);
    let fl=(frame.view*vec4f(fire_delta/max(sqrt(distance2),1e-20),0)).xyz;
    color+=direct(base,metal,rough,n,v,fl,frame.fire_color.rgb*frame.fire.w/max(distance2,0.01));
    let up=normalize((frame.view*vec4f(0,1,0,0)).xyz);
    let hemi=mix(frame.ground.rgb,frame.sky.rgb,dot(n,up)*0.5+0.5);
    // C55: colour alpha weights the glow (1 without vertex colours; authored props carry an ember mask).
    color+=hemi*base*(1.0-metal)*0.3183098861837907+emissive;
    return vec4f(color,1);
}
