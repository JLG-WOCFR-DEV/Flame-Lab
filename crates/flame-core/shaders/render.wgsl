// Visual rendering port of FlameVolumeRenderer.ts; CPU mirrors: render_cpu.
@group(0) @binding(1) var linear_s:sampler;
@group(0) @binding(2) var repeat_s:sampler;
@group(0) @binding(3) var scalars:texture_3d<f32>;
@group(0) @binding(4) var mask:texture_3d<f32>;
@group(0) @binding(5) var noise:texture_3d<f32>;
@group(0) @binding(6) var light:texture_3d<f32>;
@group(0) @binding(7) var occupancy:texture_3d<f32>;
@group(0) @binding(8) var lut:texture_2d<f32>;
@group(0) @binding(9) var out_light:texture_storage_3d<rgba16float,write>;
@group(0) @binding(10) var out_occupancy:texture_storage_3d<r32float,write>;
@group(0) @binding(11) var raw_occupancy:texture_3d<f32>;
@group(0) @binding(12) var volume:texture_2d<f32>;
struct Extra { options:vec4f, bloom:vec4f, clip:vec4f, look:vec4f, glow_tint:vec4f }
@group(0) @binding(13) var<uniform> extra:Extra;
@group(0) @binding(14) var scene_color:texture_2d<f32>;
@group(0) @binding(15) var bloom_color:texture_2d<f32>;
@group(0) @binding(16) var scene_depth:texture_depth_2d;
const LIGHT_STEPS:u32=16u;

