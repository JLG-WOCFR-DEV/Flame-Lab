// Edited by hand since C205; its former source, shaders/project_mac.slang, stayed with the legacy.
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
@group(0) @binding(3) var inputPressure: texture_2d<f32>;
@group(0) @binding(4) var inputSdf: texture_2d<f32>;
@group(0) @binding(5) var outputU: texture_storage_2d<r32float, write>;
@group(0) @binding(6) var outputV: texture_storage_2d<r32float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn fluid(c:vec2<i32>)->bool{let size=vec2<i32>(textureDimensions(inputSdf));if(any(c<vec2<i32>(0))||any(c>=size)){return false;}return sdfAt(c)>=0.0;}
fn p(c:vec2<i32>)->f32{return textureLoad(inputPressure,c,0).x;}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let c=vec2<i32>(id.xy);let w=i32(params.grid.x);let h=i32(params.grid.y);let uSize=textureDimensions(outputU);if(id.x<uSize.x&&id.y<uSize.y){var value=0.0;if(c.x>0&&c.x<w&&fluid(vec2<i32>(c.x-1,c.y))&&fluid(vec2<i32>(c.x,c.y))){value=textureLoad(inputU,c,0).x-(p(vec2<i32>(c.x,c.y))-p(vec2<i32>(c.x-1,c.y)));}textureStore(outputU,c,vec4<f32>(value,0.0,0.0,0.0));}let vSize=textureDimensions(outputV);if(id.x<vSize.x&&id.y<vSize.y){var value=0.0;if(c.y>0&&c.y<h&&fluid(vec2<i32>(c.x,c.y-1))&&fluid(vec2<i32>(c.x,c.y))){value=textureLoad(inputV,c,0).x-(p(vec2<i32>(c.x,c.y))-p(vec2<i32>(c.x,c.y-1)));}else if(c.y==h&&fluid(vec2<i32>(c.x,h-1))){value=max(textureLoad(inputV,c,0).x-(0.0-p(vec2<i32>(c.x,h-1))),0.0);}textureStore(outputV,c,vec4<f32>(value,0.0,0.0,0.0));}}
