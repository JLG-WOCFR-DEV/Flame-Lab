// Generated runtime artifact. Canonical source: shaders/initialize_mac.slang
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
@group(0) @binding(1) var outputU: texture_storage_2d<r32float, write>;
@group(0) @binding(2) var outputV: texture_storage_2d<r32float, write>;
@group(0) @binding(3) var outputScalars: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let c = vec2<i32>(id.xy);
  let uSize = textureDimensions(outputU);
  let vSize = textureDimensions(outputV);
  let scalarSize = textureDimensions(outputScalars);
  if (id.x < uSize.x && id.y < uSize.y) {
    textureStore(outputU, c, vec4<f32>(0.0));
  }
  if (id.x < vSize.x && id.y < vSize.y) {
    textureStore(outputV, c, vec4<f32>(0.0));
  }
  if (id.x < scalarSize.x && id.y < scalarSize.y) {
    textureStore(outputScalars, c, vec4<f32>(0.0, 0.0, 0.0, 1.0));
  }
}
