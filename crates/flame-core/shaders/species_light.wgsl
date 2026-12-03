// Specialization of fire_block for coloured emitters. Evaluate each fine
// cell before averaging: averaging temperature first would erase colour mixing.
fn species_block(c:vec3u)->FireBlock {
    let s=domain.block;
    let fine=textureDimensions(scalars);
    var rgb=vec3f(0);
    var sigma=0.0;
    var cover=0.0;
    var n=0.0;
    for(var i=0u;i<s*s*s;i++) {
        let p=c*s+coord(i,vec3u(s));
        if any(p>=fine) {continue;}
        let cell=textureLoad(scalars,p,0);
        let solid=clamp(textureLoad(solids,p,0).r,0.0,1.0);
        let soot=max(cell.z,0.0);
        let extinction=look.smoke.x*soot;
        sigma+=extinction;
        cover+=solid;
        n+=1.0;
        if solid>=1.0 || (cell.y<=look.emission.w && cell.w<=0.0) {continue;}
        let uv=clamp((look.emission.y+max(cell.y,0.0)*look.emission.z-800.0)/5700.0,0.0,1.0);
        let chroma=textureSampleLevel(lut,linear_s,vec2f(uv,0.5),0).rgb;
        rgb+=(1.0-solid)*species_source(chroma,cell.y,soot,cell.w,look.emission,look.gas,
            look.smoke.xy,look.blue_color.xyz,textureLoad(species,p,0));
    }
    let tau=sigma/n*domain.origin_cell.w;
    let escape=select(1.0-tau*0.5,(1.0-exp(-tau))/max(tau,1e-3),tau>1e-3);
    return FireBlock(min(vec3f(60000),rgb*(escape/n)),cover/n,tau);
}
