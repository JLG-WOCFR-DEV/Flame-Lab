// Generated runtime artifact. Canonical source: shaders/compose_mac.slang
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
  view: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: SimulationParams;
@group(0) @binding(1) var inputScalars: texture_2d<f32>;
@group(0) @binding(2) var inputU: texture_2d<f32>;
@group(0) @binding(3) var inputV: texture_2d<f32>;
@group(0) @binding(4) var inputPressure: texture_2d<f32>;
@group(0) @binding(5) var inputDivergence: texture_2d<f32>;
@group(0) @binding(6) var inputSdf: texture_2d<f32>;
@group(0) @binding(7) var cflMaximum: texture_2d<f32>;
@group(0) @binding(8) var outputTexture: texture_storage_2d<rgba16float, write>;

fn palette(t:f32)->vec3<f32>{let x=clamp(t,0.0,1.0);var c=mix(vec3<f32>(0.035,0.0007,0.0),vec3<f32>(0.72,0.012,0.0004),smoothstep(0.0,0.24,x));c=mix(c,vec3<f32>(1.55,0.16,0.004),smoothstep(0.16,0.5,x));c=mix(c,vec3<f32>(2.45,0.78,0.065),smoothstep(0.42,0.76,x));return mix(c,vec3<f32>(3.4,2.5,1.35),smoothstep(0.76,1.0,x));}
fn sampleSoot(c:vec2<i32>)->f32{let size=vec2<i32>(textureDimensions(inputScalars));return clamp(textureLoad(inputScalars,clamp(c,vec2<i32>(0),size-vec2<i32>(1)),0).z,0.0,1.0);}
fn smokeSelfShadow(c:vec2<i32>,localSoot:f32)->f32{if(localSoot<=0.003||params.render.w<=0.0){return 1.0;}let shadowStride=max(i32(params.grid.y/192.0),1);var opticalDepth=localSoot*0.35;opticalDepth+=sampleSoot(c+vec2<i32>(-1,2)*shadowStride)*0.30;opticalDepth+=sampleSoot(c+vec2<i32>(-3,5)*shadowStride)*0.26;opticalDepth+=sampleSoot(c+vec2<i32>(-6,9)*shadowStride)*0.23;opticalDepth+=sampleSoot(c+vec2<i32>(-10,14)*shadowStride)*0.21;return exp(-params.render.w*opticalDepth*1.6);}

// Cubic reconstruction at close range; bound each channel to the local cell extrema.
fn cubic(a:vec4<f32>, b:vec4<f32>, c:vec4<f32>, d:vec4<f32>, t:f32)->vec4<f32>{
  return b + 0.5*t*((c-a) + t*((2.0*a-5.0*b+4.0*c-d) + t*(3.0*(b-c)+d-a)));
}
fn scalarAt(c:vec2<i32>)->vec4<f32>{
  return textureLoad(inputScalars,clamp(c,vec2<i32>(0),vec2<i32>(textureDimensions(inputScalars))-1),0);
}
fn row(c:vec2<i32>, t:f32)->vec4<f32>{
  return cubic(scalarAt(c-vec2<i32>(1,0)),scalarAt(c),scalarAt(c+vec2<i32>(1,0)),scalarAt(c+vec2<i32>(2,0)),t);
}
@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputTexture);if(id.x>=size.x||id.y>=size.y){return;}
  let outputUv = (vec2<f32>(id.xy) + 0.5) / vec2<f32>(size);
  let uv = params.view.xy + (outputUv - 0.5) * params.view.z;
  let gridPos = clamp(uv * vec2<f32>(size) - 0.5, vec2<f32>(0), vec2<f32>(size - 1u));
  let lo = vec2<i32>(floor(gridPos));
  let hi = min(lo + 1, vec2<i32>(size) - 1);
  let f = fract(gridPos);
  let c = vec2<i32>(round(gridPos));
  var s = mix(mix(textureLoad(inputScalars,lo,0),textureLoad(inputScalars,vec2<i32>(hi.x,lo.y),0),f.x),
              mix(textureLoad(inputScalars,vec2<i32>(lo.x,hi.y),0),textureLoad(inputScalars,hi,0),f.x),f.y);
  if(params.view.z < 0.5){
    let reconstructed = cubic(row(lo-vec2<i32>(0,1),f.x),row(lo,f.x),row(lo+vec2<i32>(0,1),f.x),row(lo+vec2<i32>(0,2),f.x),f.y);
    let a=scalarAt(lo); let b=scalarAt(vec2<i32>(hi.x,lo.y)); let e=scalarAt(vec2<i32>(lo.x,hi.y)); let d=scalarAt(hi);
    s=mix(s,clamp(reconstructed,min(min(a,b),min(e,d)),max(max(a,b),max(e,d))),smoothstep(2.0,3.0,1.0/params.view.z));
  }
