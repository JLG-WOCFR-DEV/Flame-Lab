// Visual RGB approximations of the violet-blue CH and blue-green C2 bands.
// Repartition the local emission before species colour, extinction or scattering.
@group(0) @binding(21) var velocity_deficit:texture_3d<f32>;

fn regime_source(chroma:vec3f, heat:f32, soot:f32, reaction:f32, emission:vec4f, gas:vec4f,
                 smoke:vec2f, blue_color:vec3f, deficit:f32)->vec3f {
    let thermal=chroma*(emission.x*pow(max(heat-emission.w,0.0),gas.x)
        *(smoke.x*soot*(1.0-smoke.y)+gas.y));
    let clear=1.0-smoothstep(0.0,gas.w,soot);
    let reference=thermal+blue_color*(gas.z*max(reaction,0.0)*clear);
    let air=1.0-smoothstep(0.0,1.0,deficit);
    let premixed=air*clear*smoothstep(0.0,0.5,reaction);
    let bands=mix(vec3f(0.07,0.09,1.0),vec3f(0.02,0.8,0.48),0.22*clear);
    let peak=max(reference.r,max(reference.g,reference.b));
    return mix(reference,mix(thermal,bands*peak,premixed),REGIME_STRENGTH);
}
