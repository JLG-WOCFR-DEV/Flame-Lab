import * as THREE from 'three/webgpu';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createGpuRuntime} from '/src/gpu/createGpuRuntime.ts';
import {createSharedFlameEffect} from '/src/integration/SharedFlameEffect.ts';
import {DEFAULT_VOLUME_CONTROLS} from '/src/components/volumeControlConfig.ts';
import {decodeSceneConfiguration} from '/src/scene/sceneConfiguration.ts';
import {VOLUMETRIC_LAYER} from '/src/volume/volumeEngineConstants.ts';
const canvas=document.querySelector('canvas'),viewport=document.querySelector('#viewport'),status=document.querySelector('#status'),clock=document.querySelector('#clock');
const buttons=Object.fromEntries(['play','reset','export','remove','cancel'].map(k=>[k,document.querySelector('#'+k)]));
const runtime=await createGpuRuntime({onUnexpectedDeviceLoss:m=>status.textContent=m,onUncapturedError:m=>status.textContent=m});
// Only this host creates and disposes its renderer/device and animation loop.
const renderer=new THREE.WebGPURenderer({canvas,device:runtime.device,antialias:false,trackTimestamp:false});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.8;await renderer.init();
const scene=new THREE.Scene();scene.background=new THREE.Color('#151d25');const camera=new THREE.PerspectiveCamera(42,1,.1,100);camera.position.set(10,7,18);camera.lookAt(0,4,0);
const orbit=new OrbitControls(camera,canvas);orbit.target.set(0,4,0);orbit.update();
const floor=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.MeshStandardMaterial({color:0x252c34,roughness:.8}));floor.rotation.x=-Math.PI/2;scene.add(floor);
const cube=new THREE.Mesh(new THREE.BoxGeometry(1.5,3,1.5),new THREE.MeshStandardMaterial({color:0x728691,roughness:.55}));cube.position.set(3.5,1.5,-1.5);scene.add(cube,new THREE.AmbientLight(0xffffff,.5));const key=new THREE.SpotLight(0xffffff,320,30,Math.PI/3,.5,2);key.name='Host key light';key.position.set(3,8,6);key.target.position.set(0,3,0);key.castShadow=false;scene.add(key,key.target);
const resize=()=>{const r=viewport.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);camera.aspect=Math.max(1,r.width)/Math.max(1,r.height);camera.updateProjectionMatrix();};const observer=new ResizeObserver(resize);observer.observe(viewport);resize();
let effect=null,pending=null,controller=null,revision=0,lastPair=null,lastTime=null,disposed=false;
const state=(loading=false)=>{viewport.setAttribute('aria-busy',String(loading));buttons.cancel.hidden=!loading;for(const k of ['play','reset','export','remove'])buttons[k].disabled=loading||(k==='reset'?!lastPair:!effect);document.querySelector('#files').disabled=loading;buttons.play.textContent=effect&&!effect.status.paused?'Pause':'Lire';};
async function loadPair(json,bundle){
 const current=++revision;controller?.abort();const previous=pending;const abort=new AbortController();controller=abort;state(true);status.textContent='Vérification de la recette…';
 try{
  // Reject an invalid pair before removing the current effect or moving its camera.
  const decoded=await decodeSceneConfiguration(json,bundle,DEFAULT_VOLUME_CONTROLS);
  if(current!==revision||abort.signal.aborted)return;
  await previous?.catch(()=>{});if(current!==revision||abort.signal.aborted)return;
  const old=effect;effect=null;await old?.dispose();if(current!==revision||abort.signal.aborted)return;
  const config=decoded.configuration;
  camera.position.fromArray(config.camera.position);camera.fov=config.camera.fov;orbit.target.fromArray(config.camera.target);camera.updateProjectionMatrix();orbit.update();
  status.textContent='Chargement de la recette…';
  pending=createSharedFlameEffect({renderer,scene,camera,cameraTarget:orbit.target,device:runtime.device,capabilities:runtime.capabilities,defaultControls:DEFAULT_VOLUME_CONTROLS,configuration:json,bundle,signal:abort.signal});
  const loaded=await pending;if(current!==revision||abort.signal.aborted){await loaded.dispose();return;}effect=loaded;lastPair={json,bundle};status.textContent='Recette chargée en pause · feu et fumée réinitialisés.';
 }catch(e){if(current===revision)status.textContent=e.name==='AbortError'?'Chargement annulé · le décor reste disponible.':e.message;}
 finally{if(current===revision){controller=null;pending=null;state(false);}}
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
buttons.play.onclick=()=>{effect?.setPaused(!effect.status.paused);state(false);};buttons.reset.onclick=()=>lastPair&&loadPair(lastPair.json,lastPair.bundle);
buttons.remove.onclick=async()=>{const old=effect;effect=null;await old?.dispose();state(false);status.textContent='Effet retiré · le décor reste disponible.';};buttons.cancel.onclick=()=>controller?.abort();
buttons.export.onclick=async()=>{if(!effect)return;buttons.export.disabled=true;try{const a=await effect.exportConfiguration();download(a.bundle,a.bundleFileName);download(a.json,a.jsonFileName);status.textContent='Configuration préparée · conserver les deux fichiers ensemble.';}catch(e){status.textContent=e.message;}finally{state(false);}};
document.querySelector('#files').onchange=e=>{const files=[...e.target.files],json=files.find(f=>f.name.endsWith('.json')),bundle=files.find(f=>f.name.endsWith('.flame-scene'));if(files.length!==2||!json||!bundle){status.textContent='Sélectionner le JSON et un fichier .flame-scene.';return;}void loadPair(json,bundle);};
// Layer 10 is reserved during imports. Route the host light only while drawing,
// then restore its mask even if a render fails. No ownership/device change.
function renderEffect(){if(!effect)return;const mask=key.layers.mask;try{key.layers.enable(VOLUMETRIC_LAYER);effect.render();}finally{key.layers.mask=mask;}}
renderer.setAnimationLoop(time=>{if(disposed)return;const delta=lastTime===null?0:Math.max(0,(time-lastTime)/1000);lastTime=time;orbit.update();if(effect){effect.update(delta);renderEffect();clock.textContent=effect.status.simulationTime.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' s';}else renderer.render(scene,camera);});
window.integrationExample={renderer,scene,camera,runtime,get effect(){return effect;},loadPair,renderEffect,host:cube};
const base=new URL('../../integration-example/',document.baseURI);await loadPair(await(await fetch(new URL('flame-lab.config.json',base))).blob(),await(await fetch(new URL('scene.flame-scene',base))).blob());
window.addEventListener('pagehide',()=>{disposed=true;controller?.abort();renderer.setAnimationLoop(null);observer.disconnect();orbit.dispose();void(async()=>{await pending?.catch(()=>{});await effect?.dispose();floor.geometry.dispose();floor.material.dispose();cube.geometry.dispose();cube.material.dispose();key.dispose();renderer.dispose();runtime.device.destroy();})();},{once:true});
