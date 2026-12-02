// The solver keeps one FP16-rounded temperature per cell in its linear buffer.
@group(0) @binding(0) var<storage, read> heat: array<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var linear_filter: sampler;

@compute @workgroup_size(8, 8)
fn publish(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(dst);
    if all(id.xy < size) {
        textureStore(dst, id.xy, vec4f(heat[id.y * size.x + id.x], 0, 0, 1));
    }
}

// Three renders each mip from the preceding level at the new texel centres.
@compute @workgroup_size(8, 8)
fn reduce(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(dst);
    if all(id.xy < size) {
        let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
        textureStore(dst, id.xy, textureSampleLevel(src, linear_filter, uv, 0));
    }
}
