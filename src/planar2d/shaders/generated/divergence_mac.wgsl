// Edited by hand since C205; its former source, shaders/divergence_mac.slang, stayed with the legacy.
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
@group(0) @binding(4) var outputDivergence: texture_storage_2d<r32float, write>;

// The faces of a solid cell are zero already (inject, forces): its divergence is too.

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputDivergence);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);let left=textureLoad(inputU,c,0).x;let right=textureLoad(inputU,c+vec2<i32>(1,0),0).x;let bottom=textureLoad(inputV,c,0).x;let top=textureLoad(inputV,c+vec2<i32>(0,1),0).x;textureStore(outputDivergence,c,vec4<f32>((right-left)+(top-bottom),0.0,0.0,0.0));}
