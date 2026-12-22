// Edited by hand since C205; its former source, shaders/curl_mac.slang, stayed with the legacy.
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
@group(0) @binding(4) var outputCurl: texture_storage_2d<r32float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn loadR32(tex: texture_2d<f32>, c: vec2<i32>) -> f32 {
  let size=vec2<i32>(textureDimensions(tex)); return textureLoad(tex,clamp(c,vec2<i32>(0),size-vec2<i32>(1)),0).x;
}
fn bilinear(tex:texture_2d<f32>,q:vec2<f32>)->f32{let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadR32(tex,b),loadR32(tex,b+vec2<i32>(1,0)),f.x),mix(loadR32(tex,b+vec2<i32>(0,1)),loadR32(tex,b+vec2<i32>(1,1)),f.x),f.y);}
fn sampleU(p:vec2<f32>)->f32{return bilinear(inputU,p-vec2<f32>(0.0,0.5));}
fn sampleV(p:vec2<f32>)->f32{return bilinear(inputV,p-vec2<f32>(0.5,0.0));}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputCurl);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(sdfAt(c)<0.0){textureStore(outputCurl,c,vec4<f32>(0.0));return;}let p=vec2<f32>(id.xy)+vec2<f32>(0.5);let dv=sampleV(p+vec2<f32>(0.5,0.0))-sampleV(p-vec2<f32>(0.5,0.0));let du=sampleU(p+vec2<f32>(0.0,0.5))-sampleU(p-vec2<f32>(0.0,0.5));textureStore(outputCurl,c,vec4<f32>(dv-du,0.0,0.0,0.0));}
