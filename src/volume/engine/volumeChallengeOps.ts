import {advanceChallenge,beginChallenge,createChallengeRun,challengeTargetIds,CHALLENGE_IDS,type ChallengeId,type ChallengeObservation} from '../../challenges/challengeModel.ts';
import {resetWoodVfxSources} from '../woodVfxSourceOps.ts';
import type {VolumeEngineCoreHost} from './volumeEngineHost';

export function observeChallenge(host:VolumeEngineCoreHost):ChallengeObservation {
 const records=[...host.emitters.values()].sort((a,b)=>a.slot-b.slot);
 // Logical edits use a micro-unit transform signature; repeated quaternion
 // normalization during a bake restore must not impersonate a user edit.
 const rounded=(values:number[])=>values.map(n=>Math.round(n*1e6)/1e6);
 return {time:host.simulationTime,sceneKey:JSON.stringify(records.map(r=>[r.id,r.catalog.source,r.settings,r.material,rounded(r.root.position.toArray()),rounded(r.root.quaternion.toArray()),rounded(r.root.scale.toArray())])),
  emitters:records.map(r=>({id:r.id,active:r.envelope>.03&&r.lifecycle!=='off',started:r.woodVfxState?.started??false,
   stock:r.woodVfxState?.logs.reduce((s,l)=>s+l.stock,0)??NaN,initialStock:r.woodVfxState?.logs.reduce((s,l)=>s+l.initialStock,0)??NaN,
   heat:Math.max(0,...(r.woodVfxState?.logs.map(l=>l.heat)??[]))}))};
}
export const volumeChallengeOps={
 prepareChallenge(this:VolumeEngineCoreHost,id:ChallengeId):boolean {
  if(!CHALLENGE_IDS.includes(id)||this.disposed||this.gpuDeviceLost||this.bakeCaptureInProgress||this.snapshotCaptureInProgress)return false;
  const ids=[...challengeTargetIds(id),...(id==='crate-teapot'?['challenge-teapot-v1']:[])];
  if(this.simulationTime!==0||this.emitters.size!==ids.length||ids.some(key=>!this.emitters.has(key)))return false;
  try{this.setInteractiveMaterialsEnabled(true);resetWoodVfxSources(this);this.challengeRun=createChallengeRun(id,++this.challengeSerial,observeChallenge(this));return true;}catch{return false;}
 },
 beginChallenge(this:VolumeEngineCoreHost):boolean {
  return Boolean(this.challengeRun&&beginChallenge(this.challengeRun,observeChallenge(this)));
 },
 getChallengeState(this:VolumeEngineCoreHost){
  if(this.bakeCaptureInProgress||this.snapshotCaptureInProgress)return undefined;
  return this.challengeRun?structuredClone(this.challengeRun):null;
 },
 advanceChallengeStep(this:VolumeEngineCoreHost):void {
  if(!this.challengeRun||this.bakeCaptureInProgress||this.snapshotCaptureInProgress)return;
  if(['ready','warming','running'].includes(this.challengeRun.phase))advanceChallenge(this.challengeRun,observeChallenge(this));
 },
};
export function attachVolumeChallengeOps(target:{prototype:Record<string,unknown>}):void {Object.assign(target.prototype,volumeChallengeOps);}
