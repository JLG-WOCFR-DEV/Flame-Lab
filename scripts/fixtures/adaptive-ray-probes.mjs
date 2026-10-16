import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4 } from 'three/tsl';
import { AdaptiveRayLightingModel, AdaptiveRayVolumeMaterial } from './AdaptiveRayLightingModel.ts';
import { SAFE_SPATIAL_JITTER } from '/src/volume/engine/volumeRenderOps.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
import { benchmarkRenderModes } from './flame-reconstruction-probes.mjs';
const check = (v, m) => { if (!v) throw new Error(m); };
export function createAdaptiveRay(c) {
  const m = c.engine.volumeMaterial;
  check(m.flameCompositeMode === 'transmittance' && m.flameSampleNode && m.flameOpticalNode, 'Pinned medium API absent');
  const setup = m.setupLightingModel, ownSetup = Object.hasOwn(m, 'setupLightingModel');
  const key = m.customProgramCacheKey, ownKey = Object.hasOwn(m, 'customProgramCacheKey'), offset = m.offsetNode;
  const nodes = [m.flameSampleNode, m.flameOpticalNode, m.scatteringNode, m.scatteringEmissiveNode];
  const range = c.profile.cheapVolumeSampling ? SAFE_SPATIAL_JITTER : 1;
  const restore = () => {
    if (ownSetup) m.setupLightingModel = setup; else delete m.setupLightingModel;
    if (ownKey) m.customProgramCacheKey = key; else delete m.customProgramCacheKey;
    m.offsetNode = offset;
    for (const n of ['flameRefinementEnabled','flameRefinementOffsetRange','flameRefinementJitterSpan','flameRefinementThreshold']) delete m[n];
    m.needsUpdate = true;
  };
  return { configure(mode) {
    restore();
    if (mode === 'adaptive') {
      m.flameRefinementEnabled = true; m.flameRefinementOffsetRange = range;
      m.flameRefinementJitterSpan = .1; m.flameRefinementThreshold = .00001;
      m.setupLightingModel = () => new AdaptiveRayLightingModel();
    } else if (mode === 'matched-double' || mode === 'centred') m.offsetNode = offset.div(range).clamp(0,1).mul(mode === 'centred' ? .1 : .2).add(mode === 'centred' ? .45 : .4);
    else check(['original','double','reference128','return'].includes(mode), 'Invalid refinement mode');
    if (['adaptive','matched-double','centred'].includes(mode)) m.customProgramCacheKey = function () { return key.call(this) + ':validation-adaptive-ray:' + mode; };
    m.needsUpdate = true;
  }, restore, status() { return { setupRestored: m.setupLightingModel === setup, offsetRestored: m.offsetNode === offset,
    keyRestored: ownKey ? m.customProgramCacheKey === key : !Object.hasOwn(m,'customProgramCacheKey'),
    nodesPreserved: nodes.every((n,i) => n === [m.flameSampleNode,m.flameOpticalNode,m.scatteringNode,m.scatteringEmissiveNode][i]) }; } };
}

