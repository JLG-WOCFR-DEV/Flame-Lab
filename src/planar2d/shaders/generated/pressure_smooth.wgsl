// Generated runtime artifact. Canonical source: shaders/pressure_smooth.slang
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
@group(0) @binding(1) var inputPressure: texture_2d<f32>;
@group(0) @binding(2) var inputRhs: texture_2d<f32>;
@group(0) @binding(3) var inputSdf: texture_2d<f32>;
@group(0) @binding(4) var outputPressure: texture_storage_2d<r32float, write>;

fn fluid(c:vec2<i32>)->bool{let size=vec2<i32>(textureDimensions(inputSdf));if(any(c<vec2<i32>(0))||any(c>=size)){return false;}return textureLoad(inputSdf,c,0).x>=0.0;}
fn pressure(c:vec2<i32>)->f32{return textureLoad(inputPressure,c,0).x;}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputPressure);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(!fluid(c)||c.y==i32(size.y)-1){textureStore(outputPressure,c,vec4<f32>(0.0));return;}var sum=0.0;var count=0.0;let offsets=array<vec2<i32>,4>(vec2<i32>(-1,0),vec2<i32>(1,0),vec2<i32>(0,-1),vec2<i32>(0,1));for(var i=0;i<4;i+=1){let n=c+offsets[i];if(n.y>=i32(size.y)){count+=1.0;}else if(fluid(n)){sum+=pressure(n);count+=1.0;}}let h=params.grid.x/f32(size.x);let rhs=textureLoad(inputRhs,c,0).x;let candidate=(sum-h*h*rhs)/max(count,1.0);let old=pressure(c);textureStore(outputPressure,c,vec4<f32>(mix(old,candidate,0.82),0.0,0.0,0.0));}
