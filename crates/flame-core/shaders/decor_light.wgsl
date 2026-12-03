// C125 native. Each entry binds only its own inputs and at most two storage outputs.
// The render uniform is shared with the volume, including live look edits.
struct Look { prefix:array<vec4f,7>, emission:vec4f, gas:vec4f, smoke:vec4f }
struct Domain { origin_cell:vec4f, block:u32, gain:f32, pad:vec2u }
@group(0) @binding(0) var<uniform> look:Look;
@group(0) @binding(1) var<uniform> domain:Domain;
@group(0) @binding(2) var scalars:texture_3d<f32>;
@group(0) @binding(3) var solids:texture_3d<f32>;
@group(0) @binding(4) var lut:texture_2d<f32>;
@group(0) @binding(5) var linear_s:sampler;
@group(0) @binding(6) var output_a:texture_storage_3d<rgba16float,write>;
@group(0) @binding(7) var output_b:texture_storage_3d<rgba16float,write>;
@group(0) @binding(8) var emission:texture_3d<f32>;
@group(0) @binding(9) var power:texture_3d<f32>;
@group(0) @binding(10) var centres:texture_3d<f32>;
@group(0) @binding(11) var lights:texture_3d<f32>;
const LUMA=vec3f(0.2126,0.7152,0.0722);
fn coord(index:u32,d:vec3u)->vec3u {return vec3u(index%d.x,index/d.x%d.y,index/(d.x*d.y));}
fn count(d:vec3u)->u32 {return d.x*d.y*d.z;}

// C138 and C151 share the same LUT, escape probability and partial edge blocks.
struct FireBlock { rgb:vec3f, coverage:f32, optical_depth:f32 }
fn fire_block(c:vec3u)->FireBlock {
    let s=domain.block;
    let fine=textureDimensions(scalars);
    var total=0.0; var weighted=0.0; var sigma=0.0; var cover=0.0; var n=0.0;
    for(var i=0u;i<s*s*s;i++) {
        let p=c*s+coord(i,vec3u(s));
        if any(p>=fine) {continue;}
        let hs=textureLoad(scalars,p,0).yz;
        let solid=clamp(textureLoad(solids,p,0).r,0.0,1.0);
        let extinction=look.smoke.x*max(hs.y,0.0);
        if hs.x>look.emission.w {
            let e=look.emission.x*pow(hs.x-look.emission.w,look.gas.x)
                *(extinction*(1.0-look.smoke.y)+look.gas.y)*(1.0-solid);
            let u=clamp((look.emission.y+max(hs.x,0.0)*look.emission.z-800.0)/5700.0,0.0,1.0);
            total+=e; weighted+=e*u;
        }
        sigma+=extinction; cover+=solid; n+=1.0;
    }
    var rgb=vec3f(0);
    if total>0.0 {
        let tau=sigma/n*domain.origin_cell.w;
        let escape=select(1.0-tau*0.5,(1.0-exp(-tau))/max(tau,1e-3),tau>1e-3);
        rgb=min(vec3f(60000),textureSampleLevel(lut,linear_s,vec2f(weighted/total,0.5),0).rgb*(total/n*escape));
    }
    return FireBlock(rgb,cover/n,sigma/n*domain.origin_cell.w);
}

@compute @workgroup_size(64)
fn blocks(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(output_a);
    if id.x>=count(dims) {return;}
    let c=coord(id.x,dims);
    let fire=fire_block(c);
    textureStore(output_a,c,vec4f(fire.rgb,fire.coverage));
}

@compute @workgroup_size(64)
fn clusters(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(output_a);
    if id.x>=count(dims) {return;}
    let c=coord(id.x,dims);
    var sum=vec3f(0); var centre=vec3f(0); var brightness=0.0;
    for(var i=0u;i<64u;i++) {
        let local=coord(i,vec3u(4)); let p=c*4u+local;
        if any(p>=textureDimensions(emission)) {continue;}
        let rgb=textureLoad(emission,p,0).rgb;
        let l=dot(rgb,LUMA);
        sum+=rgb; centre+=(vec3f(local)+0.5)*0.25*l; brightness+=l;
    }
    textureStore(output_a,c,vec4f(sum,brightness)/64.0);
    textureStore(output_b,c,vec4f(select(vec3f(0.5),centre/max(brightness,1e-20),brightness>0.0),0));
}

