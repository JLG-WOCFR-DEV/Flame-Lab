// Generated runtime artifact. Canonical source: shaders/correct_scalars_bfecc.slang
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

@group(0) @binding(1) var originalScalars: texture_2d<f32>;
@group(0) @binding(2) var backwardScalars: texture_2d<f32>;
@group(0) @binding(3) var velocityU: texture_2d<f32>;
@group(0) @binding(4) var velocityV: texture_2d<f32>;
@group(0) @binding(5) var inputSdf: texture_2d<f32>;
@group(0) @binding(6) var cflMaximum: texture_2d<f32>;
@group(0) @binding(7) var outputScalars: texture_storage_2d<rgba16float, write>;

fn effectiveDt()->f32{let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;return params.time.x*min(1.0,params.time.w/max(maximum*params.time.x,1e-6));}
fn loadR32(tex:texture_2d<f32>,c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(tex));return textureLoad(tex,clamp(c,vec2<i32>(0),size-vec2<i32>(1)),0).x;}
fn bilinearR32(tex:texture_2d<f32>,q:vec2<f32>)->f32{let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadR32(tex,b),loadR32(tex,b+vec2<i32>(1,0)),f.x),mix(loadR32(tex,b+vec2<i32>(0,1)),loadR32(tex,b+vec2<i32>(1,1)),f.x),f.y);}
fn sampleVelocity(p:vec2<f32>)->vec2<f32>{return vec2<f32>(bilinearR32(velocityU,p-vec2<f32>(0.0,0.5)),bilinearR32(velocityV,p-vec2<f32>(0.5,0.0)));}
fn ambient()->vec4<f32>{return vec4<f32>(0.0,0.0,0.0,1.0);}
fn loadOriginal(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(originalScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}if(textureLoad(inputSdf,c,0).x<0.0){return ambient();}return textureLoad(originalScalars,c,0);}
fn loadBackward(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(backwardScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}return textureLoad(backwardScalars,c,0);}
fn correctedAt(c:vec2<i32>)->vec4<f32>{let original=loadOriginal(c);return original+0.5*(original-loadBackward(c));}
fn sampleCorrected(p:vec2<f32>)->vec4<f32>{let q=p-vec2<f32>(0.5);let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(correctedAt(b),correctedAt(b+vec2<i32>(1,0)),f.x),mix(correctedAt(b+vec2<i32>(0,1)),correctedAt(b+vec2<i32>(1,1)),f.x),f.y);}
fn sourceBounds(p:vec2<f32>)->mat2x4<f32>{let q=p-vec2<f32>(0.5);let b=vec2<i32>(floor(q));var lo=vec4<f32>(1e20);var hi=vec4<f32>(-1e20);for(var y=0;y<2;y+=1){for(var x=0;x<2;x+=1){let value=loadOriginal(b+vec2<i32>(x,y));lo=min(lo,value);hi=max(hi,value);}}return mat2x4<f32>(lo,hi);}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputScalars);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(textureLoad(inputSdf,c,0).x<0.0){textureStore(outputScalars,c,ambient());return;}let p=vec2<f32>(id.xy)+vec2<f32>(0.5);let backtraced=p-effectiveDt()*sampleVelocity(p);let bounds=sourceBounds(backtraced);var q=clamp(sampleCorrected(backtraced),bounds[0],bounds[1]);let decay=exp(-max(params.chemistry.w,0.0)*effectiveDt());q.x=max(q.x*decay,0.0);q.y=max(q.y*exp(-max(params.chemistry.w*0.28,0.0)*effectiveDt()),0.0);q.z=clamp(q.z*decay,0.0,1.0);q.w=mix(clamp(q.w,0.0,1.0),1.0,1.0-exp(-0.10*effectiveDt()));textureStore(outputScalars,c,q);}
