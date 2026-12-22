// Edited by hand since C205; its former source, shaders/apply_forces_mac.slang, stayed with the legacy.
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
@group(0) @binding(3) var inputScalars: texture_2d<f32>;
@group(0) @binding(4) var inputCurl: texture_2d<f32>;
@group(0) @binding(5) var inputSdf: texture_2d<f32>;
@group(0) @binding(6) var cflMaximum: texture_2d<f32>;
@group(0) @binding(7) var outputU: texture_storage_2d<r32float, write>;
@group(0) @binding(8) var outputV: texture_storage_2d<r32float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn effectiveDt()->f32{let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;return params.time.x*min(1.0,params.time.w/max(maximum*params.time.x,1e-6));}
// Faces sit halfway between two cells: a bilinear read there is the mean of those two.
fn scalarAt(a:vec2<i32>,b:vec2<i32>)->vec4<f32>{let size=vec2<i32>(textureDimensions(inputScalars))-1;return mix(textureLoad(inputScalars,clamp(a,vec2<i32>(0),size),0),textureLoad(inputScalars,clamp(b,vec2<i32>(0),size),0),0.5);}
fn curlCell(c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(inputCurl))-1;return textureLoad(inputCurl,clamp(c,vec2<i32>(0),size),0).x;}
fn sdfCell(c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(inputSdf));if(any(c<vec2<i32>(0))||any(c>=size)){return 1.0;}return sdfAt(c);}
fn faceSolidFromSdf(a:f32,b:f32)->bool{return min(a,b)<0.0;}
fn blockedU(c:vec2<i32>)->bool{let w=i32(params.grid.x);let h=i32(params.grid.y);if(c.x<=0||c.x>=w||c.y<0||c.y>=h){return true;}return faceSolidFromSdf(sdfCell(vec2<i32>(c.x-1,c.y)),sdfCell(vec2<i32>(c.x,c.y)));}
fn blockedV(c:vec2<i32>)->bool{let w=i32(params.grid.x);let h=i32(params.grid.y);if(c.x<0||c.x>=w||c.y<=0){return true;}if(c.y>=h){return sdfCell(vec2<i32>(c.x,h-1))<0.0;}return faceSolidFromSdf(sdfCell(vec2<i32>(c.x,c.y-1)),sdfCell(vec2<i32>(c.x,c.y)));}
fn swirl(w:f32,gx:f32,gy:f32)->vec2<f32>{let g=0.5*vec2<f32>(gx,gy);let n=g/max(length(g),1e-5);return vec2<f32>(n.y,-n.x)*w*params.flow.y;}
fn confinementU(c:vec2<i32>)->vec2<f32>{let l=curlCell(c+vec2<i32>(-1,0));let r=curlCell(c);
let gx=abs(mix(r,curlCell(c+vec2<i32>(1,0)),0.5))-abs(mix(curlCell(c+vec2<i32>(-2,0)),l,0.5));
let gy=abs(mix(curlCell(c+vec2<i32>(-1,1)),curlCell(c+vec2<i32>(0,1)),0.5))-abs(mix(curlCell(c+vec2<i32>(-1,-1)),curlCell(c+vec2<i32>(0,-1)),0.5));return swirl(mix(l,r,0.5),gx,gy);}
fn confinementV(c:vec2<i32>)->vec2<f32>{let l=curlCell(c+vec2<i32>(0,-1));let r=curlCell(c);
let gx=abs(mix(curlCell(c+vec2<i32>(1,-1)),curlCell(c+vec2<i32>(1,0)),0.5))-abs(mix(curlCell(c+vec2<i32>(-1,-1)),curlCell(c+vec2<i32>(-1,0)),0.5));
let gy=abs(mix(r,curlCell(c+vec2<i32>(0,1)),0.5))-abs(mix(curlCell(c+vec2<i32>(0,-2)),l,0.5));return swirl(mix(l,r,0.5),gx,gy);}
fn multiScaleTurbulence(p:vec2<f32>)->vec2<f32>{let uv=p*params.grid.zw;let t=params.time.y;let sx0=sin(uv.x*13.7-t*0.61);let sy0=sin(uv.y*17.3+t*0.73);let coarse=vec2<f32>(17.3*cos(uv.y*17.3+t*0.73)*sx0,-13.7*cos(uv.x*13.7-t*0.61)*sy0)/31.0;let sx1=sin(uv.x*41.1+t*1.13+0.7);let sy1=sin(uv.y*47.3-t*1.27);let detail=vec2<f32>(47.3*cos(uv.y*47.3-t*1.27)*sx1,-41.1*cos(uv.x*41.1+t*1.13+0.7)*sy1)/88.4;return 0.68*coarse+0.32*detail;}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let c=vec2<i32>(id.xy);let dt=effectiveDt();let uSize=textureDimensions(outputU);if(id.x<uSize.x&&id.y<uSize.y){var u=textureLoad(inputU,c,0).x;let p=vec2<f32>(f32(c.x),f32(c.y)+0.5);let q=scalarAt(c+vec2<i32>(-1,0),c);let smokeWeight=smoothstep(0.015,0.55,q.z);var turbulence=vec2<f32>(0.0);if(smokeWeight>0.001&&params.numerics.w>0.0){turbulence=multiScaleTurbulence(p)*params.numerics.w*smokeWeight;}let f=confinementU(c);let wind=params.flow.z*(0.82+0.18*sin(params.time.y*1.7+p.y*0.021));u+=(f.x+wind+turbulence.x)*dt;if(blockedU(c)){u=0.0;}u=clamp(u,-params.numerics.x,params.numerics.x);textureStore(outputU,c,vec4<f32>(u,0.0,0.0,0.0));}let vSize=textureDimensions(outputV);if(id.x<vSize.x&&id.y<vSize.y){var v=textureLoad(inputV,c,0).x;let p=vec2<f32>(f32(c.x)+0.5,f32(c.y));let q=scalarAt(c+vec2<i32>(0,-1),c);let smokeWeight=smoothstep(0.015,0.55,q.z);var turbulence=vec2<f32>(0.0);if(smokeWeight>0.001&&params.numerics.w>0.0){turbulence=multiScaleTurbulence(p)*params.numerics.w*smokeWeight;}let f=confinementV(c);let buoyancy=params.flow.x*max(q.y-0.015,0.0);v+=(f.y+turbulence.y+buoyancy-0.035*q.z)*dt;if(blockedV(c)){v=0.0;}if(c.y==i32(params.grid.y)){v=max(v,0.0);}v=clamp(v,-params.numerics.x,params.numerics.x);textureStore(outputV,c,vec4<f32>(v,0.0,0.0,0.0));}}