@compute @workgroup_size(64)
fn rank_lights(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(power); let n=count(dims);
    if id.x>=n {return;}
    let own=textureLoad(power,coord(id.x,dims),0).a;
    var brightest=0.0;
    for(var i=0u;i<n;i++) {brightest=max(brightest,textureLoad(power,coord(i,dims),0).a);}
    let cutoff=max(1e-4,brightest*0.01);
    var rank=0u; var listed=0u;
    for(var i=0u;i<n;i++) {
        let l=textureLoad(power,coord(i,dims),0).a;
        if l>cutoff {
            listed++;
            if l>own || (l==own && i<id.x) {rank++;}
        }
    }
    if own>cutoff && rank<24u {textureStore(output_a,vec3u(rank+1u,0,0),vec4f(f32(id.x),0,0,0));}
    if id.x==0u {textureStore(output_a,vec3u(0),vec4f(f32(min(24u,listed)),brightest,0,0));}
}

fn visibility(receiver:vec3u,to:vec3f)->f32 {
    var cell=vec3i(receiver);
    let start_pos=vec3f(cell)+0.5;
    let source=clamp(vec3i(floor(to)),vec3i(0),vec3i(textureDimensions(emission))-1);
    let delta=to-start_pos;
    let moving=abs(delta)>vec3f(1e-6);
    let safe=select(vec3f(1),delta,moving);
    var next=select(vec3f(1e30),(vec3f(cell)+max(sign(delta),vec3f(0))-start_pos)/safe,moving);
    let span=select(vec3f(1e30),1.0/abs(safe),moving);
    let reach=abs(source-cell); let limit=reach.x+reach.y+reach.z+2;
    var v=1.0;
    for(var i=0;i<limit;i++) {
        if all(cell==source) {break;}
        v*=1.0-clamp(textureLoad(emission,cell,0).a*f32(domain.block),0.0,1.0);
        if v<0.004 {return 0.0;}
        let axis=select(select(2u,1u,next.y<=next.z),0u,next.x<=next.y && next.x<=next.z);
        if next[axis]>1.0 {break;}
        cell[axis]+=i32(sign(delta[axis])); next[axis]+=span[axis];
    }
    return v;
}

// Visibility is consumed once per pair. Fusing it with the gather avoids the
// 24-slice-per-layer visibility texture (up to 768 deep on a core WebGPU device).
@compute @workgroup_size(64)
fn receivers(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(output_a);
    if id.x>=count(dims) {return;}
    let c=coord(id.x,dims); let cell=domain.origin_cell.w;
    let listed=u32(textureLoad(lights,vec3u(0),0).r);
    var rgb=vec3f(0); var direction=vec3f(0); var lum=0.0; var distance=0.0;
    for(var slot=1u;slot<=listed;slot++) {
        let index=u32(textureLoad(lights,vec3u(slot,0,0),0).r);
        let cluster=coord(index,textureDimensions(power));
        let to=(vec3f(cluster)+textureLoad(centres,cluster,0).xyz)*4.0;
        let delta=to-(vec3f(c)+0.5); let len=length(delta);
        let reach=max(1.0,len); let far=max(12.0,reach);
        let v=visibility(c,to);
        let energy=textureLoad(power,cluster,0).rgb*64.0*cell;
        let seen=v/(reach*reach);
        let w=energy*(seen+0.2*(1.0-v)/(far*far));
        let l=dot(w,LUMA);
        rgb+=w; lum+=l; distance+=l*reach*cell;
        if len>1e-6 {direction+=dot(energy,LUMA)*seen*(delta/len);}
    }
    if lum>0.0 {direction/=lum; distance/=lum;}
    textureStore(output_a,c,vec4f(min(rgb,vec3f(60000)),distance));
    textureStore(output_b,c,vec4f(direction,0));
}
