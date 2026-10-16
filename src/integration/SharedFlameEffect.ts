import type { GpuCapabilitySnapshot, VolumeControls } from '../types';
import { VolumeFireEngine } from '../volume/VolumeFireEngine';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { SIMULATION_STEP, MAX_SIMULATION_STEPS } from '../volume/volumeEngineConstants';
import { assertSharedVolumeContext, type SharedVolumeContext } from '../volume/sharedVolumeContext';
import { decodeSceneConfiguration } from '../scene/sceneConfiguration';
import { flamethrowerFillLight } from '../interactions/interactionStroke';

const leases = new WeakSet<object>();
function cancelled(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException('Initialisation Flame Lab annulée.', 'AbortError'); }
export interface SharedFlameEffectOptions extends SharedVolumeContext {
  device: GPUDevice;
  capabilities: GpuCapabilitySnapshot;
  defaultControls: VolumeControls;
  configuration: Blob;
  bundle: Blob;
  signal?: AbortSignal;
  onPhase?: (phase: 'validated' | 'initialized' | 'restored') => void;
}
/** One effect per renderer. No new renderer/device, event loop, resize owner or persistent asset store. */
export async function createSharedFlameEffect(options: SharedFlameEffectOptions) {
  cancelled(options.signal);
  if (leases.has(options.renderer)) throw new Error('Ce renderer possède déjà un effet Flame Lab ou une initialisation en cours.');
  assertSharedVolumeContext(options, options.device, options.renderer.domElement);
  leases.add(options.renderer);
  let engine: VolumeFireEngine | null = null;
  let published = false;
  try {
    const decoded = await decodeSceneConfiguration(options.configuration, options.bundle, options.defaultControls);
    cancelled(options.signal); options.onPhase?.('validated'); cancelled(options.signal);
    const snapshot = decoded.snapshot;
    // The host owns its camera. The exported pose is available in configuration
    // and may be applied explicitly by the host before creating the effect.
    delete snapshot.cameraPose;
    engine = new VolumeFireEngine({canvas: options.renderer.domElement, device:options.device,
      quality:snapshot.document.quality,profile:VOLUME_QUALITY_PROFILES[snapshot.document.quality],
      capabilities:options.capabilities,initialControls:snapshot.document.controls,
      initialBackgroundColor:undefined,onStatus:undefined,onEmitterInfo:undefined,onEmitterTransformStart:undefined,
      sharedContext:{renderer:options.renderer,scene:options.scene,camera:options.camera,cameraTarget:options.cameraTarget}});
    await engine.initialize(); cancelled(options.signal); options.onPhase?.('initialized'); cancelled(options.signal);
    await engine.prepareInteractiveMaterials(); cancelled(options.signal);
    await engine.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false}); cancelled(options.signal);
    engine.setFlameOptions(decoded.configuration.look.flame);
    engine.setFlameRenderOptions(decoded.configuration.look.optics);
    engine.setFlamePostEmissionFusion(decoded.configuration.look.postEmissionFusion);
    await engine.setFlameSceneLightOptions({enabled:decoded.configuration.look.sceneLights}); cancelled(options.signal);
    if(decoded.configuration.heldInteraction)engine.queueInteractionStroke(structuredClone(decoded.configuration.heldInteraction));
    // The surrounding scene supplies its scenery and environment. Source
    // models, film overlays and source point lights remain part of the effect.
    if(engine.floor)engine.floor.visible=false;
    if(engine.studioRoom)engine.studioRoom.visible=false;
    if(engine.ambientLight)engine.ambientLight.intensity=0;
    if(engine.hemiLight)engine.hemiLight.intensity=0;
    if(engine.keyLight)engine.keyLight.intensity=0;
    engine.scene.visible=true;
    await engine.prewarmRenderPipeline(); cancelled(options.signal);
    options.onPhase?.('restored'); cancelled(options.signal);
    let live: VolumeFireEngine | null = engine, accumulator=0, droppedSimulationSeconds=0, disposal:Promise<void>|null=null;
    const current=()=>{if(!live||live.disposed)throw new Error('Effet Flame Lab détruit.');return live;};
    const advance=(e:VolumeFireEngine)=>{const controls=e.controlsSnapshot,t=e.simulationTime+SIMULATION_STEP;
      if(e.domainPressureDirty){e.renderer.compute(e.clearPressurePass);e.domainPressureDirty=false;}
      if(e.curlNoiseDirty){if((controls.turbulence??0)>1e-4)e.renderer.compute(e.computeCurlNoisePass);e.curlNoiseDirty=false;}
      e.processEmitterTimeline(controls,t);e.simulationTime=t;e.applyScriptedRigidMotionAtTime(t);e.updateTemporalUniforms(t);
      e.updateCollisionMotionUniforms(SIMULATION_STEP);e.encodeSimulationStep(controls);
      e.updateEmitterLighting(controls,SIMULATION_STEP);e.updateInteractionParticles(SIMULATION_STEP);
      if(e.interactionFillLight){const pose=e.interactionSustainStroke?flamethrowerFillLight(e.interactionSustainStroke):null;
        if(pose){e.interactionFillLight.position.set(pose.x,pose.y,pose.z);e.interactionFillLight.distance=pose.distance;e.interactionFillLight.intensity=pose.intensity;}
        else e.interactionFillLight.intensity=Math.max(0,e.interactionFillLight.intensity*Math.exp(-SIMULATION_STEP*5));}};
    const api={
      get configuration(){return structuredClone(decoded.configuration);},
      get status(){const e=current();return {simulationTime:e.simulationTime,droppedSimulationSeconds,paused:e.controlsSnapshot.paused,rendererShared:e.renderer===options.renderer,deviceShared:e.device===options.device,root:e.scene};},
      setPaused(paused:boolean){const e=current();e.controlsSnapshot={...e.controlsSnapshot,paused};accumulator=0;},
      advanceSteps(count=1){const e=current();if(!Number.isSafeInteger(count)||count<0||count>2400)throw new Error('Nombre de pas hors budget.');for(let i=0;i<count;i++)advance(e);},
      update(elapsedSeconds:number){const e=current();if(!Number.isFinite(elapsedSeconds)||elapsedSeconds<0)throw new Error('Durée de frame invalide.');if(e.controlsSnapshot.paused){accumulator=0;return 0;}
        const speed=e.controlsSnapshot.simulationSpeed;
        accumulator+=Math.min(.05,elapsedSeconds)*speed;droppedSimulationSeconds+=Math.max(0,elapsedSeconds-.05)*speed;
        const count=Math.min(MAX_SIMULATION_STEPS,e.profile.maxSimulationSubsteps,Math.floor((accumulator+1e-12)/SIMULATION_STEP));
        for(let i=0;i<count;i++)advance(e);accumulator=Math.max(0,accumulator-count*SIMULATION_STEP);
        const droppedSteps=Math.floor((accumulator+1e-12)/SIMULATION_STEP);droppedSimulationSeconds+=droppedSteps*SIMULATION_STEP;accumulator=Math.max(0,accumulator-droppedSteps*SIMULATION_STEP);return count;},
      render(){const e=current();e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;if(!e.renderPipeline)throw new Error('Pipeline Flame Lab absent.');e.renderPipeline.render();},
      exportConfiguration(){return current().exportSceneConfiguration();},
      async dispose(){if(disposal)return disposal;const e=live;live=null;e?.scene.removeFromParent();
        disposal=(async()=>{try{await options.device.queue.onSubmittedWorkDone();}finally{e?.dispose();leases.delete(options.renderer);}})();return disposal;},
    };
    published=true;
    return api;
  } finally {
    if(!published){engine?.scene.removeFromParent();try{await options.device.queue.onSubmittedWorkDone();}finally{engine?.dispose();leases.delete(options.renderer);}}
  }
}
export type SharedFlameEffect = Awaited<ReturnType<typeof createSharedFlameEffect>>;
