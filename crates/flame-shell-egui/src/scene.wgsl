// C39 synthetic visual workload. No Flame Core / C38 code or physical model.
struct Params { time: f32, yaw: f32, pitch: f32, distance: f32,
    steps: f32, exposure: f32, recipe: f32, aspect: f32 }
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var field: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn fill(@builtin(global_invocation_id) id: vec3u) {
    if any(id >= vec3u(64, 128, 64)) { return; }
    let q = (vec3f(id) + 0.5) / vec3f(64, 128, 64);
    let t = p.time;
    let v = q * vec3f(9.0, 18.0, 9.0) - vec3f(0, t * 2.0, 0);
    let a = sin(v.x + sin(v.z * 1.7)) * sin(v.y * 1.2 + cos(v.x));
    let b = sin(v.z * 2.8 + t) * cos(v.y * 2.1 - v.x * 2.0);
    let c = sin(v.x * 5.1 + v.y * 3.2) * cos(v.z * 4.3 - v.y * 2.7);
    let n = clamp(0.5 + 0.23 * a + 0.17 * b + 0.1 * c, 0.0, 1.0);
    let center = vec2f(0.5 + sin(q.y * 10.0 - t) * q.y * 0.08, 0.5);
    let radius = 0.29 * (1.0 - q.y * 0.65) + p.recipe * 0.004;
    let envelope = max(0.0, 1.0 - length(q.xz - center) / radius)
                 * smoothstep(0.0, 0.06, q.y) * (1.0 - smoothstep(0.55, 1.0, q.y));
    textureStore(field, vec3i(id), vec4f(n, envelope, n * envelope, 1.0));
}
@group(0) @binding(2) var volume: texture_3d<f32>;
@group(0) @binding(3) var linear_sampler: sampler;
struct VOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertex(@builtin(vertex_index) id: u32) -> VOut {
    let xy = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
    return VOut(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}
@fragment fn raymarch(v: VOut) -> @location(0) vec4f {
    let origin = vec3f(sin(p.yaw)*cos(p.pitch), sin(p.pitch), cos(p.yaw)*cos(p.pitch)) * p.distance;
    let forward = normalize(-origin);
    let right = normalize(cross(forward, vec3f(0, 1, 0)));
    let up = cross(right, forward);
    let uv = (v.uv * 2.0 - 1.0) * vec2f(p.aspect, -1.0);
    let dir = normalize(forward + (right * uv.x + up * uv.y) * 0.5);
    let safe = select(dir, vec3f(0.000001), abs(dir) < vec3f(0.000001));
    let near = (vec3f(-0.7, -1.4, -0.7) - origin) / safe;
    let far = (vec3f(0.7, 1.4, 0.7) - origin) / safe;
    let lo = min(near, far); let hi = max(near, far);
    let start = max(max(lo.x, max(lo.y, lo.z)), 0.0);
    let end = min(hi.x, min(hi.y, hi.z));
    let background = vec3f(0.014, 0.018, 0.025) + vec3f(0.018) * (1.0 - v.uv.y);
    if end <= start { return vec4f(background, 1); }
    let steps = u32(p.steps);
    let ds = (end - start) / f32(steps);
    var light = vec3f(0); var trans = 1.0;
    // Fixed work: no early opacity exit, so recipe changes preserve the load.
    for (var i = 0u; i < steps; i++) {
        let position = origin + dir * (start + (f32(i) + 0.5) * ds);
        let q = position / vec3f(1.4, 2.8, 1.4) + 0.5;
        let s = textureSampleLevel(volume, linear_sampler, q, 0.0);
        let d = max(0.0, s.x - 0.25) * s.y * 9.0;
        let alpha = 1.0 - exp(-d * ds);
        let hue = mix(vec3f(1.0, 0.11, 0.015), vec3f(1.0, 0.77, 0.24), s.x * s.x);
        let blue = vec3f(0.03, 0.12, 0.9) * (1.0 - smoothstep(0.02, 0.15, q.y));
        light += trans * alpha * (hue + blue) * p.exposure;
        trans *= 1.0 - alpha;
    }
    return vec4f(light + trans * background, 1.0);
}
