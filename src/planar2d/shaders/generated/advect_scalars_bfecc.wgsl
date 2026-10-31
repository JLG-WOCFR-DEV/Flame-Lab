// Generated runtime artifact. Canonical source: shaders/advect_scalars_bfecc.slang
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

fn effectiveDt()->f32{let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;return params.time.x*min(1.0,params.time.w/max(maximum*params.time.x,1e-6));}
fn loadR32(tex:texture_2d<f32>,c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(tex));return textureLoad(tex,clamp(c,vec2<i32>(0),size-vec2<i32>(1)),0).x;}
fn bilinearR32(tex:texture_2d<f32>,q:vec2<f32>)->f32{let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadR32(tex,b),loadR32(tex,b+vec2<i32>(1,0)),f.x),mix(loadR32(tex,b+vec2<i32>(0,1)),loadR32(tex,b+vec2<i32>(1,1)),f.x),f.y);}
fn sampleVelocity(p:vec2<f32>)->vec2<f32>{return vec2<f32>(bilinearR32(velocityU,p-vec2<f32>(0.0,0.5)),bilinearR32(velocityV,p-vec2<f32>(0.5,0.0)));}
fn ambient()->vec4<f32>{return vec4<f32>(0.0,0.0,0.0,1.0);}
fn loadScalar(c:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(sourceScalars));if(any(c<vec2<i32>(0))||any(c>=size)){return ambient();}if(textureLoad(inputSdf,c,0).x<0.0){return ambient();}return textureLoad(sourceScalars,c,0);}
fn sampleScalars(p:vec2<f32>)->vec4<f32>{let q=p-vec2<f32>(0.5);let b=vec2<i32>(floor(q));let f=fract(q);return mix(mix(loadScalar(b),loadScalar(b+vec2<i32>(1,0)),f.x),mix(loadScalar(b+vec2<i32>(0,1)),loadScalar(b+vec2<i32>(1,1)),f.x),f.y);}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputScalars);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(textureLoad(inputSdf,c,0).x<0.0){textureStore(outputScalars,c,ambient());return;}let p=vec2<f32>(id.xy)+vec2<f32>(0.5);let backtraced=p-passParams.data.x*effectiveDt()*sampleVelocity(p);textureStore(outputScalars,c,sampleScalars(backtraced));}
