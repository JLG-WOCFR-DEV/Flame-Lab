// Appended to the native C138 module. Alpha stores centre-to-face transmission.
@compute @workgroup_size(64)
fn inject_smoke(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(output_a);
    if id.x>=count(dims) {return;}
    let c=coord(id.x,dims);
    let fire=fire_block(c);
    let open=1.0-clamp(fire.coverage*f32(domain.block),0.0,1.0);
    textureStore(output_a,c,vec4f(fire.rgb,sqrt(open)*exp(-0.5*fire.optical_depth)));
}

// Gather emitted light once. Half a cell at each endpoint and whole intervening
// cells extinguish each straight path. The quadrature weights sum to one.
@compute @workgroup_size(64)
fn propagate_smoke(@builtin(global_invocation_id) id:vec3u) {
    let dims=textureDimensions(output_a);
    if id.x>=count(dims) {return;}
    let receiver=vec3i(coord(id.x,dims));
    let local=textureLoad(emission,receiver,0);
    var rgb=0.25*local.rgb*local.a;
    for(var face=0u;face<6u;face++) {
        var direction=vec3i(0);
        direction[face/2u]=select(-1,1,face%2u==1u);
        var transmission=local.a;
        var weight=0.4/6.0;
        for(var distance=1;distance<=4;distance++) {
            let at=receiver+distance*direction;
            if any(at<vec3i(0)) || any(at>=vec3i(dims)) {break;}
            let source=textureLoad(emission,at,0);
            transmission*=source.a;
            rgb+=weight*transmission*source.rgb;
            transmission*=source.a;
            weight*=0.5;
        }
    }
    textureStore(output_a,receiver,vec4f(rgb,0.0));
}
