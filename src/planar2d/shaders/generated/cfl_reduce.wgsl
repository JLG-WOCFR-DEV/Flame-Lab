// Generated runtime artifact. Canonical source: shaders/cfl_reduce.slang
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
@group(0) @binding(1) var inputMaximum: texture_2d<f32>;
@group(0) @binding(2) var outputMaximum: texture_storage_2d<r32float, write>;

fn loadMaximum(c: vec2<i32>) -> f32 {
  let size = vec2<i32>(textureDimensions(inputMaximum));
  if (any(c < vec2<i32>(0)) || any(c >= size)) { return 0.0; }
  return textureLoad(inputMaximum, c, 0).x;
}

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let outSize = textureDimensions(outputMaximum);
  if (id.x >= outSize.x || id.y >= outSize.y) { return; }
  let start = vec2<i32>(id.xy) * 4;
  var maximum = 0.0;
  for (var y = 0; y < 4; y += 1) {
    for (var x = 0; x < 4; x += 1) {
      maximum = max(maximum, loadMaximum(start + vec2<i32>(x, y)));
    }
  }
  textureStore(outputMaximum, vec2<i32>(id.xy), vec4<f32>(maximum, 0.0, 0.0, 0.0));
}
