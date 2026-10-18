import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, LinearSRGBColorSpace, NoToneMapping } from 'three/webgpu';
import { Fn, If, float, instanceIndex, textureStore, vec4 } from 'three/tsl';
import { opaqueRaySegmentFraction } from '/src/volume/render/volumeRayBounds.ts';
import { markFlameOpticalFieldReady } from '/src/volume/engine/volumeFlameOpticalOps.ts';
import { opticalFieldHashes } from './flame-optical-probes.mjs';
export const depthFieldHashes = opticalFieldHashes;

export async function depthFractionProbes(c) {
  const cases = [[0,-10,-3,.3], [0,-10,-20,1], [0,-10,1,0], [-2,-10,-3,.125],
    [0,-.00001,-.000005,.5], [0,0,-1,1]];
  const node = Fn(() => {
    const start = float(0).toVar(), end = float(0).toVar(), opaque = float(0).toVar();
    cases.forEach((v,i) => If(instanceIndex.equal(i), () => { start.assign(v[0]); end.assign(v[1]); opaque.assign(v[2]); }));
    textureStore(c.engine.flameSource, c.engine.getVoxelCoord(instanceIndex),
      vec4(opaqueRaySegmentFraction(start, end, opaque, { float, If }), 0, 0, 0)).toWriteOnly();
  })().compute(cases.length).setName('validation/opaque-ray-depth-fraction');
  await c.compute(node);
  const actual = await c.read(c.engine.flameSource);
  return cases.map((v,i) => ({ startViewZ:v[0], endViewZ:v[1], opaqueViewZ:v[2], expected:v[3], gpu:actual[i] }));
}

