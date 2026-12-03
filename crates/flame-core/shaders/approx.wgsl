// Screen-space particle quads. RGB is premultiplied before interpolation.
// Additive instances output zero coverage so the destination survives blending.
struct Sprite {
    bounds: vec4f,
    inner: vec4f,
    middle: vec4f,
    outer: vec4f,
    style: vec4f,
}
@group(0) @binding(0) var<storage, read> sprites: array<Sprite>;
struct Vertex {
    @builtin(position) position: vec4f,
    @location(0) local: vec2f,
    @location(1) @interpolate(flat) index: u32,
}
@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Vertex {
    let corners = array<vec2f, 6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),
                                   vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
    let b = sprites[i].bounds;
    return Vertex(vec4f(b.xy + b.zw * corners[v], 0, 1), corners[v], i);
}
@fragment fn fragment(in: Vertex) -> @location(0) vec4f {
    let s = sprites[in.index];
    let r = length(in.local);
    if s.style.z == 1 {
        if r > 1 { discard; }
        return s.inner;
    }
    if s.style.z == 2 {
        let p = in.local * s.outer.xy;
        let axis = s.middle.xy;
        let t = clamp(dot(p, axis) / max(dot(axis, axis), 1e-8), -1, 1);
        if length(p - axis * t) > s.middle.z { discard; }
        return s.inner;
    }
    if s.style.z == 3 { return s.inner; }
    if r > 1 { discard; }
    let split = s.style.x;
    var c = mix(s.inner, s.middle, min(r / split, 1));
    if r > split { c = mix(s.middle, s.outer, (r - split) / (1 - split)); }
    return vec4f(c.rgb, c.a * s.style.y);
}
