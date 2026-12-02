// C77 on Bois. One invocation exclusively owns its slot, including birth and death.
struct Ember { pos: vec4f, motion: vec4f }
struct Source { a: vec4f, b: vec4f, info: vec4f }
struct Domain { low: vec4f, size: vec4f, sources: array<Source,8>, traits:vec4f, motion:vec4f, wood_offset:vec4f, wood_dims:vec4f }
struct View { vp: mat4x4f, eye: vec4f, forward: vec4f, right: vec4f, up: vec4f, clip: vec4f }
@group(0) @binding(0) var<uniform> domain: Domain;
@group(0) @binding(1) var<uniform> clock: vec4u; // step, start, count, capacity
@group(0) @binding(2) var<storage, read_write> state: array<Ember>;
@group(0) @binding(3) var gas: texture_3d<f32>;
@group(0) @binding(4) var scalars: texture_3d<f32>;
@group(0) @binding(5) var solid: texture_3d<f32>;
@group(0) @binding(6) var noise: texture_3d<f32>;
@group(0) @binding(7) var linear_s: sampler;
@group(0) @binding(8) var repeat_s: sampler;
@group(0) @binding(9) var<storage,read> particles: array<Ember>;
@group(0) @binding(10) var<uniform> view: View;
@group(0) @binding(11) var lut: texture_2d<f32>;
@group(0) @binding(12) var scene_depth: texture_depth_2d;
@group(0) @binding(14) var<storage,read> wood: array<vec4f>;
@group(0) @binding(13) var resolved: texture_2d<f32>;

