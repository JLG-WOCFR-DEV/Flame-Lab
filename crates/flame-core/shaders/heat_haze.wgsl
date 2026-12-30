// C126. This native-only module extends the ordinary renderer's coordinate,
// colour and depth conventions. All sampled textures are read-only.
@group(0) @binding(17) var deviation_field: texture_2d<f32>;
@group(0) @binding(18) var<uniform> haze_gain: f32;

fn view_depth(uv: vec2f) -> f32 {
    let size = vec2i(textureDimensions(scene_depth));
    let coord = clamp(vec2i(uv * vec2f(size)), vec2i(0), size - 1);
    let z = textureLoad(scene_depth, coord, 0);
    return extra.clip.x * extra.clip.y / (extra.clip.y - z * (extra.clip.y - extra.clip.x));
}

fn refractive_contrast(uvw_heat: vec3f) -> f32 {
    let heat = max(0.0, textureSampleLevel(scalars, linear_s, uvw_heat, 0).g);
    return heat / (heat + 0.293);
}

@fragment fn heat_deviation(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let size = max(floor(u.viewport.zw / 4.0), vec2f(1));
    let uv = pixel.xy / size;
    let direction = normalize(u.forward.xyz + (2.0 * uv.x - 1.0) * u.right.xyz
        + (1.0 - 2.0 * uv.y - 2.0 * extra.options.z) * u.up.xyz);
    let cosine = dot(direction, u.forward.xyz);
    let scene_t = view_depth(uv) / max(cosine, 1e-4);
    let inv = safe_inverse(direction);
    let first = (ORIGIN - u.eye.xyz) * inv;
    let last = (ORIGIN + SIZE - u.eye.xyz) * inv;
    let lo = min(first, last);
    let hi = max(first, last);
    let entry = max(0.0, max(lo.x, max(lo.y, lo.z)));
    let exit_t = min(scene_t, min(hi.x, min(hi.y, hi.z)));
    if exit_t <= entry { return vec4f(0); }
    let ds = (exit_t - entry) / 24.0;
    let reach = 1.5 * u.clock.z;
    let right = normalize(u.right.xyz) * reach / SIZE;
    let up = normalize(u.up.xyz) * reach / SIZE;
    var sum = vec4f(0);
    for (var i = 0; i < 24; i++) {
        let t = entry + (f32(i) + 0.5) * ds;
        let p = (u.eye.xyz + direction * t - ORIGIN) / SIZE;
        let g = vec2f(refractive_contrast(p + right) - refractive_contrast(p - right),
                      refractive_contrast(p + up) - refractive_contrast(p - up)) / (2.0 * reach);
        let w = ds * clamp((scene_t - t) / (6.0 * u.clock.z), 0.0, 1.0);
        let magnitude = length(g) * w;
        sum += vec4f(g * w, magnitude * t * cosine, magnitude);
    }
    return sum;
}

fn haze_lookup(uv: vec2f) -> vec2f {
    let field = textureSampleLevel(deviation_field, linear_s, uv, 0);
    let projection = 1.0 / vec2f(length(u.right.xyz), length(u.up.xyz));
    let raw = field.rg * projection * vec2f(-0.5, 0.5) * 2.9e-4 * haze_gain;
    let extent = length(vec2f(raw.x * projection.y / projection.x, raw.y));
    let edge = min(uv, 1.0 - uv);
    let offset = raw * min(1.0, 0.006 / max(extent, 1e-9)) * smoothstep(0.0, 0.05, min(edge.x, edge.y));
    let mean_depth = field.b / max(field.a, 1e-6);
    let contact = 6.0 * u.clock.z;
    let own = clamp((view_depth(uv) - mean_depth) / contact + 1.0, 0.0, 1.0);
    let landed = clamp((view_depth(uv + offset * own) - mean_depth) / contact + 1.0, 0.0, 1.0);
    return uv + offset * own * landed;
}

@fragment fn hazed_composite(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let uv = pixel.xy / u.viewport.zw;
    let lookup = haze_lookup(uv);
    let v = textureSampleLevel(volume, linear_s, lookup, 0);
    let background = textureSampleLevel(scene_color, linear_s, lookup, 0).rgb;
    let bloom = textureSampleLevel(bloom_color, linear_s, uv, 0).rgb;
    let linear_in = v.rgb + background * (1.0 - v.a) + bloom;
    let color = hdr_extend(linear_in, aces(linear_in), extra.bloom.w);
    let cpos = max(color, vec3f(0.0));
    let srgb = select(1.055 * pow(cpos, vec3f(1.0 / 2.4)) - 0.055, cpos * 12.92, cpos <= vec3f(0.0031308));
    return vec4f(select(color, srgb, extra.options.w > 0.5), 1);
}
