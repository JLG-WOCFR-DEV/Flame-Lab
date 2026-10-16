/** Coarse GPU reduction stays on the active device. No normal readback. */
import * as THREE from 'three/webgpu';
import {Fn,If,Loop,float,floatBitsToUint,instanceIndex,instancedArray,int,invocationLocalIndex,storage,texture3D,uint,uniform,vec3,vec4,workgroupArray,workgroupBarrier} from 'three/tsl';
import type {TslNode} from './volumeEngineHost';
import {SCENE_LIGHT_GRID,SCENE_LIGHT_SLOTS,FLAME_SCENE_LIGHT_METHOD,FLAME_SCENE_LIGHT_DEFAULTS,sanitizeFlameSceneLightOptions,sceneLightHistoryBlend} from '../flameSceneLightModel';
import type {FlameSceneLightOptions} from '../flameSceneLightModel';
import {VOLUMETRIC_LAYER} from '../volumeEngineConstants';
type Light = THREE.PointLight & {colorNode?:TslNode};
type RecordLight = {id:string;slot:number;root:THREE.Object3D;pointLight:Light};
interface Host {
  assertAlive():void;disposed?:boolean;initialized?:boolean;
  renderer:any;emitters:Map<string,RecordLight>;emitterOrder:string[];
  volumeWorldSize:THREE.Vector3;uVolumeWorldSize:TslNode;uVolumeCenter:TslNode;
  volumeMaterial:{scatteringEmissiveNode:TslNode;flameOpticalNode:TslNode};dyeA:TslNode;
  simulationTime:number;controlsSnapshot:any;flameRenderOptions?:unknown;flameFieldReady?:boolean;
  sceneLightCache?:Cache;flameSceneLightOptions?:FlameSceneLightOptions;
  updateEmitterLighting(controls:unknown,delta:number):number;
}
interface Cache {
  options:FlameSceneLightOptions;generation:number;compiled:boolean;signature:string;lastStep:number;lastTime:number;dirty:boolean;
  ready:TslNode;gain:TslNode;strength:TslNode;blend:TslNode;anchors:TslNode;partials:TslNode;result:TslNode;read:TslNode;
  partialPass:TslNode;resolvePass:TslNode;updates:number;skips:number;ownedBytes:number;disposed:boolean;
  attached:Map<RecordLight,number>;
}
const samples=SCENE_LIGHT_GRID.reduce((a,b)=>a*b,1),blocks=samples/64;
function createCache(host:Host):Cache {
  if(typeof host.renderer.backend.destroyAttribute!=='function')throw new Error('Libération des buffers indisponible dans Three.js épinglé.');
  const anchors=instancedArray(SCENE_LIGHT_SLOTS,'vec4'),partials=instancedArray(SCENE_LIGHT_SLOTS*blocks,'vec4'),result=instancedArray(SCENE_LIGHT_SLOTS,'vec4');
  const cache:Cache={options:{...FLAME_SCENE_LIGHT_DEFAULTS},generation:0,compiled:false,signature:'',lastStep:-1,lastTime:0,dirty:true,
    ready:uniform(0),gain:uniform(.05),strength:uniform(0),blend:uniform(1),anchors,partials,result,
    read:storage(result.value,'vec4',SCENE_LIGHT_SLOTS).toReadOnly(),partialPass:null,resolvePass:null,
    updates:0,skips:0,ownedBytes:anchors.value.array.byteLength+partials.value.array.byteLength+result.value.array.byteLength,disposed:false,attached:new Map()};
  const sums:TslNode=workgroupArray('vec4',64*SCENE_LIGHT_SLOTS);
  const nonFinite=(n:TslNode)=>{const bits:TslNode=floatBitsToUint(n);return bits.bitAnd(uint(0x7f800000)).equal(uint(0x7f800000));};
  cache.partialPass=Fn(()=>{
    const lane:TslNode=invocationLocalIndex,index=int(instanceIndex),block=int(instanceIndex.div(uint(64)));
    const coord=vec3(index.mod(32),index.div(32).mod(32),index.div(1024));
    const uvw=coord.add(.5).div(vec3(32));
    const world=uvw.sub(.5).mul(host.uVolumeWorldSize).add(host.uVolumeCenter);
    const dye=texture3D(host.dyeA).sample(uvw).level(float(0));
    // Coarse raw gas sample: no camera/noise/velocity warp; cold fuel film is
    // excluded from lamps. The actual volume emission law supplies the colour.
    const rgb:TslNode=host.volumeMaterial.scatteringEmissiveNode({positionRay:world,volumeSample:vec4(dye.rgb,0),flameOpticalSample:host.volumeMaterial.flameOpticalNode({positionRay:world})}).toVar();
    If(nonFinite(rgb.x).or(nonFinite(rgb.y)).or(nonFinite(rgb.z)),()=>{rgb.assign(vec3(0));}).Else(()=>{rgb.assign(rgb.clamp(0,1e6));});
    const nearest=int(-1).toVar(),distance=float(1e30).toVar();
    for(let slot=0;slot<SCENE_LIGHT_SLOTS;slot++){
      const anchor=anchors.element(slot),d=world.sub(anchor.xyz).dot(world.sub(anchor.xyz));
      If(anchor.w.greaterThan(.5).and(d.lessThan(distance)),()=>{distance.assign(d);nearest.assign(int(slot));});
    }
    for(let slot=0;slot<SCENE_LIGHT_SLOTS;slot++){
      const value=vec4(0).toVar();If(nearest.equal(int(slot)),()=>{value.assign(vec4(rgb,1));});
      sums.element(uint(slot*64).add(lane)).assign(value);
    }
    workgroupBarrier();
    for(const stride of [32,16,8,4,2,1]){
      If(lane.lessThan(uint(stride)),()=>{for(let slot=0;slot<SCENE_LIGHT_SLOTS;slot++){
        const i=uint(slot*64).add(lane);sums.element(i).addAssign(sums.element(i.add(uint(stride))));
      }});workgroupBarrier();
    }
    If(lane.equal(uint(0)),()=>{for(let slot=0;slot<SCENE_LIGHT_SLOTS;slot++)partials.element(int(slot*blocks).add(block)).assign(sums.element(uint(slot*64)));});
  })().compute(samples,[64]).setName('volume/scene-light-radiance-partials');
  cache.resolvePass=Fn(()=>{
    const slot=int(instanceIndex),sum=vec4(0).toVar();
    Loop(blocks,({i}: {i:TslNode})=>{sum.addAssign(partials.element(slot.mul(blocks).add(i)));});
    const flux=sum.xyz.mul(host.uVolumeWorldSize.x.mul(host.uVolumeWorldSize.y).mul(host.uVolumeWorldSize.z).div(samples));
    const luma=flux.dot(vec3(.2126,.7152,.0722)).max(0);
    const brightness=float(1).sub(luma.mul(cache.gain).min(80).negate().exp());
    const rgb=flux.div(luma.max(1e-8)).mul(cache.strength).mul(brightness);
    const previous=result.element(slot).xyz;
    result.element(slot).assign(vec4(previous.mul(float(1).sub(cache.blend)).add(rgb.mul(cache.blend)).clamp(0,65504),luma.min(65504)));
  })().compute(SCENE_LIGHT_SLOTS).setName('volume/scene-light-radiance-resolve');
  return cache;
}
function cloneLight(record:RecordLight,colorNode?:TslNode,mask?:number):void {
  const old=record.pointLight,next:Light=new THREE.PointLight();next.copy(old,false);
  if(colorNode)next.colorNode=colorNode;if(mask!==undefined)next.layers.mask=mask;
  record.root.remove(old);record.root.add(next);record.pointLight=next;old.dispose();
}
function syncAnchors(host:Host,c:Cache):string {
  const live=[...host.emitters.values()];
  for(const record of c.attached.keys())if(!live.includes(record))c.attached.delete(record);
  const values=c.anchors.value.array as Float32Array;values.fill(0);const pose=new THREE.Vector3(),signature=[];
  for(const record of live){
    if(!c.attached.has(record)){
      const mask=record.pointLight.layers.mask;c.attached.set(record,mask);
      const legacyValue=new THREE.Color();
      const legacy=uniform(legacyValue).onRenderUpdate(()=>legacyValue.copy(record.pointLight.color).multiplyScalar(record.pointLight.intensity));
      const node=Fn(()=>{const colour=legacy.toVar();If(c.ready.greaterThan(.5),()=>{colour.assign(c.read.element(record.slot).xyz);});return colour;})();
      cloneLight(record,node);record.pointLight.layers.enable(VOLUMETRIC_LAYER);
    }
    record.pointLight.getWorldPosition(pose);values.set([pose.x,pose.y,pose.z,1],record.slot*4);
    record.pointLight.distance=Math.max(1,host.volumeWorldSize.length()*1.5);
    signature.push(record.id,record.slot,...pose.toArray());
  }
  return JSON.stringify([signature,host.volumeWorldSize.toArray(),host.uVolumeCenter.value.toArray(),host.controlsSnapshot,host.flameRenderOptions,host.flameFieldReady]);
}
function prepare(host:Host,c:Cache,force=false):boolean {
  const signature=syncAnchors(host,c),step=Math.round(host.simulationTime*120),changed=signature!==c.signature;
  if(!force&&!c.dirty&&!changed&&step>=c.lastStep&&step-c.lastStep<c.options.updateEverySteps){c.skips++;return false;}
  if(changed)c.anchors.value.needsUpdate=true;
  c.gain.value=c.options.gain;c.strength.value=Math.max(0,Number(host.controlsSnapshot.pointLightIntensity)||0)*.35;
  c.blend.value=sceneLightHistoryBlend(host.simulationTime-c.lastTime,c.options.responseSeconds,force||c.dirty||changed||step<c.lastStep);
  c.signature=signature;c.lastStep=step;c.lastTime=host.simulationTime;c.dirty=false;return true;
}
export async function setSceneLightOptions(host:Host,options:Partial<FlameSceneLightOptions>):Promise<FlameSceneLightOptions> {
  host.assertAlive();const next=sanitizeFlameSceneLightOptions({...host.flameSceneLightOptions,...options});
  if(next.enabled&&(!host.volumeMaterial?.scatteringEmissiveNode||!host.dyeA))throw new Error('Volume3D n’est pas prêt pour le cache de lumière.');
  host.flameSceneLightOptions={...next};
  if(!host.sceneLightCache&&!next.enabled)return {...next};
  const c=host.sceneLightCache??(host.sceneLightCache=createCache(host)),generation=++c.generation;
  if(!next.enabled){c.options=next;c.ready.value=0;for(const [record,mask]of c.attached)if(host.emitters.get(record.id)===record)cloneLight(record,undefined,mask);c.attached.clear();c.dirty=true;host.updateEmitterLighting(host.controlsSnapshot,0);return {...next};}
  c.options=next;c.ready.value=0;
  try {prepare(host,c,true);await host.renderer.computeAsync([c.partialPass,c.resolvePass]);host.assertAlive();if(c.generation!==generation)return {...c.options};c.compiled=true;c.ready.value=1;c.updates++;return {...next};}
  catch(error){if(!host.disposed&&c.generation===generation)await setSceneLightOptions(host,{enabled:false});throw error;}
  finally {if(c.disposed){c.partialPass.dispose();c.resolvePass.dispose();releaseBuffers(host,c);}}
}
export function updateSceneLightCache(host:Host):number {
  const c=host.sceneLightCache;if(!c?.options.enabled||!c.compiled||c.disposed)return 0;
  if(!prepare(host,c))return 0;host.renderer.compute([c.partialPass,c.resolvePass]);c.ready.value=1;c.updates++;return 2;
}
export function invalidateSceneLightCache(host:Host):void {const c=host.sceneLightCache;if(c){c.dirty=true;c.ready.value=0;}}
function releaseBuffers(host:Host,c:Cache):void {
  for(const node of [c.anchors,c.partials,c.result]){
    const backend=host.renderer.backend;
    if(backend.has(node.value)&&backend.get(node.value).buffer)backend.destroyAttribute(node.value);
  }
}
export function disposeSceneLightCache(host:Host):void {
  const c=host.sceneLightCache;if(!c||c.disposed)return;c.disposed=true;c.generation++;c.options.enabled=false;c.ready.value=0;
  c.partialPass.dispose();c.resolvePass.dispose();
  releaseBuffers(host,c);
  c.attached.clear();
}
export function sceneLightCacheStatus(host:Host){const c=host.sceneLightCache;return {method:FLAME_SCENE_LIGHT_METHOD,enabled:c?.options.enabled??false,ready:c?.ready.value===1,updates:c?.updates??0,skips:c?.skips??0,ownedBytes:c?.ownedBytes??0,sampleGrid:[...SCENE_LIGHT_GRID],lastStep:c?.lastStep??null,disposed:c?.disposed??false,perFrameReadback:false};}
