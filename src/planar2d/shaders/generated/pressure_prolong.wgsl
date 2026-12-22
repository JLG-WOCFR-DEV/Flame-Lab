// Edited by hand since C205; its former source, shaders/pressure_prolong.slang, stayed with the legacy.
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
@group(0) @binding(1) var finePressure: texture_2d<f32>;
@group(0) @binding(2) var coarsePressure: texture_2d<f32>;
@group(0) @binding(3) var fineSdf: texture_2d<f32>;
@group(0) @binding(4) var outputPressure: texture_storage_2d<r32float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(fineSdf, c, 0).x; }

fn loadCoarse(c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(coarsePressure));return textureLoad(coarsePressure,clamp(c,vec2<i32>(0),size-vec2<i32>(1)),0).x;}
fn sampleCoarse(q:vec2<f32>)->f32{let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadCoarse(b),loadCoarse(b+vec2<i32>(1,0)),f.x),mix(loadCoarse(b+vec2<i32>(0,1)),loadCoarse(b+vec2<i32>(1,1)),f.x),f.y);}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let fineSize=textureDimensions(outputPressure);if(id.x>=fineSize.x||id.y>=fineSize.y){return;}let c=vec2<i32>(id.xy);if(sdfAt(c)<0.0||c.y==i32(fineSize.y)-1){textureStore(outputPressure,c,vec4<f32>(0.0));return;}let coarseSize=textureDimensions(coarsePressure);let uv=(vec2<f32>(id.xy)+vec2<f32>(0.5))/vec2<f32>(fineSize);let q=uv*vec2<f32>(coarseSize)-vec2<f32>(0.5);let corrected=textureLoad(finePressure,c,0).x+sampleCoarse(q);textureStore(outputPressure,c,vec4<f32>(corrected,0.0,0.0,0.0));}
