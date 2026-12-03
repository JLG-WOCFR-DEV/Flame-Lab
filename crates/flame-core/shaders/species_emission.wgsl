@group(0) @binding(20) var species:texture_3d<f32>;
// The unassigned fraction retains the local blackbody and blue emission.
fn species_emission(base:vec3f,w:vec4f)->vec3f {
    let peak=max(base.r,max(base.g,base.b));
    return base*max(0.0,1.0-dot(w,vec4f(1)))+peak*(w.rgb+vec3f(w.a));
}
fn species_source(chroma:vec3f, heat:f32, soot:f32, reaction:f32, emission:vec4f, gas:vec4f,
                  smoke:vec2f, blue_color:vec3f, w:vec4f)->vec3f {
    let intensity=emission.x*pow(max(heat-emission.w,0.0),gas.x)*(smoke.x*soot*(1.0-smoke.y)+gas.y);
    let blue=blue_color*(gas.z*max(reaction,0.0)*(1.0-smoothstep(0.0,gas.w,soot)));
    return species_emission(chroma*intensity+blue,w);
}
