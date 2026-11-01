// Generated runtime artifact. Canonical source: shaders/pressure_restrict.slang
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
@group(0) @binding(2) var fineRhs: texture_2d<f32>;
@group(0) @binding(3) var fineSdf: texture_2d<f32>;
@group(0) @binding(4) var coarseSdf: texture_2d<f32>;
@group(0) @binding(5) var coarseRhs: texture_storage_2d<r32float, write>;

fn fineFluid(c:vec2<i32>)->bool{let size=vec2<i32>(textureDimensions(fineSdf));if(any(c<vec2<i32>(0))||any(c>=size)){return false;}return textureLoad(fineSdf,c,0).x>=0.0;}
fn pressure(c:vec2<i32>)->f32{return textureLoad(finePressure,c,0).x;}
fn residual(c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(finePressure));if(!fineFluid(c)||c.y==size.y-1){return 0.0;}var sum=0.0;var count=0.0;let offsets=array<vec2<i32>,4>(vec2<i32>(-1,0),vec2<i32>(1,0),vec2<i32>(0,-1),vec2<i32>(0,1));for(var i=0;i<4;i+=1){let n=c+offsets[i];if(n.y>=size.y){count+=1.0;}else if(fineFluid(n)){sum+=pressure(n);count+=1.0;}}let h=params.grid.x/f32(size.x);let a=(sum-count*pressure(c))/(h*h);return textureLoad(fineRhs,c,0).x-a;}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(coarseRhs);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(textureLoad(coarseSdf,c,0).x<0.0||c.y==i32(size.y)-1){textureStore(coarseRhs,c,vec4<f32>(0.0));return;}let base=c*2;var sum=0.0;var weight=0.0;for(var y=0;y<2;y+=1){for(var x=0;x<2;x+=1){let f=base+vec2<i32>(x,y);if(fineFluid(f)){sum+=residual(f);weight+=1.0;}}}textureStore(coarseRhs,c,vec4<f32>(sum/max(weight,1.0),0.0,0.0,0.0));}
