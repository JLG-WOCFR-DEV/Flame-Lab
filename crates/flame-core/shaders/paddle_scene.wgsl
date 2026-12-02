// Vertex coordinates are blade-local. The simulation owns both bound buffers.
struct ToolPose { center: vec4f, shape: vec4f, origin: vec4f }
@group(1) @binding(1) var<uniform> tool: ToolPose;
@group(1) @binding(2) var temperatures: texture_2d<f32>;
@vertex fn tool_vertex(v:Vertex)->Fragment {
    let c=cos(tool.center.w); let s=sin(tool.center.w);
    let r=mat3x3f(vec3f(c,s,0),vec3f(-s,c,0),vec3f(0,0,1));
    let p=tool.center.xyz+r*v.position;
    return Fragment(frame.projection*frame.view*vec4f(p,1),p,(frame.view*vec4f(r*v.normal,0)).xyz,v.color);
}
fn glow(p:Fragment)->vec3f {
    let h=textureSample(temperatures,linear_s,p.color.xy).r*p.color.z;
    return vec3f(2.5*h,0.43*pow(h,3),0.035*pow(h,5));
}
@fragment fn tool_field(p:Fragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
    return field_shade(p,front,material.color.rgb,glow(p));
}
@fragment fn tool_point(p:Fragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
    return point_shade(p,front,material.color.rgb,glow(p));
}
