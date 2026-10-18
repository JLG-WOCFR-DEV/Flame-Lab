import { createSceneLibrarySnapshot, sceneLibraryEntry, verifySceneLibraryAsset } from '/src/workbench/sceneLibrary.ts';
import { SCENE_LIBRARY_ASSETS } from '/src/workbench/sceneLibraryAssets.ts';
import { calibrationOptions, captureCalibration } from './flame-calibration-probes.mjs';

export async function saveGuidedSession(c) {
  await c.engine.prepareInteractiveMaterials();
  c.guidedInitial = await c.engine.exportSceneSessionSnapshot({includeFields:true,fieldMigrationMode:'stretch'});
  c.guidedInitialFields = await hashes(c);
}
async function hash(values) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', values))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
async function hashes(c) {
  return {dye:await hash(await c.read(c.engine.dyeA)),velocity:await hash(await c.read(c.engine.velocityA))};
}
export async function prepareGuided(c, kind, variant) {
  const metadata=SCENE_LIBRARY_ASSETS[kind], entry=sceneLibraryEntry(kind);
  const response=await fetch('/scene-library/'+metadata.fileName);
  if(!response.ok)throw new Error('Missing scene asset');
  const file=await verifySceneLibraryAsset(kind,await response.arrayBuffer());
  const base={...c.controls,qualityPolicy:'fixed',pressureIterations:c.profile.defaultPressureIterations,
    raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale};
  const snapshot=createSceneLibrarySnapshot(entry,base,c.quality,{id:'guided-'+kind+'-asset',files:[file]},'0.6.6-alpha.3');
  await c.engine.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:false,announce:false});
  Object.assign(c.controls,snapshot.document.controls);
  c.engine.applyControls({...c.controls},false);
  c.render=()=>{c.engine.applyControls({...c.controls},false);c.engine.renderPipeline.render();};
  c.engine.applyCameraPose({...entry.camera,freeFly:false});
  c.engine.setFlameOptions(calibrationOptions(variant));
  c.engine.setFlameRenderOptions({enabled:false,reconstruction:'linear',depthMode:'historical'});
  if(c.engine.curlNoiseDirty){await c.engine.renderer.computeAsync(c.engine.computeCurlNoisePass);c.engine.curlNoiseDirty=false;}
  c.calibration={kind,variant,step:0,dispatches:0,elapsedMs:0,emitting:true};
  c.guidedRecipe={asset:metadata,source:snapshot.document.emitters[0].settings,controls:{...c.controls}};
  await c.runtime.device.queue.onSubmittedWorkDone();
}
export async function advanceGuided(c,target) {
  const s=c.calibration,e=c.engine;
  if(!s||!Number.isInteger(target)||target<s.step||target>1440)throw new Error('Invalid guided checkpoint');
  const start=performance.now();
  while(s.step<target) {
    const next=e.simulationTime+1/120;
    e.processEmitterTimeline(c.controls,next);e.simulationTime=next;
    e.updateTemporalUniforms(next);e.updateCollisionMotionUniforms(1/120);
    s.dispatches+=e.encodeSimulationStep(c.controls);s.step++;
    e.updateEmitterLighting(c.controls,1/120);
    if(s.step===720){c.controls.emissionEnabled=false;e.applyControls({...c.controls},false);s.emitting=false;}
    if(s.step%12===0)await c.runtime.device.queue.onSubmittedWorkDone();
  }
  await c.runtime.device.queue.onSubmittedWorkDone();s.elapsedMs+=performance.now()-start;
}
export async function captureGuided(c) {
  const record=await captureCalibration(c);
  record.quality=c.quality;record.scene=c.engine.getEmitterSceneInfo();record.recipe=c.guidedRecipe;
  record.collision={status:c.engine.collisionStatus,enabled:c.controls.collisionsEnabled};
  // A fresh renderer tick prevents FRAME-cached PassNodes from reusing a prior capture.
  record.png=await new Promise((resolve,reject)=>requestAnimationFrame(()=>{
    try{c.engine.updateInteractionParticles(0);c.render();resolve(c.engine.canvas.toDataURL('image/png').split(',')[1]);}
    catch(error){reject(error);}
  }));
  return record;
}
export async function restoreGuidedSession(c) {
  c.engine.setFlameOptions({enabled:false,activeBox:false});
  await c.engine.restoreSceneSessionSnapshot(c.guidedInitial,{replaceExisting:true,restoreFields:true,announce:false});
  Object.assign(c.controls,c.guidedInitial.document.controls);
  const fields=await hashes(c);
  return {sceneRestored:JSON.stringify(c.engine.getEmitterSceneInfo().emitters.map(e=>e.id))===JSON.stringify(c.guidedInitial.document.emitters.map(e=>e.id)),
    fieldsRestored:JSON.stringify(fields)===JSON.stringify(c.guidedInitialFields),fields,
    transientLifeRestored:false,transientLifePolicy:'cleared; portable snapshot has no life channel'};
}
