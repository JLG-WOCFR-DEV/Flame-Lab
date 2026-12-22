// Edited by hand since C205; its former source, shaders/react_obstacle.slang, stayed with the legacy.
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
@group(0) @binding(1) var inputScalars: texture_2d<f32>;
@group(0) @binding(2) var inputSdf: texture_2d<f32>;
@group(0) @binding(3) var cflMaximum: texture_2d<f32>;
@group(0) @binding(4) var outputScalars: texture_storage_2d<rgba16float, write>;

// Without an obstacle the field is 1 everywhere (obstacle_sdf.wgsl): do not read it.
fn sdfAt(c: vec2<i32>) -> f32 { if (params.obstacleA.x == 0.0) { return 1.0; } return textureLoad(inputSdf, c, 0).x; }

fn effectiveDt()->f32{let maximum=textureLoad(cflMaximum,vec2<i32>(0),0).x;return params.time.x*min(1.0,params.time.w/max(maximum*params.time.x,1e-6));}

@compute @workgroup_size(8,8,1)
fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let size=textureDimensions(outputScalars);if(id.x>=size.x||id.y>=size.y){return;}let c=vec2<i32>(id.xy);if(sdfAt(c)<0.0){textureStore(outputScalars,c,vec4<f32>(0.0,0.0,0.0,1.0));return;}var q=textureLoad(inputScalars,c,0);var fuel=max(q.x,0.0);var temperature=max(q.y,0.0);var soot=max(q.z,0.0);var oxygen=clamp(q.w,0.0,1.0);let dt=effectiveDt();let ignition=smoothstep(0.10,0.34,temperature);let available=min(fuel,oxygen);let reacted=min(available,available*(1.0-exp(-max(params.chemistry.x,0.0)*ignition*dt)));fuel-=reacted;oxygen-=reacted;temperature+=reacted*max(params.chemistry.y,0.0);let richness=fuel/max(oxygen+0.04,0.04);soot+=reacted*mix(0.08,0.55,smoothstep(0.65,2.4,richness));let cooling=max(params.chemistry.z,0.0);temperature=max(temperature-cooling*temperature*dt-cooling*0.035*pow(temperature,4.0)*dt,0.0);soot*=exp(-(0.045+0.25*oxygen*ignition)*dt);oxygen=mix(oxygen,1.0,1.0-exp(-0.035*dt));textureStore(outputScalars,c,vec4<f32>(clamp(fuel,0.0,1.5),clamp(temperature,0.0,3.0),clamp(soot,0.0,1.0),clamp(oxygen,0.0,1.0)));}
