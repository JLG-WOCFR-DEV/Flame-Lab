@group(0) @binding(0) var image: texture_2d<f32>;
@group(0) @binding(1) var linear_sampler: sampler;
struct VOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertex(@builtin(vertex_index) id: u32) -> VOut {
    let xy = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
    return VOut(vec4f(xy * 2.0 - 1.0, 0, 1), vec2f(xy.x, 1.0 - xy.y));
}
@fragment fn fragment(v: VOut) -> @location(0) vec4f {
    return textureSampleLevel(image, linear_sampler, v.uv, 0.0);
}
