// Fixed-role scalar scratch is free until the ordinary scalar transport starts.
struct SourceColors {
    weights:array<vec4f,8>, start:array<vec4u,2>, effect:array<vec4f,2>, step:vec4u
}
@group(0) @binding(15) var<uniform> colors:SourceColors;

// Soft-edged colour marks in world metres. Copper/red/violet/yellow use the
// authored brush. The two short events mark only gas that already emits light.
fn sphere_mark(p:vec3f,center:vec3f,r:f32,h:f32)->f32 {
    return 1.0-smoothstep(r-0.5*h,r+0.5*h,distance(p,center));
}
fn palette_weight(slot:u32,p:vec3f)->f32 {
    let effect=colors.effect[slot/4u][slot%4u];
    if effect<0.5 {return brush_weight(slot,p);}
    let age_steps=colors.step.x-colors.start[slot/4u][slot%4u];
    if age_steps>=30u {return 0.0;}
    let age=f32(age_steps)*u.clock.y;
    let a=u.brushes[5u*slot+1u];
    let b=u.brushes[5u*slot+2u];
    let shape=u.brushes[5u*slot].y;
    let center=select(a.xyz,(a.xyz+b.xyz)*0.5,shape>0.5 && shape<1.5);
    let h=u.clock.z;
    let r=max(1.25*h,a.w);
    if effect>1.5 {
        // A rising, expanding orange sphere, followed by its transported wake.
        let phase=age/0.5;
        let ball=center+vec3f(0,r*(0.5+3.0*phase),0);
        return (1.0-smoothstep(0.65,1.0,phase))*sphere_mark(p,ball,r*(0.55+1.35*phase),h);
    }
    var w=0.0;
    if age_steps<8u {w=brush_weight(slot,p);}
    let directions=array<vec3f,4>(vec3f(-1,1.8,0.2),vec3f(0.9,1.5,-0.4),
                                   vec3f(0.35,2.4,0.7),vec3f(-0.45,2.0,-0.8));
    let phase=2.0*age;
    let fade=1.0-smoothstep(0.45,1.0,phase);
    for(var i=0u;i<4u;i++) {
        let spark=center+r*(directions[i]*(2.2*phase)+vec3f(0,0.5-phase*phase,0));
        w=max(w,fade*sphere_mark(p,spark,max(0.85*h,0.14*r),h));
    }
    return w;
}
@compute @workgroup_size(64)
fn inject_species(@builtin(global_invocation_id) id:vec3u) {
    let i=invocation_index(id);
    if i>=CELL_COUNT {return;}
    let q=coord(i,D);
    var w=textureLoad(b,q,0)*exp(-vec4f(0.65,0.65,0.65,18.0)*u.clock.y);
    let p=world(uvw(q));
    for(var slot=0u; slot<8u; slot++) {
        let brush=u.brushes[5u*slot];
        let color=colors.weights[slot];
        if brush.x>=0.5 || brush.z<0.5 || u.brushes[5u*slot+4u].x<=0.0 || all(color==vec4f(0)) {continue;}
        w+=color*(12.0*u.clock.y*palette_weight(slot,p));
    }
    w=max(w,vec4f(0));
    // Half a binary16 ulp of headroom keeps the stored sum <= 1 after rounding.
    w*=min(1.0,0.9995/max(dot(w,vec4f(1)),1e-8));
    if w.w<1.0/65536.0 {w.w=0.0;}
    textureStore(out_v,q,select(w,vec4f(0),textureLoad(mask,q,0).r>0.5));
}
