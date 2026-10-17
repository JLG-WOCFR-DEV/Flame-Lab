import {prepareCandle} from './candle-look-probes.mjs';
export async function captureMatchAtlas(c){
 const e=c.engine;
 await prepareCandle(c,1,{controls:{showEmitterMeshes:false,temporalDenoise:false,raySteps:96,renderScale:1,denoise:true,denoiseStrength:.4}});
 // The recipe deliberately restores visible wax. Hide only its presentation
 // after recipe resolution; sampling still uses the same original catalog.
 c.controls.showEmitterMeshes=false;c.controls.showEmitterWireframe=false;e.applyControls({...c.controls},false);e.syncEmitterPresentation();
 const source=[...e.emitters.values()][0].emissionWorldCenter.clone();
 const distance=4,fov=30,worldHeight=2*distance*Math.tan(fov*Math.PI/360),targetY=source.y+.6;
 e.applyCameraPose({position:[source.x,targetY,source.z+distance],target:[source.x,targetY,source.z],fov,freeFly:false});
 const recipeControls={...c.controls},sidecarCamera=e.getCameraPose();
 const artifact=await e.bakeDeterministicFlipbook({frameCount:16,fps:10,columns:4,startTime:3,seed:20261017,alphaThreshold:.025});
 const raw=new Uint8Array(await artifact.blob.arrayBuffer());let binary='';for(let i=0;i<raw.length;i+=32768)binary+=String.fromCharCode(...raw.subarray(i,i+32768));
 return {atlas:btoa(binary),sidecar:{...artifact.sidecar,method:'candle-rendered-match-atlas-v1',origin:'first-party Flame Lab CANDLE_RECIPE; no reference-video pixels',recipeControls,sidecarCamera,source:source.toArray(),worldSize:[worldHeight,worldHeight],anchor:[.5,(worldHeight/2-.6)/worldHeight],matchScale:.4,qualifiedPhysics:false}};
}
