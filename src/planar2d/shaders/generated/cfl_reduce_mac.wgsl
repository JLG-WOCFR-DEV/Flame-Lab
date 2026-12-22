// Edited by hand since C205; its former source, shaders/cfl_reduce_mac.slang, stayed with the legacy.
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
@group(0) @binding(3) var inputSdf: texture_2d<f32>;
@group(0) @binding(4) var outputMaximum: texture_storage_2d<r32float, write>;


// The faces of a solid cell are zero already (inject): no need to read the distance field.
fn cellInside(c: vec2<i32>) -> bool {
  let size = vec2<i32>(params.grid.xy);
  if (any(c < vec2<i32>(0)) || any(c >= size)) { return false; }
  return true;
}

fn cellSpeed(c: vec2<i32>) -> f32 {
  if (!cellInside(c)) { return 0.0; }
  let u = 0.5 * (textureLoad(inputU, c, 0).x + textureLoad(inputU, c + vec2<i32>(1, 0), 0).x);
  let v = 0.5 * (textureLoad(inputV, c, 0).x + textureLoad(inputV, c + vec2<i32>(0, 1), 0).x);
  return length(vec2<f32>(u, v));
}

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let outSize = textureDimensions(outputMaximum);
  if (id.x >= outSize.x || id.y >= outSize.y) { return; }
  let start = vec2<i32>(id.xy) * 4;
  var maximum = 0.0;
  for (var y = 0; y < 4; y += 1) {
    for (var x = 0; x < 4; x += 1) {
      maximum = max(maximum, cellSpeed(start + vec2<i32>(x, y)));
    }
  }
  textureStore(outputMaximum, vec2<i32>(id.xy), vec4<f32>(maximum, 0.0, 0.0, 0.0));
}
