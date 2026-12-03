@group(0) @binding(17) var lattice_low: texture_3d<f32>;
@group(0) @binding(18) var lattice_high: texture_3d<f32>;

fn quintic(t: vec3f) -> vec3f {
    return t*t*t*(t*(t*6.0-15.0)+10.0);
}
fn lattice_coord(uvw: vec3f, period: f32) -> vec3f {
    let x = fract(fract(uvw)-0.5/64.0)*period;
    let n = 64.0/period;
    let a = fract(x)*n;
    let f = mix(quintic(floor(a)/n), quintic((floor(a)+1.0)/n), fract(a));
    return (floor(x)+f+0.5)/period;
}
fn lattice_noise(uvw: vec3f) -> vec3f {
    let low = textureSampleLevel(lattice_low, repeat_s, lattice_coord(uvw,8.0),0).xyz;
    let high = textureSampleLevel(lattice_high, repeat_s, lattice_coord(uvw,16.0),0).xyz;
    return low*0.65+high*0.35-0.5;
}
fn detail_noise(position: vec3f) -> vec3f {
    if extra.clip.z < 0.0 { return vec3f(0); }
    let uvw = position*u.r3.x+vec3f(0,-u.clock.x*u.r3.y*u.r3.x,0);
    if extra.clip.z > 0.5 {
        let coord = uvw - u.wind.xyz*u.clock.x*u.r3.x;
        var value = lattice_noise(coord);
        if extra.clip.z > 1.5 {
            value += 0.38*lattice_noise(coord*2.13+vec3f(0.37,0.19,0.73));
        }
        return value;
    }
    return textureSampleLevel(noise,repeat_s,uvw,0).xyz-0.5;
}

// Native profile diffusion. CPU mirror: multiScatterTerm in flameShading.ts.
fn smoke_scatter_weight(light_t:f32, phase:f32, g:f32, cos_theta:f32)->f32 {
    let primary=light_t*phase;
    let gain=extra.clip.w;
    if gain<=0.0 { return primary; }
    let back_g=g*(-0.35);
    let back_phase=(1.0-back_g*back_g)/(pow(1.0+back_g*back_g-2.0*back_g*cos_theta,1.5)*12.566370614359172);
    return primary+gain*0.45*pow(max(light_t,0.0),0.35)*mix(phase,back_phase,0.32);
}
