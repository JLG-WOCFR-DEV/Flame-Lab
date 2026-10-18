import {createSourceRecipeSnapshot,sourceRecipeCamera} from '/src/workbench/sourceRecipes.ts';
import {readBakeSourceProvenance} from '/src/volume/bakeSourceProvenance.ts';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
const check=(ok,message)=>{if(!ok)throw new Error(message)};
async function prepare(c,id,_cache){
 const e=c.engine;e.clearInteractionParticlePool();const snapshot=createSourceRecipeSnapshot(id,c.controls,c.quality,'directional checkpoint qualification');
 Object.assign(snapshot.document.controls,{qualityPolicy:'fixed',adaptiveSimulationQuality:false,pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,denoise:c.profile.defaultDenoise,bloom:c.profile.defaultBloom,sharpen:c.profile.defaultSharpen});
 Object.assign(c.controls,snapshot.document.controls);await e.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false});e.applyCameraPose({...sourceRecipeCamera(id),freeFly:false});
 e.setFlameOptions({enabled:true,lifespanSeconds:1,smokePerSecond:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:true});
 e.setFlameRenderOptions({enabled:true,opacity:.4,brightness:1,reconstruction:'linear',depthMode:'historical'});await e.setFlameSceneLightOptions({enabled:false});e.setFlamePostEmissionFusion(false);e.setFlameBoundsFusion(false);
 if(e.curlNoiseDirty){await runCancellableBakeTick(e.renderer,undefined,()=>e.renderer.compute(e.computeCurlNoisePass));e.curlNoiseDirty=false;}
 // The continuation for impulse crosses its actual event at t=2, rather than
 // verifying a checkpoint in an interval where that force never acts.
 const steps=id==='impulse'?234:30;
 for(let i=0;i<steps;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});
 await c.runtime.device.queue.onSubmittedWorkDone();await e.renderer.resolveTimestampsAsync('compute');e.uRenderFrameIndex.value=20261011%65536;
}
export async function directionalBakeCase(c,id,{long=false,failures=true}={}){
 const result=await runBakeCheckpointCase(c,id,{cache:false,failures,prepareCase:prepare,sequenceOptions:long?{frameCount:24,startTime:.5,fps:2,seed:20261011}:{frameCount:2,startTime:1,fps:4,seed:20261011}});
 const source=readBakeSourceProvenance(result.manifest.controlsFingerprint,c.controls);check(source?.schemaVersion===1,'Missing versioned source provenance');check(source.document.simulationTime===0,'Provenance describes the held state rather than the cold bake');
 const emitter=source.document.emitters[0],held=result.before.cpu.document.emitters[0];check(JSON.stringify(emitter.settings)===JSON.stringify(held.settings),'Baked source settings differ from the held recipe');check(emitter.settings.directionalSource,'Directional source disappeared from metadata');
 check(JSON.stringify(source.document.controls.flowForces)===JSON.stringify(result.before.cpu.controls.flowForces),'Named force missing from metadata');
 if(id==='impulse')check(result.before.cpu.time<2&&result.futureAfterBake.cpu.time>2,'Continuation did not cross impulse');
 result.allocatedTextures=Object.keys(result.before.fields).filter(key=>['velocityA','velocityB','dyeA','dyeB','dyeMacCormack','divergence','pressureA','pressureB','flameA','flameB','flameSource','curlNoise','coarseDensity'].includes(key));result.sourceProvenance=source;result.longSequence=long;result.scope='four source recipes, GPU-resident same-engine checkpoint, explicit phases; no portable checkpoint, physical or FPS qualification';return result;
}
