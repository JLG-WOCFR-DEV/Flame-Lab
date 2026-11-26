/** Reference capture: real TS core scene, volume never composed. No src mutations. */
import * as THREE from 'three/webgpu';
import { pass, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FlameCore } from '../../src/core/FlameCore.ts';
const q=new URLSearchParams(location.search),preset=q.get('preset')??'bois',decor=q.get('gltf');
const core=await FlameCore.create({canvas:document.querySelector('canvas'),tier:'M',preset,maxPixelRatio:1});
core.stop();core.solver.simulationTime=8;core.updateFireLight();
let model;
if(decor) {
  const candle=decor==='bougie';
  model=(await new GLTFLoader().loadAsync(`/scene-library/${candle?'bougie-v1':'piece-v2'}.gltf`)).scene;
  model.scale.set(...(candle?[0.11,0.088,0.11]:[0.45,0.45,0.45]));model.position.set(...(candle?[0,0,0]:[-0.81,-0.054,0.5625]));
  model.traverse(o=>{if(o.isMesh){const ms=Array.isArray(o.material)?o.material:[o.material];if(ms.every(m=>m.transparent&&m.opacity===0))o.visible=false;}});
  core.setExtraProps([model]);core.setCameraPose(candle?{position:[0.21,0.14,0.3],target:[0,0.055,0],fov:38}:{position:[0.65,1.2,3.3],target:[-0.45,0.58,0.25],fov:48});
  // Orbit damping after setCameraPose must settle before matching native matrices.
  core.controls.enableDamping=false;core.controls.update();
}
const scenePass=pass(core.scene,core.camera);
const pipeline=new THREE.RenderPipeline(core.renderer);pipeline.outputNode=vec4(scenePass.rgb,1);
pipeline.render();await core.renderer.backend.device.queue.onSubmittedWorkDone();
window.__C42__={ready:true,three:THREE.REVISION,preset,decor,camera:core.getCameraPose(),fire:{position:core.fireLight.position.toArray(),intensity:core.fireLight.intensity},
  async capture(){if(document.hidden)throw Error('C42 reference tab hidden');pipeline.render();await core.renderer.backend.device.queue.onSubmittedWorkDone();return core.renderer.domElement.toDataURL('image/png');},
  dispose(){pipeline.dispose();scenePass.dispose();core.dispose();model?.traverse(o=>{o.geometry?.dispose();if(o.material){for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();}});}};