export async function adaptiveRayNumeric(c) {
  const renderer = c.engine.renderer;
  const target = new THREE.RenderTarget(33,33,{type:THREE.FloatType,depthBuffer:false,samples:0});
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45,1,.1,20);
  camera.position.set(0,0,5); camera.lookAt(0,0,0); camera.updateMatrixWorld(true);
  const m = new AdaptiveRayVolumeMaterial({side:THREE.BackSide,blending:THREE.NoBlending,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  m.flameCompositeMode = 'transmittance'; m.offsetNode = float(.5);
  m.flameBoundsMinNode = vec3(-1); m.flameBoundsMaxNode = vec3(1); m.flameOpticalActiveNode = float(1);
  const geometry = new THREE.BoxGeometry(2,2,2), mesh = new THREE.Mesh(geometry,m); scene.add(mesh);
  const previous = renderer.getRenderTarget(), colour = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha();
  const driver = new FrozenRendererFrames(renderer,() => c.engine.disposed || c.engine.gpuDeviceLost);
  const records = [], work = []; let targetDisposed = 0, materialDisposed = 0, geometryDisposed = 0;
  target.addEventListener('dispose',() => targetDisposed++); m.addEventListener('dispose',() => materialDisposed++); geometry.addEventListener('dispose',() => geometryDisposed++);
  await driver.freeze();
  try {
    const shots = async () => { const result = []; for (let i=0;i<2;i++) {
      await driver.render(() => { renderer.setRenderTarget(target); renderer.setClearColor(0,0); renderer.clear(); renderer.render(scene,camera); });
      const rgba = await renderer.readRenderTargetPixelsAsync(target,16,16,1,1);
      check(rgba instanceof Float32Array && rgba.length===4 && rgba.every(Number.isFinite),'Invalid float attachment'); result.push(Array.from(rgba));
    } return result; };
    for (const field of ['constant','quadratic']) for (const sigma of [0,.2,2]) for (const mask of ['empty','full','slab']) for (const mode of ['coarse4','uniform8','adaptive4']) {
      m.steps = mode === 'uniform8' ? 8 : 4; m.flameRefinementEnabled = mode === 'adaptive4';
      m.flameRefinementThreshold = 3; m.flameRefinementOffsetRange = 1; m.flameRefinementJitterSpan = 0; m.flameRefinementDebug = false;
      m.flameSampleNode = Fn(({positionRay}) => vec4(0,0,0,mask === 'full' ? 4 : mask === 'slab' ? positionRay.z.abs().lessThan(.5).select(4,0) : 0));
      m.flameOpticalNode = Fn(() => vec2(1,sigma)); m.scatteringNode = Fn(() => vec3(0));
      m.scatteringEmissiveNode = Fn(({positionRay}) => vec3(2,1,.5).mul(field === 'constant' ? 1 : positionRay.z.mul(positionRay.z).add(1)));
      m.customProgramCacheKey = () => 'validation-adaptive-numeric:'+[field,sigma,mask,mode].join(':'); m.needsUpdate = true;
      records.push({field,sigma,mask,mode,length:2,macroSteps:m.steps,shots:await shots()});
      if (field === 'constant' && sigma === 0) {
        m.flameRefinementDebug = true; m.customProgramCacheKey = () => 'validation-adaptive-work:'+mask+':'+mode; m.needsUpdate=true;
        work.push({mask,mode,shots:await shots()});
      }
    }
  } finally { renderer.setRenderTarget(previous); renderer.setClearColor(colour,alpha); await driver.release(); scene.remove(mesh); target.dispose(); m.dispose(); geometry.dispose(); }
  check(c.errors.length===0,c.errors.join(';'));
  return {records,work,cleanup:{targetDisposed,materialDisposed,geometryDisposed},scope:{syntheticEmissionLaw:true,syntheticFuelActivityMask:true,physicalQualification:false,workCountsForSelectedSyntheticRayOnly:true}};
}

export async function captureAdaptiveRay(c,target) {
  const e = c.engine; await advanceSourceLook(c,Math.round(target*120-e.simulationTime*120));
  e.setFlameRenderOptions({enabled:true,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
  const controls={...c.controls}, clock=e.simulationTime, camera=e.getCameraPose(), before=await temperatureFieldHashes(c), seed=e.uRenderFrameIndex.value;
  const variant=createAdaptiveRay(c), driver=new FrozenRendererFrames(e.renderer,() => e.disposed || e.gpuDeviceLost), records=[];
  await driver.freeze();
  try {
    for(const mode of ['original','double','matched-double','centred','adaptive','reference128','return']) {
      const steps=mode==='reference128'?128:mode.includes('double')?80:40;
      c.controls={...c.controls,raySteps:steps};e.applyControls(c.controls,false);variant.configure(mode);
      const shots=[];
      for(let i=0;i<2;i++) {
        let png,frame,calls;
        await driver.render(() => {e.uRenderFrameIndex.value=202;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});
        await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Stale refinement frame');shots.push({png,frame,calls});
      }
      records.push({mode,requestedSteps:steps,effectiveSteps:e.lastEffectiveRaySteps,materialSteps:e.volumeMaterial.steps,
        maxIntegratedSamples:mode==='adaptive'?80:steps,maxVolumeSamplerInvocations:mode==='adaptive'?120:steps,
        shots,targets:{scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]},optics:e.getFlameRenderState()});
    }
  } finally {variant.restore();c.controls=controls;e.applyControls(c.controls,false);e.uRenderFrameIndex.value=seed;await driver.release();}
  const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock&&JSON.stringify(e.getCameraPose())===JSON.stringify(camera),'Held refinement state changed');
  return {target,clock,camera,records,fieldHashesBefore:before,fieldHashesAfter:after,status:variant.status(),errors:[...c.errors]};
}

export async function costAdaptiveRay(c) {
  const e=c.engine, controls={...c.controls}, clock=e.simulationTime, camera=e.getCameraPose(), before=await temperatureFieldHashes(c), seed=e.uRenderFrameIndex.value, v=createAdaptiveRay(c);
  let result, after;
  try {
    result=await benchmarkRenderModes(c,{method:'held-adaptive-ray-whole-render-frame-cost-v1',modes:['original','double','adaptive','return'],rounds:3,framesPerWindow:40,warmupFrames:8,maxFramesPerSegment:20,
      configure(mode){c.controls={...c.controls,raySteps:mode==='double'?80:40};e.applyControls(c.controls,false);v.configure(mode);},
      beforeFrame(){e.uRenderFrameIndex.value=202;},
      afterWindow(mode,round){return {mode,round,simulationTime:e.simulationTime,memory:{...e.renderer.info.memory},targets:{scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]},effectiveSteps:e.lastEffectiveRaySteps,errors:[...c.errors]};}});
  } finally {v.restore();c.controls=controls;e.applyControls(c.controls,false);e.uRenderFrameIndex.value=seed;
    after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock&&JSON.stringify(e.getCameraPose())===JSON.stringify(camera),'Cost changed held state');check(c.errors.length===0,c.errors.join(';'));}
  return {...result,fieldHashesBefore:before,fieldHashesAfter:after,camera,clock,status:v.status(),scope:'Held development render frame including original pipeline; same-queue span includes gaps, no simulation or native/app FPS claim'};
}