fn safe_inverse(direction:vec3f)->vec3f {return 1.0/select(direction,vec3f(1e-6),abs(direction)<vec3f(1e-6));}
// look = (glow gain, radius in fine cells, enabled fade width, sharpen gain).
fn fade_face(distance:f32, width:f32, open:f32, face:vec3f) -> f32 {
    if open < 0.5 || distance >= width { return 1.0; }
    let solid = clamp(textureSampleLevel(mask,linear_s,face,0).r, 0.0, 1.0);
    return mix(smoothstep(0.0,width,distance), 1.0, solid);
}
fn edge_fade(v:vec3f) -> f32 {
    let dims = vec3f(D);
    let lo = v*dims;
    let hi = (1.0-v)*dims;
    let width = extra.look.z;
    if min(hi.y*0.5,min(min(lo.x,hi.x),min(lo.z,hi.z))) >= width { return 1.0; }
    let half_cell = 0.5/dims;
    return fade_face(hi.y,2.0*width,u.boundary.x,vec3f(v.x,1.0-half_cell.y,v.z))
         * fade_face(lo.x,width,u.boundary.y,vec3f(half_cell.x,v.yz))
         * fade_face(hi.x,width,u.boundary.y,vec3f(1.0-half_cell.x,v.yz))
         * fade_face(lo.z,width,u.boundary.y,vec3f(v.xy,half_cell.z))
         * fade_face(hi.z,width,u.boundary.y,vec3f(v.xy,1.0-half_cell.z));
}
// A whole fine cell in a 2³ block occludes the gather. Exclude only the receiver block.
fn local_glow(v:vec3f) -> f32 {
    let dims = vec3f(D);
    var soot = 0.0;
    for (var i=0u; i<8u; i++) {
        let corner = vec3f(vec3u(i&1u,(i>>1u)&1u,i>>2u))*2.0-1.0;
        soot = max(soot, textureSampleLevel(scalars,linear_s,v+corner/dims,0).z);
    }
    if soot*u.clock.z*u.r2.x <= 0.001 { return 0.0; }
    let origin = v*dims;
    let own = floor(origin*0.5);
    var glow = 0.0;
    for (var i=0u; i<14u; i++) {
        var dir = vec3f(0.0);
        var first = 0.5;
        var weight = 1.0/30.0;
        if i<6u {
            dir[i/2u] = select(-1.0,1.0,(i&1u)==1u);
        } else {
            let k = i-6u;
            dir = (vec3f(vec3u(k&1u,(k>>1u)&1u,k>>2u))*2.0-1.0)/sqrt(3.0);
            first = 0.25;
            weight = 3.0/80.0;
        }
        let offset = dir*extra.look.y;
        var previous = 0.0;
        var visibility = 1.0;
        for (var shell=0; shell<2; shell++) {
            let fraction = first+0.5*f32(shell);
            let span = fraction-previous;
            let reads = i32(floor(extra.look.y*span*0.5))+1;
            for (var j=1; j<=reads; j++) {
                let block = floor((origin+offset*(previous+span*f32(j)/f32(reads)))*0.5);
                if any(block != own) {
                    let solid = textureSampleLevel(mask,linear_s,(block*2.0+1.0)/dims,0).r;
                    visibility *= 1.0-clamp(solid*8.0,0.0,1.0);
                }
            }
            let at = (origin+offset*fraction)/dims;
            if all(at>=vec3f(0)) && all(at<=vec3f(1)) {
                let s = textureSampleLevel(scalars,linear_s,at,0);
                let emission = u.r0.x*pow(max(s.y-u.r0.w,0.0),u.r1.x)
                    *(u.r2.x*max(s.z,0.0)*(1.0-u.r2.y)+u.r1.y);
                glow += emission*visibility*weight;
            }
            previous = fraction;
        }
    }
    return min(glow,60000.0);
}
fn sharpen(fine:vec2f, low:vec2f) -> vec2f {
    let x = max(fine,vec2f(0));
    return x+clamp(extra.look.w*(x-max(low,vec2f(0))),-x,0.5*x);
}
@compute @workgroup_size(64) fn light_volume(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=LIGHT_COUNT{return;}let q=coord(invocation_index(id),(D+1)/2);let v=(vec3f(q)+0.5)/vec3f((D+1)/2);let p=world(v);
 let t0=(ORIGIN-p)*safe_inverse(u.light_dir.xyz);let t1=(ORIGIN+SIZE-p)*safe_inverse(u.light_dir.xyz);let far=max(t0,t1);
 let ds=max(0.0,min(far.x,min(far.y,far.z)))/f32(LIGHT_STEPS);var depth=0.0;
 for(var i=0;i<i32(LIGHT_STEPS);i++) {let at=(p+u.light_dir.xyz*ds*(f32(i)+0.5)-ORIGIN)/SIZE;
   var soot = textureSampleLevel(scalars,linear_s,at,0).z;
   if extra.look.z>0.0 { soot *= edge_fade(at); }
   depth+=(soot*u.r2.x+textureSampleLevel(mask,linear_s,at,0).r*60.0)*ds;
 }
 var glow = 0.0;
 var low = vec2f(0,1); // historical unused channels with C76 off
 if extra.look.x>0.0 { glow = local_glow(v); }
 if extra.look.w>0.0 { low = textureSampleLevel(scalars,linear_s,v,0).yz; }
 textureStore(out_light,q,vec4f(exp(-depth),glow,low));
}
@compute @workgroup_size(64) fn occupancy_reduce(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=OCCUPANCY_COUNT{return;}let q=coord(invocation_index(id),CD);var occupied=0.0;
 for(var i=0u;i<64u;i++) {let at=min(q*4+vec3i(vec3u(i%4u,(i/4u)%4u,i/16u)),D-1);let s=textureLoad(scalars,at,0);let solid=textureLoad(mask,at,0).r;
 let boost=select(1.0,1.5,extra.look.w>0.0);
 if max(s.z,0.0)*boost*u.r2.x*u.clock.z>1e-4 || s.y*boost>u.r0.w || max(s.w,0.0)*u.r1.z>1e-4 || solid>0.0 {occupied=1.0;}}
 textureStore(out_occupancy,q,vec4f(occupied,0,0,0));
}
@compute @workgroup_size(64) fn occupancy_dilate(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=OCCUPANCY_COUNT{return;}let q=coord(invocation_index(id),CD);var occupied=0.0;
 for(var z=-1;z<=1;z++){for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
 occupied=max(occupied,textureLoad(raw_occupancy,clamp(q+vec3i(x,y,z),vec3i(0),CD-1),0).r);
 }}}textureStore(out_occupancy,q,vec4f(occupied,0,0,0));
}
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 let p=vec2f(f32((i<<1u)&2u),f32(i&2u));return vec4f(p*2.0-1.0,0,1);
}
@fragment fn raymarch(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let xy=vec2f(pixel.x/u.viewport.x*2.0-1.0,1.0-pixel.y/u.viewport.y*2.0);
 let direction=normalize(u.forward.xyz+xy.x*u.right.xyz+(xy.y-2.0*extra.options.z)*u.up.xyz);
 let origin=u.eye.xyz;let inv=safe_inverse(direction);let t0=(ORIGIN-origin)*inv;let t1=(ORIGIN+SIZE-origin)*inv;
 let near=min(t0,t1);let far=max(t0,t1);let tn=max(0.0,max(near.x,max(near.y,near.z)));let tb=min(far.x,min(far.y,far.z));
 if tb<=tn {return vec4f(0);} // C51: box missed, no depth read (tf<=tb gave the same zero).
 let depth_size=textureDimensions(scene_depth);
 let depth_at=clamp(vec2i(pixel.xy/u.viewport.xy*vec2f(depth_size)),vec2i(0),vec2i(depth_size)-1);
 let depth=textureLoad(scene_depth,depth_at,0);
 let scene_distance=extra.clip.x*extra.clip.y/(extra.clip.y-depth*(extra.clip.y-extra.clip.x));
 let tf=min(tb,scene_distance/max(dot(direction,u.forward.xyz),1e-4));
 if tf<=tn {return vec4f(0);}
 let steps=i32(u.r3.z);let ds=max(tf-tn,0.0)/f32(steps);
 let screen=vec2f(pixel.x,pixel.y)+vec2f(u.clock.w*5.588238,u.clock.w*3.1416);
 let jitter=fract(52.9829189*fract(dot(screen,vec2f(0.06711056,0.00583715))));
 var t=tn+ds*jitter;var radiance=vec3f(0);var transmission=1.0;
 let g=u.r2.z;let cos_theta=dot(direction,u.light_dir.xyz);
 let phase=(1.0-g*g)/(4.0*3.141592653589793*pow(1.0+g*g-2.0*g*cos_theta,1.5));
 let coarse_size=4.0*u.clock.z;let coarse_dir=direction/coarse_size;var sample_index=0;
 for(var iter=0;iter<steps+CD.x+CD.y+CD.z;iter++) {
   if sample_index>=steps {break;}
   let position=origin+direction*t;let coarse_pos=(position-ORIGIN)/coarse_size;let cell=clamp(vec3i(floor(coarse_pos)),vec3i(0),CD-1);
   if extra.options.y>0.5 && textureLoad(occupancy,cell,0).r<0.5 {
     let boundary=floor(coarse_pos)+select(vec3f(0),vec3f(1),coarse_dir>vec3f(0));
     let parallel=abs(coarse_dir)<vec3f(1e-8);let safe=select(coarse_dir,vec3f(1),parallel);
     let distances=select((boundary-coarse_pos)/safe,vec3f(1e30),parallel);
     let distance=max(0.0,min(distances.x,min(distances.y,distances.z)));
     let count=max(1,i32(ceil((distance+1e-5*coarse_size)/max(ds,1e-12))));
     t+=f32(count)*ds;sample_index+=count;continue;
   }
   let v=(position-ORIGIN)/SIZE;
   let detail=textureSampleLevel(noise,repeat_s,position*u.r3.x+vec3f(0,-u.clock.x*u.r3.y*u.r3.x,0),0).xyz-0.5;
   let warped=v+detail*(u.clock.z/SIZE)*u.r2.w;
   let s=textureSampleLevel(scalars,linear_s,warped,0);
   if textureSampleLevel(mask,linear_s,v,0).r>0.5 {break;}
   var hs=s.yz;
   if extra.look.w>0.0 { hs=sharpen(hs,textureSampleLevel(light,linear_s,warped,0).ba); }
   let heat=hs.x;let soot=max(hs.y,0.0);let reaction=max(s.w,0.0);
   let uv=clamp((u.r0.y+max(heat,0.0)*u.r0.z-800.0)/5700.0,0.0,1.0);
   let chroma=textureSampleLevel(lut,linear_s,vec2f(uv,0.5),0).rgb;
   var sigma=u.r2.x*soot;let rad_b=u.r0.x*pow(max(heat-u.r0.w,0.0),u.r1.x);
   let intensity=rad_b*(sigma*(1.0-u.r2.y)+u.r1.y);
   let blue=u.blue_color.xyz*(u.r1.z*reaction*(1.0-smoothstep(0.0,u.r1.w,soot)));
   let illumination=textureSampleLevel(light,linear_s,v,0);
   let lt=illumination.r;
   let scatter=(u.light_color.xyz*(lt*phase)+u.ambient.xyz)*(sigma*u.r2.y);
   var source=chroma*intensity+blue+scatter;
   if extra.look.x>0.0 {
       let cool=1.0-smoothstep(u.r0.w,u.r0.w+0.5,heat);
       source+=extra.glow_tint.rgb*(extra.look.x*illumination.g*sigma*u.r2.y*cool);
   }
   if extra.look.z>0.0 {
       let fade=edge_fade(v);
       source*=fade;
       sigma*=fade;
   }
   let step_t=exp(-sigma*ds);
   var weight=ds;if sigma>1e-4 {weight=(1.0-step_t)/sigma;}
   radiance+=source*weight*transmission;transmission*=step_t;t+=ds;sample_index++;
   if transmission<0.01 {break;}
 }return vec4f(radiance,1.0-transmission);
}
fn aces(color:vec3f)->vec3f {
 let input=mat3x3f(vec3f(0.59719,0.07600,0.02840),vec3f(0.35458,0.90834,0.13383),vec3f(0.04823,0.01566,0.83777));
 let output=mat3x3f(vec3f(1.60475,-0.10208,-0.00327),vec3f(-0.53108,1.10813,-0.07276),vec3f(-0.07367,-0.00605,1.07602));
 let v=input*(color/0.6);let a=v*(v+0.0245786)-0.000090537;let b=v*(v+0.4329510)*0.983729+0.238081;
 return clamp(output*(a/b),vec3f(0),vec3f(1));
}
fn hdr_extend(linear_in:vec3f,sdr_linear:vec3f,headroom:f32)->vec3f {
 let luma=dot(max(linear_in,vec3f(0.0)),vec3f(0.2126,0.7152,0.0722));
 if headroom<=1.0 || luma<=1.0 { return sdr_linear; }
 let u=clamp(log2(luma)/4.0,0.0,1.0);
 let gain=1.0+(headroom-1.0)*smoothstep(0.0,1.0,u);
 return min(sdr_linear*gain,vec3f(headroom));
}
@fragment fn composite(@builtin(position) pixel:vec4f)->@location(0) vec4f {
 let v=textureSampleLevel(volume,linear_s,pixel.xy/u.viewport.zw,0);
 let uv=pixel.xy/u.viewport.zw;
 let background=textureSampleLevel(scene_color,linear_s,uv,0).rgb;
 let bloom=textureSampleLevel(bloom_color,linear_s,uv,0).rgb;
 let linear_in=v.rgb+background*(1.0-v.a)+bloom;
 let color=hdr_extend(linear_in,aces(linear_in),extra.bloom.w);
 let cpos=max(color,vec3f(0.0));
 let srgb=select(1.055*pow(cpos,vec3f(1.0/2.4))-0.055,cpos*12.92,cpos<=vec3f(0.0031308));
 return vec4f(select(color,srgb,extra.options.w>0.5),1);
}
