// Edited by hand since C205; its former source, shaders/correct_face.slang, stayed with the legacy.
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
@group(0) @binding(2) var originalField: texture_2d<f32>;
@group(0) @binding(3) var backwardField: texture_2d<f32>;
@group(0) @binding(4) var velocityU: texture_2d<f32>;
@group(0) @binding(5) var velocityV: texture_2d<f32>;
@group(0) @binding(6) var inputSdf: texture_2d<f32>;
@group(0) @binding(7) var cflMaximum: texture_2d<f32>;
@group(0) @binding(8) var outputField: texture_storage_2d<r32float, write>;
@group(0) @binding(9) var nearest: sampler;

/** The four texels of a bilinear read from `b`, clamped at the borders: x (0,1), y (1,1), z (1,0), w (0,0). */
fn four(tex: texture_2d<f32>, b: vec2<i32>) -> vec4<f32> {
  return textureGather(0, tex, nearest, (vec2<f32>(b) + 1.0) / vec2<f32>(textureDimensions(tex)));
}

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn effectiveDt() -> f32 {
  let maximum = textureLoad(cflMaximum, vec2<i32>(0), 0).x;
  return params.time.x * min(1.0, params.time.w / max(maximum * params.time.x, 1e-6));
}
// Same value as a bilinear read at a face: its own component, and the mean of the four neighbours of the other.
fn faceVelocity(c: vec2<i32>, axis: u32) -> vec2<f32> {
  if (axis == 0u) {
    let v = four(velocityV, c + vec2<i32>(-1, 0));
    return vec2<f32>(textureLoad(velocityU, c, 0).x, mix(mix(v.w, v.z, 0.5), mix(v.x, v.y, 0.5), 0.5));
  }
  let u = four(velocityU, c + vec2<i32>(0, -1));
  return vec2<f32>(mix(mix(u.w, u.z, 0.5), mix(u.x, u.y, 0.5), 0.5), textureLoad(velocityV, c, 0).x);
}
fn sdfCell(c: vec2<i32>) -> f32 {
  let size=vec2<i32>(textureDimensions(inputSdf)); if(any(c<vec2<i32>(0))||any(c>=size)){return 1.0;} return sdfAt(c);
}
fn facePosition(c: vec2<i32>, axis: u32) -> vec2<f32> { if(axis==0u){return vec2<f32>(f32(c.x),f32(c.y)+0.5);} return vec2<f32>(f32(c.x)+0.5,f32(c.y)); }
fn fieldCoordinate(p: vec2<f32>, axis: u32) -> vec2<f32> { if(axis==0u){return p-vec2<f32>(0.0,0.5);} return p-vec2<f32>(0.5,0.0); }
fn faceSolidFromSdf(a: f32, b: f32) -> bool {
  return min(a, b) < 0.0;
}
fn faceBlocked(c: vec2<i32>, axis: u32) -> bool {
  let w=i32(params.grid.x); let h=i32(params.grid.y);
  if(axis==0u){if(c.x<=0||c.x>=w||c.y<0||c.y>=h){return true;} return faceSolidFromSdf(sdfCell(vec2<i32>(c.x-1,c.y)),sdfCell(vec2<i32>(c.x,c.y)));}
  if(c.x<0||c.x>=w||c.y<=0){return true;} if(c.y>=h){return sdfCell(vec2<i32>(c.x,h-1))<0.0;} return faceSolidFromSdf(sdfCell(vec2<i32>(c.x,c.y-1)),sdfCell(vec2<i32>(c.x,c.y)));
}
// The four neighbours serve both the corrected value and its bounds: read each once.
fn sampleBounded(q: vec2<f32>) -> f32 {
  let b=vec2<i32>(floor(q)); let f=fract(q);
  let a=four(originalField,b);
  let e=a+0.5*(a-four(backwardField,b));
  return clamp(mix(mix(e.w,e.z,f.x),mix(e.x,e.y,f.x),f.y),min(min(a.x,a.y),min(a.z,a.w)),max(max(a.x,a.y),max(a.z,a.w)));
}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let size=textureDimensions(outputField); if(id.x>=size.x||id.y>=size.y){return;}
  let c=vec2<i32>(id.xy); let axis=u32(passParams.data.y+0.5);
  if(faceBlocked(c,axis)){textureStore(outputField,c,vec4<f32>(0.0));return;}
  let p=facePosition(c,axis); let backtraced=p-effectiveDt()*faceVelocity(c, axis); let q=fieldCoordinate(backtraced,axis);
  var value=sampleBounded(q);
  value*=exp(-max(params.flow.w,0.0)*effectiveDt());
  let cap=max(params.numerics.x,1.0); value=clamp(value,-cap,cap);
  if(axis==1u&&c.y==i32(params.grid.y)){value=max(value,0.0);}
  textureStore(outputField,c,vec4<f32>(value,0.0,0.0,0.0));
}
