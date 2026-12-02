struct Pose { center_angle: vec4f, shape: vec4f, origin: vec4f, velocity: vec4f, jet_start: vec4f, jet_end: vec4f, water: vec4f }
@group(0) @binding(0) var gas: texture_3d<f32>;
@group(0) @binding(1) var linear_clamp: sampler;
@group(0) @binding(2) var<uniform> pose: Pose;
@group(0) @binding(3) var<storage, read_write> heat: array<f32>;
var<workgroup> old: array<f32,24>;

@compute @workgroup_size(24)
fn integrate(@builtin(local_invocation_index) i: u32, @builtin(workgroup_id) group: vec3u) {
    let cell = group.x*24u+i;
    let depth = arrayLength(&heat)/24u;
    old[i] = heat[cell];
    workgroupBarrier();
    let angle = pose.center_angle.w;
    let x = ((f32(i)+0.5)/12.0-1.0)*pose.shape.x;
    let center = pose.center_angle.xyz + vec3f(cos(angle),sin(angle),0)*x + vec3f(0,0,((f32(group.x)+0.5)/f32(depth)*2.0-1.0)*pose.origin.w);
    let normal = vec3f(-sin(angle),cos(angle),0)*(pose.shape.y+2.0*pose.shape.z);
    let extent = vec3f(textureDimensions(gas))*pose.shape.z;
    let front = textureSampleLevel(gas,linear_clamp,(center+normal-pose.origin.xyz)/extent,0).y;
    let back = textureSampleLevel(gas,linear_clamp,(center-normal-pose.origin.xyz)/extent,0).y;
    let goal = smoothstep(0.1,1.25,max(front,back));
    let dt = pose.shape.w;
    let previous = old[i]+select(0.0,1.0,depth==1u)*min(0.48,16.0*dt)*(old[max(i,1u)-1u]+old[min(i+1u,23u)]-2.0*old[i]);
    let axis = pose.jet_end.xyz-pose.jet_start.xyz;
    let along = clamp(dot(center-pose.jet_start.xyz,axis)/max(1e-8,dot(axis,axis)),0.0,1.0);
    let reach = mix(pose.jet_start.w,pose.jet_end.w,along)+pose.shape.y;
    let wet = (1.0-smoothstep(reach*0.5,reach,distance(center,pose.jet_start.xyz+along*axis)))*pose.water.x;
    let wet_goal = goal*(1.0-wet);
    let seconds = select(select(5.0,16.0,depth==1u),1.5,wet_goal>previous);
    // On Metal the TSL paddle storage texture drops the low mantissa bits at publication.
    // Keep the 24-section bar on its qualified rounding path.
    let value = mix(previous,wet_goal,mix(1.0-exp(-dt/seconds),1.0-exp(-dt/0.35),wet));
    let bits = pack2x16float(vec2f(value,0.0));
    let rounded = unpack2x16float(bits).x;
    heat[cell] = unpack2x16float(bits - select(0u,1u,depth > 1u && rounded > value)).x;
}
