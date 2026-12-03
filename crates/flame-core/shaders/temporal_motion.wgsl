// C66: reproject the volume AABB midpoint into the previous view.
struct Motion {
    inverse_clip: mat4x4f,
    previous_clip: mat4x4f,
    box_min: vec4f,
    box_size: vec4f,
}
@group(0) @binding(8) var<uniform> motion: Motion;

fn unproject(ndc: vec2f, depth: f32) -> vec3f {
    let clip = motion.inverse_clip * vec4f(ndc, depth, 1.0);
    return clip.xyz / select(clip.w, 1.0, abs(clip.w) < 1e-6);
}

@fragment fn temporal_motion(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let c = vec2i(pixel.xy);
    let current = textureLoad(source, c, 0);
    let uv = pixel.xy / p.size.xy;
    let ndc = vec2f(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y);
    let origin = unproject(ndc, 0.0);
    let delta = unproject(ndc, 1.0) - origin;
    let direction = delta / max(length(delta), 1e-6);
    let inv_direction = 1.0 / select(direction, vec3f(1e-6), abs(direction) < vec3f(1e-6));
    let t0 = (motion.box_min.xyz - origin) * inv_direction;
    let t1 = (motion.box_min.xyz + motion.box_size.xyz - origin) * inv_direction;
    let low = min(t0, t1);
    let high = max(t0, t1);
    let near = max(max(max(low.x, low.y), low.z), 0.0);
    let far = min(min(high.x, high.y), high.z);
    let centre_offset = motion.box_min.xyz + 0.5 * motion.box_size.xyz - origin;
    let fallback = max(dot(centre_offset, direction), 1e-3);
    let midpoint = select(fallback, 0.5 * (near + far), far > near);
    let clip = motion.previous_clip * vec4f(origin + midpoint * direction, 1.0);
    if !(clip.w > 1e-5) { return current; }
    let previous_ndc = clip.xy / clip.w;
    let previous_uv = vec2f(0.5 * previous_ndc.x + 0.5, 0.5 - 0.5 * previous_ndc.y);
    if !all(previous_uv >= vec2f(0.0)) || !all(previous_uv <= vec2f(1.0)) { return current; }

    let history = textureSampleLevel(previous, linear_s, previous_uv, 0.0);
    var low_sample = current;
    var high_sample = current;
    let last = vec2i(textureDimensions(source)) - 1;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let tap = textureLoad(source, clamp(c + vec2i(x, y), vec2i(0), last), 0);
            low_sample = min(low_sample, tap);
            high_sample = max(high_sample, tap);
        }
    }
    return mix(current, clamp(history, low_sample, high_sample), p.settings.x);
}
