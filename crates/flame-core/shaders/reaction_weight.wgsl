// Match the Metal publication of the spherical emitter in the TSL reaction.
fn reaction_weight(slot: u32, position: vec3f) -> f32 {
    let brush = u.brushes[slot * 5];
    if brush.z < 0.5 || brush.y >= 0.5 {
        return brush_weight(slot, position);
    }
    let sphere = u.brushes[slot * 5 + 1];
    let delta = position - sphere.xyz;
    let squared = dot(delta, delta);
    let distance = fma(squared, inverseSqrt(max(squared, 1.17549435e-38)), -sphere.w);
    let width = u.brushes[slot * 5 + 2].w;
    return 1.0 - smoothstep(-0.5 * width, 0.5 * width, distance);
}