fn pcg(v:u32)->u32 {
    let s=v*747796405u+2891336453u;
    let word=((s>>((s>>28u)+4u))^s)*277803737u;
    return (word>>22u)^word;
}
fn draw_random(seed:ptr<function,u32>)->f32 {
    *seed=pcg(*seed);
    return min(f32(*seed)*2.3283064365386963e-10,0.9999999403953552);
}
fn traits(slot:u32)->vec4f {
    var seed=pcg(slot+0x5bd1e995u);
    let a=draw_random(&seed); let b=draw_random(&seed);
    let c=draw_random(&seed); let phase=draw_random(&seed);
    return vec4f(domain.traits.x+domain.traits.y*a*a,domain.traits.z*(0.5+b),domain.traits.w*(0.45+1.1*c*c*c),phase);
}
fn direction(r0:f32,r1:f32,lift:f32)->vec3f {
    let y=2.0*r0-1.0; let ring=sqrt(max(0.0,1.0-y*y)); let angle=r1*6.28318530718;
    let d=vec3f(ring*cos(angle),y+lift,ring*sin(angle)); return d/max(length(d),1e-6);
}
fn uvw(p:vec3f)->vec3f { return (p-domain.low.xyz)/domain.size.xyz; }
fn outside(p:vec3f)->f32 {
    let high=p-domain.low.xyz-domain.size.xyz; let low=domain.low.xyz-p;
    return length(max(vec3f(max(high.x,low.x),high.y,max(high.z,low.z)),vec3f(0)));
}
fn blocked(p:vec3f)->bool {return outside(p)==0.0 && textureSampleLevel(solid,linear_s,uvw(p),0).r>0.5;}
fn dead()->Ember {return Ember(vec4f(0,0,0,-1),vec4f(0));}
fn birth(slot:u32)->Ember {
    let count=u32(domain.low.w);
    if count==0u {return dead();}
    var seed=pcg(slot+pcg(clock.x));
    _=draw_random(&seed); // wood selector, reserved for C141
    for(var attempt=0;attempt<8;attempt++) {
        let r0=draw_random(&seed); let r1=draw_random(&seed); let r2=draw_random(&seed);
        let r3=draw_random(&seed); let r4=draw_random(&seed); let accept=draw_random(&seed);
        var index=0u;
        while index+1u<count && r0>=domain.sources[index].info.x { index++; }
        let s=domain.sources[index];
        var p=mix(s.a.xyz,s.b.xyz,r1)+direction(r2,r3,0.35)*max(0.0,s.a.w+s.info.y*(2.0*r4-1.0));
        if s.b.w>1.5 {
            p=s.a.xyz+vec3f((2.0*r1-1.0)*s.b.x,r4*(s.b.y+s.a.w+s.info.y),(2.0*r2-1.0)*s.b.z);
        }
        let uv=uvw(p);
        if all(uv>vec3f(0)) && all(uv<vec3f(1)) && !blocked(p)
            && accept<smoothstep(0.3,2.0,textureSampleLevel(scalars,linear_s,uv,0).w) {
            let v=textureSampleLevel(gas,linear_s,uv,0).xyz*0.6+direction(r3,r1,0.8)*(domain.motion.x*(0.4+r0));
            return Ember(vec4f(p,0),vec4f(v,1350.0+400.0*r4));
        }
    }
    return dead();
}
fn cabin_birth(slot:u32)->Ember {
    var seed=pcg(slot+pcg(clock.x));
    if draw_random(&seed)>=0.85 {return birth(slot);}
    let dims=textureDimensions(scalars);
    let box=vec3u(domain.wood_dims.xyz);
    if any(box==vec3u(0)){return dead();}
    for(var attempt=0;attempt<8;attempt++){
        let r0=draw_random(&seed);let r1=draw_random(&seed);let r2=draw_random(&seed);
        let r3=draw_random(&seed);let r4=draw_random(&seed);_=draw_random(&seed);
        let c=vec3u(domain.wood_offset.xyz)+min(vec3u(vec3f(r0,r1,r2)*vec3f(box)),box-1u);
        let h=domain.size.w;
        let p=domain.low.xyz+(vec3f(c)+0.5)*h+direction(r3,r4,0.5)*(1.6*h);
        let uv=uvw(p);
        if wood[c.x+dims.x*(c.y+dims.y*c.z)].z>0.001 && textureSampleLevel(scalars,linear_s,uv,0).y>0.3
            && all(uv>vec3f(0)) && all(uv<vec3f(1)) && !blocked(p) {
            let v=textureSampleLevel(gas,linear_s,uv,0).xyz*0.6+direction(r3,r1,0.8)*(domain.motion.x*(0.4+r0));
            return Ember(vec4f(p,0),vec4f(v,1350.0+400.0*r4));
        }
    }
    return dead();
}
fn advance(e:Ember,slot:u32)->Ember {
    if e.pos.w<0.0 {return dead();}
    let dt=1.0/60.0; let t=traits(slot); let p=e.pos.xyz;
    let weight=exp(-outside(p)/0.6);
    let target_v=textureSampleLevel(gas,linear_s,uvw(p),0).xyz*weight-vec3f(0,t.y,0);
    let flutter=textureSampleLevel(noise,repeat_s,p*1.7+t.w,0).xyz-0.5;
    var velocity=mix(e.motion.xyz,target_v,1.0-exp(-7.0*dt))+flutter*(13.0*dt);
    velocity*=min(1.0,12.0/max(length(velocity),1e-6));
    var next=p+velocity*dt;
    if next.y<domain.low.y {next.y=domain.low.y; velocity=vec3f(0);}
    if blocked(next) {
        if blocked(p) {return dead();}
        next=p; velocity=vec3f(0);
    }
    let heat=textureSampleLevel(scalars,linear_s,uvw(next),0).y*weight;
    let shelter=1.0-0.85*smoothstep(0.2,1.0,heat);
    let temperature=mix(e.motion.w,450.0,1.0-exp(-domain.motion.y*dt*shelter));
    let age=e.pos.w+dt;
    if age>=t.x || temperature<=800.0 {return dead();}
    return Ember(vec4f(next,age),vec4f(velocity,temperature));
}
@compute @workgroup_size(64)
fn ember_step(@builtin(global_invocation_id) id:vec3u) {
    let slot=id.x;
    if (slot+clock.w-clock.y)%clock.w<clock.z {state[slot]=birth(slot);}
    else {state[slot]=advance(state[slot],slot);}
}
@compute @workgroup_size(64)
fn cabin_ember_step(@builtin(global_invocation_id) id:vec3u) {
    let slot=id.x;
    if (slot+clock.w-clock.y)%clock.w<clock.z {state[slot]=cabin_birth(slot);}
    else {state[slot]=advance(state[slot],slot);}
}
fn transmission(p:vec3f)->f32 {
    let delta=p-view.eye.xyz; let distance=max(length(delta),1e-6);
    let dir=delta/distance; let inv=1.0/select(dir,vec3f(1e-6),abs(dir)<vec3f(1e-6));
    let a=(domain.low.xyz-view.eye.xyz)*inv;
    let b=(domain.low.xyz+domain.size.xyz-view.eye.xyz)*inv;
    let entry=min(a,b); let exit=max(a,b);
    let near=max(0.0,max(entry.x,max(entry.y,entry.z)));
    let far=min(distance,min(exit.x,min(exit.y,exit.z)));
    let ds=max(0.0,far-near)/16.0;
    var tau=0.0;
    for(var i=0;i<16;i++) {
        let at=view.eye.xyz+dir*(near+ds*(f32(i)+0.5));
        tau+=max(0.0,textureSampleLevel(scalars,linear_s,uvw(at),0).z)*ds;
    }
    return exp(-tau*view.eye.w);
}
struct Sprite {
    @builtin(position) clip:vec4f, @location(0) color:vec3f,
    @location(1) corner:vec2f, @location(2) shape:vec3f
}
@vertex fn sprite(@builtin(vertex_index) vertex:u32,@builtin(instance_index) slot:u32)->Sprite {
    let e=particles[slot]; var out:Sprite;
    out.clip=vec4f(2,2,2,1);
    if e.pos.w<0.0 || e.motion.w<=800.0 {return out;}
    let t=traits(slot); let rel=e.pos.xyz-view.eye.xyz;
    let z=dot(rel,view.forward.xyz); if z<=0.0 {return out;}
    let xy=vec2f(dot(rel,view.right.xyz),dot(rel,view.up.xyz));
    let m=e.motion.xyz/150.0;
    let drift=vec2f(dot(m,view.right.xyz),dot(m,view.up.xyz))-xy*dot(m,view.forward.xyz)/max(z,1e-4);
    let streak=length(drift);
    let axis=select(vec2f(0,1),drift/max(1e-6,streak),streak>1e-6);
    let half_w=max(t.z,1.1*z*view.clip.z); let along=half_w+streak*0.5;
    let corners=array(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
    out.corner=corners[vertex];
    let offset=axis*out.corner.y*along+vec2f(axis.y,-axis.x)*out.corner.x*half_w;
    out.clip=view.vp*vec4f(e.pos.xyz+view.right.xyz*offset.x+view.up.xyz*offset.y,1);
    let heat=max(0.0,(e.motion.w-800.0)/950.0);
    let fade=smoothstep(0.0,0.06,e.pos.w)*(1.0-smoothstep(t.x*0.65,t.x,e.pos.w));
    let twinkle=0.8+0.2*sin(e.pos.w*(9.0+t.w*14.0)+t.w*40.0);
    let energy=(t.z/half_w)*(t.z/half_w)*max(0.35,half_w/along);
    let idx=i32(floor(clamp((e.motion.w-800.0)/5700.0,0.0,1.0)*255.0+0.5));
    out.color=textureLoad(lut,vec2i(idx,0),0).rgb*(domain.motion.z*pow(heat,2.2)*fade*twinkle*energy*transmission(e.pos.xyz));
    out.shape=vec3f(along/half_w,z,half_w);
    return out;
}
@fragment fn spark(v:Sprite)->@location(0) vec4f {
    let ratio=v.shape.x; let y=v.corner.y*ratio;
    let rest=y-clamp(y,1.0-ratio,ratio-1.0);
    let profile=max(0.0,1.0-v.corner.x*v.corner.x-rest*rest);
    let dim=textureDimensions(scene_depth);
    let uv=v.clip.xy/vec2f(view.right.w,view.up.w);
    let depth=textureLoad(scene_depth,min(vec2i(uv*vec2f(dim)),vec2i(dim)-1),0);
    let z=view.clip.x*view.clip.y/(view.clip.y-depth*(view.clip.y-view.clip.x));
    let visible=clamp((z-v.shape.y)/(2.0*v.shape.z)+0.5,0.0,1.0);
    return vec4f(v.color*(profile*profile*visible),0);
}
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.0-1.0,0,1);
}
@fragment fn copy_resolved(@builtin(position) p:vec4f)->@location(0) vec4f {
    return textureSampleLevel(resolved,linear_s,p.xy/vec2f(view.right.w,view.up.w),0);
}
