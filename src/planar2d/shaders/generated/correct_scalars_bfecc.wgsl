// Edited by hand since C205; its former source, shaders/correct_scalars_bfecc.slang, stayed with the legacy.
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

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn effectiveDt()->f32{let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;return params.time.x*min(1.0,params.time.w/max(maximum*params.time.x,1e-6));}
// Same value as a bilinear read at the cell centre: only two faces of each axis weigh there.
fn cellVelocity(c:vec2<i32>)->vec2<f32>{return vec2<f32>(mix(textureLoad(velocityU,c,0).x,textureLoad(velocityU,c+vec2<i32>(1,0),0).x,0.5),mix(textureLoad(velocityV,c,0).x,textureLoad(velocityV,c+vec2<i32>(0,1),0).x,0.5));}
fn ambient()->vec4<f32>{return vec4<f32>(0.0,0.0,0.0,1.0);}
fn loadOriginal(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(originalScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}if(sdfAt(c)<0.0){return ambient();}return textureLoad(originalScalars,c,0);}
fn loadBackward(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(backwardScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}return textureLoad(backwardScalars,c,0);}
// The four neighbours serve both the corrected value and its bounds: read each once.
fn sampleBounded(p:vec2<f32>)->vec4<f32>{let q=p-vec2<f32>(0.5);let b=vec2<i32>(floor(q));let f=fract(q);
let a00=loadOriginal(b);let a10=loadOriginal(b+vec2<i32>(1,0));let a01=loadOriginal(b+vec2<i32>(0,1));let a11=loadOriginal(b+vec2<i32>(1,1));
let c00=a00+0.5*(a00-loadBackward(b));let c10=a10+0.5*(a10-loadBackward(b+vec2<i32>(1,0)));let c01=a01+0.5*(a01-loadBackward(b+vec2<i32>(0,1)));let c11=a11+0.5*(a11-loadBackward(b+vec2<i32>(1,1)));
return clamp(mix(mix(c00,c10,f.x),mix(c01,c11,f.x),f.y),min(min(a00,a10),min(a01,a11)),max(max(a00,a10),max(a01,a11)));}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputScalars);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(sdfAt(c)<0.0){textureStore(outputScalars,c,ambient());return;}let p=vec2<f32>(id.xy)+vec2<f32>(0.5);let backtraced=p-effectiveDt()*cellVelocity(c);var q=sampleBounded(backtraced);let decay=exp(-max(params.chemistry.w,0.0)*effectiveDt());q.x=max(q.x*decay,0.0);q.y=max(q.y*exp(-max(params.chemistry.w*0.28,0.0)*effectiveDt()),0.0);q.z=clamp(q.z*decay,0.0,1.0);q.w=mix(clamp(q.w,0.0,1.0),1.0,1.0-exp(-0.10*effectiveDt()));textureStore(outputScalars,c,q);}
