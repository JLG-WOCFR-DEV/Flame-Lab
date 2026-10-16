import { prepareGuided, advanceGuided } from './flame-guided-probes.mjs';
import { runBakeCheckpointCase } from './flame-bake-checkpoint-probes.mjs';

async function prepareLitWood(c) {
  await prepareGuided(c,'bois','off');
  Object.assign(c.controls,{flickerAmount:1,pointLightIntensity:8,temporalDenoise:false,volumeShadows:'off',paused:true});
  c.engine.applyControls({...c.controls});
  await advanceGuided(c,360);
  c.engine.updateEmitterLighting(c.controls,0);
  c.engine.uRenderFrameIndex.value=20261016%65536;
}

export async function probeFlickerBake(c) {
  await c.engine.prepareInteractiveMaterials();
  return runBakeCheckpointCase(c,'bois',{cache:false,failures:false,prepareCase:()=>prepareLitWood(c),
    sequenceOptions:{frameCount:2,startTime:3,fps:4,seed:20261016}});
}

/** Explicit QA-only point-shadow trial; production does not enable these maps. */
export async function probeFlickerShadow(c) {
  await c.engine.prepareInteractiveMaterials();await prepareLitWood(c);
  const e=c.engine,renderer=e.renderer;
  const measure=()=>new Promise((resolve,reject)=>{
    let warm=60,previous,start;const intervals=[];
    renderer.setAnimationLoop(now=>{
      try{
        e.renderPipeline.render();
        if(warm-->0)return;
        start??=now;if(previous!==undefined)intervals.push(now-previous);previous=now;
        if(now-start<10000)return;
        renderer.setAnimationLoop(null);
        const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];
        resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});
      }catch(error){renderer.setAnimationLoop(null);reject(error);}
    });
  });
  const off=await measure();
  const before=e.canvas.toDataURL('image/png').split(',')[1];
  const sources=[...e.emitters.values()];
  const active=sources.reduce((best,r)=>!best||r.envelope>best.envelope?r:best,null);
  if(!active)throw Error('No light for shadow trial');
  renderer.shadowMap.enabled=true;renderer.shadowMap.transmitted=false;
  e.floor.receiveShadow=e.studioRoom.receiveShadow=true;
  for(const record of sources){record.pointLight.castShadow=record===active;
    record.root.traverse(object=>{if(object.isMesh)object.castShadow=true;});}
  active.pointLight.shadow.mapSize.set(512,512);
  active.pointLight.shadow.camera.near=.1;active.pointLight.shadow.camera.far=Math.max(1,active.pointLight.distance);
  active.pointLight.shadow.bias=-.0005;active.pointLight.shadow.normalBias=.02;
  const on=await measure();
  const after=e.canvas.toDataURL('image/png').split(',')[1];
  const map=active.pointLight.shadow.map;
  return {method:'one-opaque-point-light-shadow-trial-v1',quality:c.quality,off,on,beforeImage:before,afterImage:after,
    shadowCasters:sources.filter(r=>r.pointLight.castShadow).length,mapSize:active.pointLight.shadow.mapSize.toArray(),
    actualMap:map?{width:map.width,height:map.height,depth:map.depth}:null,
    volumeShadow:e.volumeShadowMesh.castShadow,viewport:[e.canvas.width,e.canvas.height],
    scope:'QA only, paused wood fields, one 512 point-shadow light; no production map enabled'};
}
