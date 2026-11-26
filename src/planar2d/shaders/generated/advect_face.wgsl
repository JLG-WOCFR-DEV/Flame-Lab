// Generated runtime artifact. Canonical source: shaders/advect_face.slang
struct SimulationParams {
  grid: vec4<f32>,
  time: vec4<f32>,
  emitter: vec4<f32>,
  flow: vec4<f32>,
  chemistry: vec4<f32>,
  render: vec4<f32>,
  obstacleA: vec4<f32>,
  obstacleB: vec4<f32>,
  solver: vec4<f32>,
  numerics: vec4<f32>,
  background: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: SimulationParams;
struct AdvectionPassParams {
  data: vec4<f32>,
}

@group(0) @binding(1) var<uniform> passParams: AdvectionPassParams;
@group(0) @binding(2) var sourceField: texture_2d<f32>;
@group(0) @binding(3) var velocityU: texture_2d<f32>;
@group(0) @binding(4) var velocityV: texture_2d<f32>;
@group(0) @binding(5) var inputSdf: texture_2d<f32>;
@group(0) @binding(6) var cflMaximum: texture_2d<f32>;
@group(0) @binding(7) var outputField: texture_storage_2d<r32float, write>;

fn effectiveDt() -> f32 {
  let maximum = textureLoad(cflMaximum, vec2<i32>(0), 0).x;
  let scale = min(1.0, params.time.w / max(maximum * params.time.x, 1e-6));
  return params.time.x * scale;
}

fn loadR32(tex: texture_2d<f32>, c: vec2<i32>) -> f32 {
  let size = vec2<i32>(textureDimensions(tex));
  return textureLoad(tex, clamp(c, vec2<i32>(0), size - vec2<i32>(1)), 0).x;
}

fn bilinearR32(tex: texture_2d<f32>, q: vec2<f32>) -> f32 {
  let base = vec2<i32>(floor(q));
  let f = fract(q);
  let a = mix(loadR32(tex, base), loadR32(tex, base + vec2<i32>(1, 0)), f.x);
  let b = mix(loadR32(tex, base + vec2<i32>(0, 1)), loadR32(tex, base + vec2<i32>(1, 1)), f.x);
  return mix(a, b, f.y);
}

fn sampleU(p: vec2<f32>) -> f32 { return bilinearR32(velocityU, p - vec2<f32>(0.0, 0.5)); }
fn sampleV(p: vec2<f32>) -> f32 { return bilinearR32(velocityV, p - vec2<f32>(0.5, 0.0)); }
fn sampleVelocity(p: vec2<f32>) -> vec2<f32> { return vec2<f32>(sampleU(p), sampleV(p)); }

fn sdfCell(c: vec2<i32>) -> f32 {
  let size = vec2<i32>(textureDimensions(inputSdf));
  if (any(c < vec2<i32>(0)) || any(c >= size)) { return 1.0; }
  return textureLoad(inputSdf, c, 0).x;
}

fn facePosition(c: vec2<i32>, axis: u32) -> vec2<f32> {
  if (axis == 0u) { return vec2<f32>(f32(c.x), f32(c.y) + 0.5); }
  return vec2<f32>(f32(c.x) + 0.5, f32(c.y));
}

fn fieldCoordinate(p: vec2<f32>, axis: u32) -> vec2<f32> {
  if (axis == 0u) { return p - vec2<f32>(0.0, 0.5); }
  return p - vec2<f32>(0.5, 0.0);
}

fn faceSolidFromSdf(a: f32, b: f32) -> bool {
  return 0.5 * (a + b) < 0.0;
}

fn faceBlocked(c: vec2<i32>, axis: u32) -> bool {
  let w = i32(params.grid.x);
  let h = i32(params.grid.y);
  if (axis == 0u) {
    if (c.x <= 0 || c.x >= w || c.y < 0 || c.y >= h) { return true; }
    return faceSolidFromSdf(sdfCell(vec2<i32>(c.x - 1, c.y)), sdfCell(vec2<i32>(c.x, c.y)));
  }
  if (c.x < 0 || c.x >= w || c.y <= 0) { return true; }
  if (c.y >= h) { return sdfCell(vec2<i32>(c.x, h - 1)) < 0.0; }
  return faceSolidFromSdf(sdfCell(vec2<i32>(c.x, c.y - 1)), sdfCell(vec2<i32>(c.x, c.y)));
}

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(outputField);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let c = vec2<i32>(id.xy);
  let axis = u32(passParams.data.y + 0.5);
  if (faceBlocked(c, axis)) {
    textureStore(outputField, c, vec4<f32>(0.0));
    return;
  }
  let p = facePosition(c, axis);
  let direction = passParams.data.x;
  let backtraced = p - direction * effectiveDt() * sampleVelocity(p);
  var value = bilinearR32(sourceField, fieldCoordinate(backtraced, axis));
  if (axis == 1u && c.y == i32(params.grid.y)) { value = max(value, 0.0); }
  textureStore(outputField, c, vec4<f32>(value, 0.0, 0.0, 0.0));
}
