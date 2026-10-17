import{createChallengeSnapshot}from'/src/challenges/challengeScenes.ts';
import{runBakeCheckpointCase}from'./flame-bake-checkpoint-probes.mjs';
import{runCancellableBakeTick}from'/src/volume/bakeCancellation.ts';
import{ensureInteractionParticlePool}from'/src/volume/engine/volumeInteractionOps.ts';
const check=(ok,message)=>{if(!ok)throw Error(message);};
export async function probeChallengeBake(c){const e=c.engine,result=await runBakeCheckpointCase(c,'active-challenge',{
 failures:false,sequenceOptions:{frameCount:2,startTime:.25,fps:4,seed:20261017},prepareCase:async()=>{
  e.clearInteractionParticlePool();e.challengeSerial=0;
  const snapshot=createChallengeSnapshot('three-logs',c.controls,c.quality,'qa');snapshot.document.controls.embers=0;Object.assign(c.controls,snapshot.document.controls);await e.restoreSceneSessionSnapshot(snapshot);await e.prepareInteractiveMaterials();ensureInteractionParticlePool(e);check(e.prepareChallenge('three-logs'),'Challenge not prepared');check(e.beginChallenge(),'Challenge did not begin');e.igniteEmitter('challenge-log-1-v1');
  for(let i=0;i<30;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});
  check(e.challengeRun.phase==='running'&&e.challengeRun.progress===1,'Expected one lit log in an active attempt');e.uRenderFrameIndex.value=20261010%65536;e.renderPipeline.render();
 },
});check(result.before.cpu.challengeRun?.progress===1,'No active challenge in checkpoint');return{...result,imagesIdentical:result.beforeImage===result.afterImage,scope:'Real bake and twelve-step future with a live challenge. No awards during offline replay; CPU run restored with fields.'};}