export async function prepareDepthScene(c) {
  const e = c.engine;
  e.reset(); e.clearEmitterScene(); e.floor.visible = false; e.studioRoom.visible = false;
  Object.assign(c.controls, { emissionEnabled:false, fireIntensity:0, compositeMode:'transmittance',
    paused:true, raySteps:40, renderScale:.42, denoise:false, bloom:false, temporalDenoise:false,
    sharpen:false, volumeShadows:'off', showFloorGrid:false, showDomainBounds:false,
    showEmitterWireframe:false, showWorldAxes:false });
  e.renderer.toneMapping = NoToneMapping; e.renderer.outputColorSpace = LinearSRGBColorSpace;
  e.setViewportBackgroundColor('#ffffff'); e.applyControls(c.controls, true);
  e.renderPipeline.needsUpdate = true;
  e.setFlameOptions({ enabled:true, activeBox:false });
  c.seed(e.dyeA, [0,0,0,0]); c.seed(e.flameA, 1);
  await c.compute(e.downsampleCoarseDensityPass); markFlameOpticalFieldReady(e);
  e.setFlameRenderOptions({ enabled:true, opacity:.15, brightness:0, reconstruction:'linear', depthMode:'historical' });
  const material = new MeshBasicNodeMaterial({ color:0xffffff });
  const geometry = new PlaneGeometry(e.volumeWorldSize.x * 20, e.volumeWorldSize.y * 20);
  const plane = new Mesh(geometry, material); plane.name = 'explicit-depth-fixture';
  e.materials.push(material); e.geometries.push(geometry); e.scene.add(plane);
  const [x,y,z] = e.volumeCenter.toArray(), [sx,sy,sz] = e.volumeWorldSize.toArray();
  const lower = z-sz/2, upper = z+sz/2;
  c.depthFixture = { plane, sigma:.15, cases:[
    { name:'outside-front', cameraZ:upper+2, planeZ:upper+.5 },
    { name:'outside-middle', cameraZ:upper+2, planeZ:z },
    { name:'outside-behind', cameraZ:upper+2, planeZ:lower-1 },
    { name:'inside-near', cameraZ:z, planeZ:z-1 },
    { name:'inside-behind', cameraZ:z, planeZ:lower-1 },
    { name:'near-inside-thin', cameraZ:upper-.05, planeZ:upper-.3 },
    { name:'on-box-face', cameraZ:upper, planeZ:upper-1 },
  ].map(item => ({ ...item, camera:{ position:[x,y,item.cameraZ],target:[x,y,lower-2],fov:35,freeFly:false },
    visibleLength:Math.max(0, Math.min(item.cameraZ,upper)-Math.max(item.planeZ,lower)) })),
    center:[x,y,z],size:[sx,sy,sz] };
  await c.runtime.device.queue.onSubmittedWorkDone();
  return { sigma:.15, domain:{center:[x,y,z],size:[sx,sy,sz]}, cases:c.depthFixture.cases,
    fields:await opticalFieldHashes(c), memory:{...e.renderer.info.memory} };
}
export async function depthCase(c, name, mode, scale) {
  const e = c.engine, f = c.depthFixture, item = f.cases.find(item => item.name===name);
  if (!item) throw new Error('Unknown depth case');
  c.controls.renderScale = scale;
  e.applyControls(c.controls, true);
  f.plane.position.set(f.center[0],f.center[1],item.planeZ);
  e.applyCameraPose(item.camera);
  e.setFlameRenderOptions({ enabled:mode!=='clear', depthMode:mode==='camera-forward'?'camera-forward':'historical' });
  // One fresh Three frame per image; no hidden PassNode reuse between variants.
  await new Promise((resolve,reject) => {
    const timeout=setTimeout(() => {e.renderer.setAnimationLoop(null);reject(new Error('Depth render tick timed out'));},10000);
    e.renderer.setAnimationLoop(() => {
      e.renderer.setAnimationLoop(null); clearTimeout(timeout);
      try {
        // applyControls deliberately restores ACES for the app. This explicit
        // analytic fixture overrides it after controls, at the actual tick.
        e.renderer.toneMapping = NoToneMapping;
        e.renderer.outputColorSpace = LinearSRGBColorSpace;
        e.renderPipeline.needsUpdate = true;
        e.renderPipeline.render(); resolve();
      } catch(error) { reject(error); }
    });
  });
  await c.runtime.device.queue.onSubmittedWorkDone();
  const camera=e.getCameraPose(),rayDirection=e.camera.getWorldDirection(new Vector3()).toArray();
  // Orbit's polar limit can adjust the requested horizontal camera. Use the
  // actual centre ray, not the nominal cameraZ, in the optical reference.
  const lower=f.center[2]-f.size[2]/2,upper=f.center[2]+f.size[2]/2;
  const visibleLength=Math.max(0,Math.min(camera.position[2],upper)-Math.max(item.planeZ,lower))/Math.abs(rayDirection[2]);
  return { name,mode,scale,camera,rayDirection,planeZ:item.planeZ,visibleLength,
    expectedTransmission:Math.exp(-f.sigma*visibleLength),optical:e.getFlameRenderState(),
    pixels:[e.canvas.width,e.canvas.height],memory:{...e.renderer.info.memory} };
}
export async function finishDepthScene(c) {
  const fields=await opticalFieldHashes(c);
  c.engine.scene.remove(c.depthFixture.plane);
  // Geometry/material remain in the engine's ownership lists until dispose.
  c.engine.setFlameRenderOptions({enabled:false,depthMode:'historical'});
  return {fields,depthMode:c.engine.flameRenderOptions.depthMode};
}

export async function prepareDepthEmission(c) {
  const e = c.engine;
  c.controls.fireIntensity = 10;
  e.applyControls(c.controls, true); e.setViewportBackgroundColor('#000000');
  c.depthFixture.plane.material.color.set(0x000000);
  c.seed(e.dyeA, [0,8,0,0]);
  await c.compute(e.downsampleCoarseDensityPass);
  e.setFlameRenderOptions({enabled:true,opacity:.15,brightness:4});
  return opticalFieldHashes(c);
}

export async function benchmarkDepthCase(c, name) {
  const {benchmarkRenderModes}=await import('./flame-reconstruction-probes.mjs');
  await depthCase(c,name,'historical',.42);
  return {name,...await benchmarkRenderModes(c,{method:'held-field-depth-queue-bracket-v1',
    modes:['historical','camera-forward'],configure:depthMode=>c.engine.setFlameRenderOptions({enabled:true,depthMode})})};
}
