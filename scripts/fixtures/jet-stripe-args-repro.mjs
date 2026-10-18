import { Fn, vec2 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
export async function reproduceStripeArguments(c,mode){
 const e=c.engine,m=e.volumeMaterial,original=m.scatteringEmissiveNode;
 e.setFlameRenderOptions({enabled:true,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
 const badFilm=args=>original({...args,flameOpticalSample:vec2(1,0)});
 m.scatteringEmissiveNode=mode==='bad'?Fn(args=>original(args).sub(badFilm(args))):Fn(({positionRay,volumeSample,flameOpticalSample})=>original({positionRay,volumeSample,flameOpticalSample}).sub(original({positionRay,volumeSample,flameOpticalSample:vec2(1,0)})));
 m.customProgramCacheKey=()=> 'validation/stripe-argument-repro-'+mode;m.needsUpdate=true;
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);await driver.freeze();
 try{await driver.render(()=>e.renderPipeline.render());await c.runtime.device.queue.onSubmittedWorkDone();}finally{await driver.release();}
}
