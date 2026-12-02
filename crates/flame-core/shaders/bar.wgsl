struct Pose { center_angle: vec4f, shape: vec4f, origin: vec4f }
@group(0) @binding(0) var gas: texture_3d<f32>;
@group(0) @binding(1) var linear_clamp: sampler;
@group(0) @binding(2) var<uniform> pose: Pose;
@group(0) @binding(3) var<storage, read_write> heat: array<f32,24>;
var<workgroup> old: array<f32,24>;

@compute @workgroup_size(24)
fn integrate(@builtin(local_invocation_index) i: u32) {
    old[i] = heat[i];
    workgroupBarrier();
    let angle = pose.center_angle.w;
    let x = ((f32(i)+0.5)/12.0-1.0)*pose.shape.x;
    let center = pose.center_angle.xyz + vec3f(cos(angle),sin(angle),0)*x;
    let normal = vec3f(-sin(angle),cos(angle),0)*(pose.shape.y+2.0*pose.shape.z);
    let extent = vec3f(textureDimensions(gas))*pose.shape.z;
    let front = textureSampleLevel(gas,linear_clamp,(center+normal-pose.origin.xyz)/extent,0).y;
    let back = textureSampleLevel(gas,linear_clamp,(center-normal-pose.origin.xyz)/extent,0).y;
    let goal = smoothstep(0.1,1.25,max(front,back));
    let dt = pose.shape.w;
    let previous = old[i]+min(0.48,16.0*dt)*(old[max(i,1u)-1u]+old[min(i+1u,23u)]-2.0*old[i]);
    heat[i] = mix(previous,goal,1.0-exp(-dt/select(16.0,1.5,goal>previous)));
}