let u=0.5*(textureLoad(inputU,c,0).x+textureLoad(inputU,c+vec2<i32>(1,0),0).x);let v=0.5*(textureLoad(inputV,c,0).x+textureLoad(inputV,c+vec2<i32>(0,1),0).x);let velocity=vec2<f32>(u,v);let p=textureLoad(inputPressure,c,0).x;let divergence=textureLoad(inputDivergence,c,0).x;let sdf = mix(mix(textureLoad(inputSdf,lo,0).x,textureLoad(inputSdf,vec2<i32>(hi.x,lo.y),0).x,f.x),
                mix(textureLoad(inputSdf,vec2<i32>(lo.x,hi.y),0).x,textureLoad(inputSdf,hi,0).x,f.x),f.y);let mode=u32(max(params.render.z,0.0)+0.5);var color=vec3<f32>(0.0);if(mode==1u){let n=velocity/max(params.numerics.x*0.55,1.0);color=vec3<f32>(0.5+0.5*n.x,0.5+0.5*n.y,0.22+0.78*clamp(length(n),0.0,1.0));}else if(mode==2u){color=vec3<f32>(0.04,0.24,1.15)*clamp(s.x,0.0,1.0);}else if(mode==3u){color=palette(s.y/2.4);}else if(mode==4u){color=vec3<f32>(0.08,0.35,1.0)*clamp(s.w,0.0,1.0);}else if(mode==5u){color=vec3<f32>(clamp(s.z,0.0,1.0));}else if(mode==6u){let signal=clamp(p*0.12,-1.0,1.0);color=vec3<f32>(max(signal,0.0),0.04+0.16*(1.0-abs(signal)),max(-signal,0.0));}else if(mode==7u){let signal=clamp(divergence*0.18,-1.0,1.0);color=vec3<f32>(max(signal,0.0),0.03,max(-signal,0.0));}else if(mode==8u){let cell=max(params.grid.z,params.grid.w);let edgeW=max(cell*1.85,0.0022);let edge=1.0-smoothstep(0.0,edgeW*1.4,abs(sdf));let fill=1.0-smoothstep(-edgeW,edgeW,sdf);let solidBody=vec3<f32>(0.12,0.125,0.14);let solidEdge=vec3<f32>(0.92,0.62,0.28);color=mix(vec3<f32>(0.025,0.03,0.038),mix(solidBody,solidEdge,edge),max(fill,edge*0.85));}else if(mode==9u){let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;let courant=maximum*params.time.x/max(params.time.w,1e-4);color=mix(vec3<f32>(0.05,0.15,0.65),vec3<f32>(1.2,0.08,0.015),clamp(courant,0.0,1.0));}else{let cell=max(params.grid.z,params.grid.w);let edgeW=max(cell*1.85,0.0022);let fuel=max(s.x,0.0);let temp=max(s.y,0.0);let soot=clamp(s.z,0.0,1.0);let oxygen=clamp(s.w,0.0,1.0);let heat=smoothstep(0.08,0.34,temp);let reaction=clamp(min(fuel,oxygen)*heat*7.0,0.0,1.0);let emission=(palette(temp/2.35)*heat*(0.42+0.95*temp)+vec3<f32>(0.015,0.18,2.25)*reaction*(1.0-smoothstep(0.08,0.42,soot)))*max(params.render.x,0.0);let trans=exp(-max(params.render.y,0.0)*soot*5.5);let smokeCool=1.0-smoothstep(0.08,0.5,temp);var smokeColor=mix(vec3<f32>(0.028,0.031,0.036),vec3<f32>(0.062,0.071,0.086),smokeCool);let shadow=smokeSelfShadow(c,soot);let smokeLight=mix(1.0,0.28,(1.0-shadow)*smoothstep(0.025,0.55,soot));smokeColor*=smokeLight;let emissionVisibility=mix(1.0,0.1,smoothstep(0.1,0.72,soot));let vignette=max(1.0-0.55*length(uv-vec2<f32>(0.5)),0.22);var fluid=params.background.rgb*vignette*trans+smokeColor*(1.0-trans)+emission*emissionVisibility;let solidMask=1.0-smoothstep(-edgeW,edgeW,sdf);let edge=1.0-smoothstep(0.0,edgeW*1.25,abs(sdf));let solidBody=vec3<f32>(0.055,0.058,0.068);let solidEdge=vec3<f32>(0.42,0.28,0.12);var solid=solidBody+edge*solidEdge;
if(params.obstacleA.x==2.0 && solidMask>0.0){
  let angle=params.obstacleB.y;
  let n=vec2<f32>(-sin(angle),cos(angle));
  let mid=uv-n*dot(uv-params.obstacleA.yz,n);
  let offset=n*(params.obstacleA.w*params.obstacleB.x+2.0*cell);
  let above=scalarAt(vec2<i32>((mid+offset)*params.grid.xy)).y;
  let below=scalarAt(vec2<i32>((mid-offset)*params.grid.xy)).y;
  let heat=smoothstep(0.08,1.25,max(above,below));
  solid+=vec3<f32>(2.5*heat,0.43*heat*heat*heat,0.035*pow(heat,5.0));
}color=mix(fluid,solid,solidMask);}if(params.view.w > 0.5){
  let pixel=params.view.z*params.grid.z;
  let lines=abs(fract(uv*8.0+0.5)-0.5)/8.0;
  let edge=min(uv,vec2<f32>(1)-uv);
  let guide=max(0.45*(1.0-smoothstep(0.0,pixel,min(lines.x,lines.y))),1.0-smoothstep(pixel,2.5*pixel,min(edge.x,edge.y)));
  color=mix(color,vec3<f32>(0.35,0.65,0.78),guide);
}textureStore(outputTexture,vec2<i32>(id.xy),vec4<f32>(max(color,vec3<f32>(0.0)),1.0));}
