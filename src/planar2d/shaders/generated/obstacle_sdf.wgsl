// Generated runtime artifact. Canonical source: shaders/obstacle_sdf.slang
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
@group(0) @binding(1) var outputSdf: texture_storage_2d<r32float, write>;

fn rotatePoint(p: vec2<f32>, angle: f32) -> vec2<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return vec2<f32>(c * p.x + s * p.y, -s * p.x + c * p.y);
}

fn roundedBoxSdf(p: vec2<f32>, halfSize: vec2<f32>, radius: f32) -> f32 {
  let r = min(radius, min(halfSize.x, halfSize.y));
  let q = abs(p) - (halfSize - vec2<f32>(r));
  return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn sceneSdf(uv: vec2<f32>) -> f32 {
  let mode = u32(max(params.obstacleA.x, 0.0) + 0.5);
  if (mode == 0u) { return 1.0; }
  let center = params.obstacleA.yz;
  let size = max(params.obstacleA.w, 0.005);
  let aspect = max(params.obstacleB.x, 0.12);
  let angle = params.obstacleB.y;
  let roundness = clamp(params.obstacleB.z, 0.0, 0.95) * size;
  if (mode == 1u) {
    return length(uv - center) - size;
  }
  if (mode == 2u) {
    let p = rotatePoint(uv - center, angle);
    return roundedBoxSdf(p, vec2<f32>(size, size * aspect), roundness);
  }
  let offset = vec2<f32>(size * 1.55, 0.0);
  let halfSize = vec2<f32>(size * 0.48, size * aspect);
  let p0 = rotatePoint(uv - (center - offset), angle);
  let p1 = rotatePoint(uv - (center + offset), angle);
  return min(roundedBoxSdf(p0, halfSize, roundness * 0.55), roundedBoxSdf(p1, halfSize, roundness * 0.55));
}

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(outputSdf);
  if (id.x >= size.x || id.y >= size.y) { return; }
  // 2×2 analytic supersample inside the cell for sharper baffle edges.
  let inv = 1.0 / vec2<f32>(size);
  let base = (vec2<f32>(id.xy) + vec2<f32>(0.5)) * inv;
  let o = 0.25 * inv;
  let d = 0.25 * (
    sceneSdf(base + vec2<f32>(-o.x, -o.y))
    + sceneSdf(base + vec2<f32>(o.x, -o.y))
    + sceneSdf(base + vec2<f32>(-o.x, o.y))
    + sceneSdf(base + vec2<f32>(o.x, o.y))
  );
  textureStore(outputSdf, vec2<i32>(id.xy), vec4<f32>(d, 0.0, 0.0, 0.0));
}
