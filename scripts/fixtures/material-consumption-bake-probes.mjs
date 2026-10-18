import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {decodeVolumeSceneBundle} from '/src/scene/scenePersistence.ts';

/** A real portable object at mid-consumption, then an intra-engine checkpoint. */
export async function probeMaterialConsumptionBake(c){
 const e=c.engine,blob=await(await fetch('/artifacts/plan-codex-2026-10-16/4.3/native-three/teapot-mid.flame-scene')).blob();
 const presentation=()=>({camera:{world:e.camera.matrixWorld.elements,inverse:e.camera.matrixWorldInverse.elements,projection:e.camera.projectionMatrix.elements,quaternion:e.camera.quaternion.toArray()},
  tones:[...e.woodVfxPresentation.bindings.values()].flatMap(b=>b.tones.map(t=>({color:t.material.color.toArray(),emissive:t.material.emissive?.toArray(),intensity:t.material.emissiveIntensity,roughness:t.material.roughness,metalness:t.material.metalness,char:t.charNode?.value,heat:t.heatNode?.value}))) });
 let presentationBefore,presentationAfter;const originalBake=e.bakeDeterministicFlipbook;
 e.bakeDeterministicFlipbook=async function(...args){presentationBefore=structuredClone(presentation());const result=await originalBake.apply(this,args);presentationAfter=structuredClone(presentation());return result;};
 try{
 const result=await runBakeCheckpointCase(c,'material-consumption',{
  failures:false,sequenceOptions:{frameCount:2,startTime:.2,fps:4,seed:20261017},
  prepareCase:async()=>{
   e.clearInteractionParticlePool();
   const snapshot=await decodeVolumeSceneBundle(blob,c.controls);
   // Match the native import choice: retain the two fields on the same grid.
   snapshot.document.fieldMigrationMode='stretch';
   Object.assign(snapshot.document.controls,{paused:true,qualityPolicy:'fixed',temporalDenoise:false});
   Object.assign(c.controls,snapshot.document.controls);
   await e.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:true,announce:false});
   e.applyControls(c.controls,true);
   e.applyCameraPose({position:[5,4,8],target:[0,1.7,0],fov:40,freeFly:false});
   const r=[...e.emitters.values()][0],s=r?.woodVfxState;
   if(!s||s.logs.length!==1||!(s.logs[0].stock>0&&s.logs[0].stock<s.logs[0].initialStock))throw Error('Mid-consumption stock missing');
   e.uRenderFrameIndex.value=20261010%65536;
   // Admit a presented scene, as the native paused capture does; the first
   // render also initializes the renderer's object matrices and material graph.
   e.renderPipeline.render();
  },
 });
 return {...result,presentationBefore,presentationAfter,imagesIdentical:result.beforeImage===result.afterImage,claim:'CPU material stock/char/heat and native GPU checkpoint restored, twelve-step continuation exact inside this engine. Portable bundle restores its two primary fields only.'};
 }finally{e.bakeDeterministicFlipbook=originalBake;}
}
