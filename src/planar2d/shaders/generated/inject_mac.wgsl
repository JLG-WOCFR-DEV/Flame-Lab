// Edited by hand since C205; its former source, shaders/inject_mac.slang, stayed with the legacy.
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
@group(0) @binding(1) var inputU: texture_2d<f32>;
@group(0) @binding(2) var inputV: texture_2d<f32>;
@group(0) @binding(3) var inputScalars: texture_2d<f32>;
@group(0) @binding(4) var inputSdf: texture_2d<f32>;
@group(0) @binding(5) var outputU: texture_storage_2d<r32float, write>;
@group(0) @binding(6) var outputV: texture_storage_2d<r32float, write>;
@group(0) @binding(7) var outputScalars: texture_storage_2d<rgba16float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn hash21(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
}

fn sdfCell(c: vec2<i32>) -> f32 {
  let size = vec2<i32>(textureDimensions(inputSdf));
  if (any(c < vec2<i32>(0)) || any(c >= size)) { return 1.0; }
  return sdfAt(c);
}

fn faceSolidFromSdf(a: f32, b: f32) -> bool {
  return min(a, b) < 0.0;
}

fn uBlocked(c: vec2<i32>) -> bool {
  let w = i32(params.grid.x);
  let h = i32(params.grid.y);
  if (c.x <= 0 || c.x >= w || c.y < 0 || c.y >= h) { return true; }
  return faceSolidFromSdf(sdfCell(vec2<i32>(c.x - 1, c.y)), sdfCell(vec2<i32>(c.x, c.y)));
}

fn vBlocked(c: vec2<i32>) -> bool {
  let w = i32(params.grid.x);
  let h = i32(params.grid.y);
  if (c.x < 0 || c.x >= w || c.y <= 0) { return true; }
  if (c.y >= h) { return sdfCell(vec2<i32>(c.x, h - 1)) < 0.0; }
  return faceSolidFromSdf(sdfCell(vec2<i32>(c.x, c.y - 1)), sdfCell(vec2<i32>(c.x, c.y)));
}

fn sourceMask(uv: vec2<f32>, jitter: f32) -> f32 {
  let width = max(params.emitter.y, 0.005);
  let local = vec2<f32>((uv.x - (params.emitter.x + jitter)) / width, (uv.y - 0.075) / 0.058);
  let envelope = 1.0 - smoothstep(0.55, 1.0, length(local));
  let pulse = 0.88 + 0.12 * sin(params.time.y * 19.0 + uv.x * 41.0);
  return clamp(envelope * pulse, 0.0, 1.0);
}

fn sootPattern(uv: vec2<f32>) -> f32 {
  let t = params.time.y;
  let coarse = 0.5 + 0.5 * sin(uv.x * 53.0 + t * 1.1) * sin(uv.y * 29.0 - t * 0.47);
  let detail = 0.5 + 0.5 * sin(uv.x * 137.0 + uv.y * 43.0 - t * 1.37);
  return mix(0.72, 1.18, 0.68 * coarse + 0.32 * detail);
}

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let c = vec2<i32>(id.xy);
  let pulseCell = floor(params.time.y * 18.0);
  let jitter = (hash21(vec2<f32>(pulseCell, 19.17)) - 0.5) * params.emitter.y * 0.28;
  let baseSize = params.grid.xy;

  let uSize = textureDimensions(outputU);
  if (id.x < uSize.x && id.y < uSize.y) {
    var value = textureLoad(inputU, c, 0).x;
    let uv = vec2<f32>(f32(id.x), f32(id.y) + 0.5) / baseSize;
    let source = sourceMask(uv, jitter);
    let lateral = hash21(vec2<f32>(f32(id.x), pulseCell + 3.7)) - 0.5;
    value = mix(value, lateral * params.time.z * 0.12, clamp(source * (0.42 + params.time.x * 5.0), 0.0, 0.92));
    if (uBlocked(c)) { value = 0.0; }
    textureStore(outputU, c, vec4<f32>(value, 0.0, 0.0, 0.0));
  }

  let vSize = textureDimensions(outputV);
  if (id.x < vSize.x && id.y < vSize.y) {
    var value = textureLoad(inputV, c, 0).x;
    let uv = vec2<f32>(f32(id.x) + 0.5, f32(id.y)) / baseSize;
    let source = sourceMask(uv, jitter);
    // WGSL reserves `target` as a keyword (Safari/Metal enforces this strictly).
    let injectVelocity = params.time.z * (0.86 + 0.14 * sin(params.time.y * 19.0 + uv.x * 41.0));
    value = mix(value, injectVelocity, clamp(source * (0.42 + params.time.x * 5.0), 0.0, 0.92));
    if (vBlocked(c)) { value = 0.0; }
    if (c.y == i32(params.grid.y)) { value = max(value, 0.0); }
    textureStore(outputV, c, vec4<f32>(value, 0.0, 0.0, 0.0));
  }

  let scalarSize = textureDimensions(outputScalars);
  if (id.x < scalarSize.x && id.y < scalarSize.y) {
    var q = textureLoad(inputScalars, c, 0);
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / baseSize;
    let source = sourceMask(uv, jitter);
    if (sdfCell(c) < 0.0) {
      q = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    } else {
      let sootSource = max(params.numerics.z, 0.0);
      q.x = clamp(max(q.x, source * params.emitter.z), 0.0, 1.5);
      q.y = clamp(max(q.y, source * params.emitter.w), 0.0, 3.0);
      q.z = clamp(max(q.z, source * sootSource * sootPattern(uv)), 0.0, 1.0);
      q.w = clamp(mix(q.w, min(q.w, 0.08), source * 0.86), 0.0, 1.0);
    }
    textureStore(outputScalars, c, q);
  }
}
