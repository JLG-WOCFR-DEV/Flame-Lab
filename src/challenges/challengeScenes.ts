import type {VolumeControls,VolumeQuality,VolumeSceneSessionSnapshot,VolumeSceneEmitterSnapshot} from '../types.ts';
import {VOLUME_SCENE_SCHEMA_VERSION} from '../scene/sceneDocument.ts';
import {createEmitterSettingsFromControls,sanitizeEmitterSettings} from '../volume/multiEmitter.ts';
import {createSurfaceMaterialAuthorState} from '../interactions/materialPresets.ts';
import {MATERIAL_VFX_SOURCE_METHOD} from '../interactions/woodVfxSource.ts';
import {VOLUME_FLOOR_Y} from '../volume/domain.ts';
import {VOLUME_QUALITY_PROFILES} from '../volume/quality.ts';
import {CHALLENGE_IDS,challengeTargetIds,type ChallengeId} from './challengeModel.ts';

export function challengeCamera(id:ChallengeId){return{position:[4,VOLUME_FLOOR_Y+(id==='crate-teapot'?3.4:3.7),7] as const,target:[0,VOLUME_FLOOR_Y+1.1,0] as const,fov:40,freeFly:false};}
/** A playable Bois variant: three independent built-in logs, without changing the four-log library asset. */
export function createChallengeSnapshot(id:ChallengeId,base:VolumeControls,quality:VolumeQuality,appVersion:string):VolumeSceneSessionSnapshot {
 if(!CHALLENGE_IDS.includes(id))throw Error('Défi inconnu.');const crate=id==='crate-teapot',water=id==='water-ten';
 const controls:VolumeControls={...base,qualityPolicy:'fixed',temporalDenoise:VOLUME_QUALITY_PROFILES[quality].defaultTemporalDenoise,paused:true,emissionEnabled:true,simulationSpeed:1,timelineEnabled:false,timelineClearEnabled:false,
  miniatureDomain:false,domainWidth:8,domainHeight:6,domainDepth:8,domainCenterX:0,domainCenterZ:0,domainBottomOffset:0,studioScale:2,isolateVolumeBackground:true,
  autoRotateEmitter:false,motionBoost:0,windStrength:0,cameraFollowEmitter:false,collisionsEnabled:false,collisionMotionMode:'static',collisionSourceMode:'all',flowForces:[],
  temperature:12,smokeDensity:6,surfaceEmissionRate:1.6,fireLifespan:.7,smokeLifespan:2.5,buoyancy:3,turbulence:3,
  showEmitterMeshes:true,showEmitterWireframe:false,showDomainBounds:false,showFloorGrid:false,showWorldAxes:false,debugView:'beauty',diagnosticGrid:false,
  fireColorMode:'blackbody',blackbodyTemperatureK:3800,fireIntensity:24,exposure:1.05,glowSpread:4.2,teapotEmissive:0,pointLightIntensity:8,flickerAmount:1,keyLightIntensity:65,embers:.4};
 const make=(emitterId:string,slot:number,source:'box'|'teapot'|'cylinder',name:string,position:readonly[number,number,number],scale:readonly[number,number,number],burnSeconds:number):VolumeSceneEmitterSnapshot=>({
  id:emitterId,slot,source,assetId:null,name,selectedPrimitiveIds:source==='teapot'?['0-Teapot-combustible-surface/group-0/material-0']:Array.from({length:source==='box'?6:3},(_,i)=>`0-Primitive-${source}-combustible-surface/group-${i}/material-${i}`),
  material:createSurfaceMaterialAuthorState('wood-v1'),settings:sanitizeEmitterSettings({...createEmitterSettingsFromControls(controls),surfaceSampleCount:256,timelineEnabled:false,ignitionDuration:.2,extinctionDuration:.3,
   woodVfxSource:{method:MATERIAL_VFX_SOURCE_METHOD,burnSeconds,staggerSeconds:0,coolingSeconds:water ? .5 : 2}}),
  lifecycle:water?'burning':'off',envelope:water?1:0,transform:{position,scale,quaternion:source==='cylinder'?[0,0,-Math.SQRT1_2,Math.SQRT1_2]:[0,0,0,1]},timelineIgniteTriggered:false,timelineExtinguishTriggered:false,
 });
 const emitters=crate?[make('challenge-crate-v1',0,'box','Caisse',[-1.4,VOLUME_FLOOR_Y,0],[1.25,1,1.25],8),make('challenge-teapot-v1',1,'teapot','Théière',[1.6,VOLUME_FLOOR_Y,0],[.8,.8,.8],12)]:
  challengeTargetIds(id).map((key,i)=>make(key,i,'cylinder',`Bûche ${i+1}`,[-1.08,VOLUME_FLOOR_Y+.275,(i-1)*1.05],[.5,1.6,.5],30));
 return{assets:[],document:{kind:'flame-lab-volume-scene',schemaVersion:VOLUME_SCENE_SCHEMA_VERSION,appVersion,savedAt:new Date().toISOString(),quality,
  realism:{requested:'visual-vfx-v1',modelVersion:'visual-vfx-v1'},fieldMigrationMode:'reset',controls,simulationTime:0,timelineClearTriggered:false,selectedEmitterId:emitters[0].id,emitters}};
}
