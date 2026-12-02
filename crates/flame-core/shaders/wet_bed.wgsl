@group(0) @binding(15) var bed:texture_2d<f32>;
@group(0) @binding(16) var bed_sampler:sampler;
fn bed_dry(point:vec2f)->f32 {
 let uv=(point-u.brushes[1].xz)/(2.0*max(u.brushes[2].xz,vec2f(1e-5)))+0.5;
 return textureSampleLevel(bed,bed_sampler,uv,0).r;
}
@compute @workgroup_size(64) fn react_wet(@builtin(global_invocation_id) id:vec3u) {
 if invocation_index(id)>=CELL_COUNT {return;}
 let q=coord(invocation_index(id),D);
 let p=tool_cell_world(q);
 textureStore(out_v,q,react_cell_tool(q,p,native_options.profiles,textureSampleLevel(noise,repeat_s,p*0.3,0).w,u.s2.y>0.0,vec2f(0),bed_dry(p.xz)));
}

fn tool_cell_world(q:vec3i)->vec3f {
 let uv=(vec3f(q)+0.5)*(vec3f(1.0)/vec3f(D));
 return fma(uv,SIZE,ORIGIN);
}

fn react_cell_tool(q:vec3i,p:vec3f,profiles:array<vec4f,8>,edge_noise:f32,oxygen:bool,wood_injection:vec2f,dry:f32)->vec4f {
 let s=textureLoad(b,q,0);let dt=u.clock.y;
 var fuel=max(s.x,0.0);var heat=max(s.y,0.0);var soot=max(s.z,0.0);
 let flicker_noise=textureSampleLevel(noise,repeat_s,p*2.5+vec3f(0,-u.clock.x*1.7,0),0).x*2.0-1.0;
 for(var slot=0u;slot<8u;slot++){
   let brush_info=u.brushes[slot*5];let rates=u.brushes[slot*5+4];let w=brush_weight(slot,p);let local_dry=select(1.0,dry,slot==0u);
   if brush_info.x<0.5 {fuel+=rates.x*profiled_weight(slot,p,w,profiles[slot],edge_noise)*local_dry*max(1.0+flicker_noise*brush_info.w,0.0)*dt;}
   if brush_info.x<0.5 || brush_info.x>2.5 {heat=max(heat,rates.y*w*local_dry);}
   if brush_info.x>1.5 && brush_info.x<2.5 {let quench=exp(-rates.z*w*dt);heat*=quench;fuel*=quench;}
 }
 fuel+=wood_injection.x;heat=max(heat,wood_injection.y);
 let gate=smoothstep(u.k0.y,u.k0.y+u.k0.z,heat);var burn=fuel*(1.0-exp(-u.k0.x*gate*dt));
 let demand=max(u.s2.y,1e-6);
 if oxygen { burn=min(burn,(1.0-clamp(s.w,0.0,1.0))/demand); }
 fuel-=burn;heat+=u.k0.w*burn;
 var spent=0.0;
 var formed=0.0;
 if oxygen {
   spent=min(1.0,s.w+demand*burn);
   formed=fuel*(1.0-exp(-u.s2.z*gate*spent*dt));
   fuel-=formed;
 }
 soot+=u.k1.x*(burn+formed);
 let reaction=burn/max(dt,1e-6);
 heat=heat/pow(1.0+3.0*u.k1.y*heat*heat*heat*dt,1.0/3.0);heat*=exp(-u.k1.z*dt);
 let oxidation=u.k1.w*smoothstep(u.k2.x,u.k2.x+0.4,heat)*select(1.0-smoothstep(0.0,u.k2.y,fuel),1.0-spent,oxygen);
 soot*=exp(-(u.k2.z+oxidation)*dt);fuel*=exp(-u.k2.w*dt);
 // C48 top sponge: soot fades over the top 2*cells cells.
 var soot_out=min(soot,4.0);
 if u.s1.w>0.0 {let width=u.s2.x*2.0;let ramp=select(0.0,1.0-smoothstep(0.0,width,f32(D.y)-0.5-f32(q.y)),width>0.0);soot_out*=exp(-u.s1.w*ramp*dt);}
 return vec4f(min(fuel,4.0),min(heat,4.0),soot_out,reaction)*(1.0-textureLoad(solid,q,0).r);
}
