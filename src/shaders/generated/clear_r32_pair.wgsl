// Generated runtime artifact. Canonical source: shaders/clear_r32_pair.slang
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
@group(0) @binding(1) var outputA: texture_storage_2d<r32float, write>;
@group(0) @binding(2) var outputB: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(outputA);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let c = vec2<i32>(id.xy);
  textureStore(outputA, c, vec4<f32>(0.0));
  textureStore(outputB, c, vec4<f32>(0.0));
}
