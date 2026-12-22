// Edited by hand since C205; its former source, shaders/advect_scalars_bfecc.slang, stayed with the legacy.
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
struct AdvectionPassParams {
  data: vec4<f32>,
}

@group(0) @binding(1) var<uniform> passParams: AdvectionPassParams;
@group(0) @binding(2) var sourceScalars: texture_2d<f32>;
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
fn loadScalar(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(sourceScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}if(sdfAt(c)<0.0){return ambient();}return textureLoad(sourceScalars,c,0);}
fn sampleScalars(p:vec2<f32>)->vec4<f32>{let q=p-vec2<f32>(0.5);let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadScalar(b),loadScalar(b+vec2<i32>(1,0)),f.x),mix(loadScalar(b+vec2<i32>(0,1)),loadScalar(b+vec2<i32>(1,1)),f.x),f.y);}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputScalars);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(sdfAt(c)<0.0){textureStore(outputScalars,c,ambient());return;}let p=vec2<f32>(id.xy)+vec2<f32>(0.5);let backtraced=p-passParams.data.x*effectiveDt()*cellVelocity(c);textureStore(outputScalars,c,sampleScalars(backtraced));}
