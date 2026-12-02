// Vertex coordinates are blade-local. The simulation owns both bound buffers.
struct ToolPose { center: vec4f, shape: vec4f, origin: vec4f }
@group(1) @binding(1) var<uniform> tool: ToolPose;
@group(1) @binding(2) var<storage, read> temperatures: array<f32>;
@vertex fn tool_vertex(v:Vertex)->Fragment {
    let c=cos(tool.center.w); let s=sin(tool.center.w);
    let r=mat3x3f(vec3f(c,s,0),vec3f(-s,c,0),vec3f(0,0,1));
    let p=tool.center.xyz+r*v.position;
    return Fragment(frame.projection*frame.view*vec4f(p,1),p,(frame.view*vec4f(r*v.normal,0)).xyz,v.color);
}
fn glow(p:Fragment)->vec3f {
    let depth=arrayLength(&temperatures)/24u;
    let size=vec2u(24,depth);
    let xy=clamp(p.color.xy*vec2f(size)-0.5,vec2f(0),vec2f(size-1u));
    let a=vec2u(xy); let b=min(a+1u,size-1u); let f=fract(xy);
    let lower=mix(temperatures[a.y*24u+a.x],temperatures[a.y*24u+b.x],f.x);
    let upper=mix(temperatures[b.y*24u+a.x],temperatures[b.y*24u+b.x],f.x);
    let h=mix(lower,upper,f.y)*p.color.z;
    return vec3f(2.5*h,0.43*pow(h,3),0.035*pow(h,5));
}
@fragment fn tool_field(p:Fragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
    return field_shade(p,front,material.color.rgb,glow(p));
}
@fragment fn tool_point(p:Fragment,@builtin(front_facing) front:bool)->@location(0) vec4f {
    return point_shade(p,front,material.color.rgb,glow(p));
}
