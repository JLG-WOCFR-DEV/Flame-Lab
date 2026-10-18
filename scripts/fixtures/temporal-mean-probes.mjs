import * as THREE from 'three/webgpu';
import {uniform,texture,vec4} from 'three/tsl';
import {afterImage} from 'three/addons/tsl/display/AfterimageNode.js';
import {temporalMean} from './TemporalMeanNode.mjs';
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
export function temporalSequences(){
 return [
  {id:'single-frame',values:[8]},
  {id:'constant-hdr',values:Array(16).fill(8)},
  {id:'alternating',values:Array.from({length:32},(_,i)=>i%2?2:0)},
  {id:'bright-impulse',values:[0,8,...Array(30).fill(0)]},
  {id:'step-down',values:[...Array(16).fill(4),...Array(16).fill(0)]},
  {id:'threshold',values:[0,.05,.1,.15,.2,.05,0,0]},
  {id:'explicit-reset',values:[8,8,8,8,1,1,1,1],resetAt:4},
  {id:'resize-reset',values:[8,8,8,8,1,1,1,1],resizeAt:4}
 ];
}
export async function temporalMeanNumeric(c){
 const renderer=c.engine.renderer,driver=new FrozenRendererFrames(renderer,()=>c.engine.disposed||c.engine.gpuDeviceLost);
 const previousTarget=renderer.getRenderTarget(),oldSize=renderer.getSize(new THREE.Vector2()),oldRatio=renderer.getPixelRatio(),oldColour=renderer.getClearColor(new THREE.Color()).clone(),oldAlpha=renderer.getClearAlpha();
 const inputValue=uniform(new THREE.Vector4()),inputMaterial=new THREE.NodeMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});
 inputMaterial.fragmentNode=inputValue;const inputQuad=new THREE.QuadMesh(inputMaterial);const records=[];
 const cleanup={nodesDisposed:0,outputMaterialsDisposed:0,inputTargetsDisposed:0,outputTargetsDisposed:0,inputMaterialDisposed:0};
 await driver.freeze();
 try{
  renderer.setPixelRatio(1);renderer.setSize(33,33,false);
  for(const format of ['float32','float16']){
   const type=format==='float32'?THREE.FloatType:THREE.HalfFloatType;
   const input=new THREE.RenderTarget(33,33,{type,depthBuffer:false,samples:0,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
   const output=new THREE.RenderTarget(33,33,{type:THREE.FloatType,depthBuffer:false,samples:0,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
   input.texture.colorSpace=output.texture.colorSpace=THREE.LinearSRGBColorSpace;
   try{
    for(const sequence of temporalSequences())for(const damp of [.5,.84,.95])for(const mode of ['after-image','mean']){
     const shots=[];
     for(let repeat=0;repeat<2;repeat++){
      renderer.setSize(33,33,false);input.setSize(33,33);output.setSize(33,33);
      const source=texture(input.texture),node=mode==='mean'?temporalMean(source,damp):afterImage(source,damp);
      node._compRT.texture.minFilter=node._compRT.texture.magFilter=THREE.NearestFilter;
      node._oldRT.texture.minFilter=node._oldRT.texture.magFilter=THREE.NearestFilter;
      const material=new THREE.NodeMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});material.fragmentNode=vec4(node);
      const quad=new THREE.QuadMesh(material);const frames=[];let resetApplied=false;
      try{
       inputValue.value.set(0,0,0,1);await driver.render(()=>{renderer.setRenderTarget(input);inputQuad.render(renderer);renderer.setRenderTarget(output);quad.render(renderer);});
       if(mode==='mean')node.resetHistory();else{renderer.setRenderTarget(node._oldRT);renderer.setClearColor(0,0);renderer.clear();}
       for(const [index,value]of sequence.values.entries()){
        if(index===sequence.resetAt){if(mode==='mean')node.resetHistory();else{renderer.setRenderTarget(node._oldRT);renderer.setClearColor(0,0);renderer.clear();}resetApplied=true;}
        if(index===sequence.resizeAt){renderer.setSize(17,17,false);input.setSize(17,17);output.setSize(17,17);resetApplied=true;}
        inputValue.value.set(value,value*.5,value*.25,1);
        await driver.render(()=>{frames.push(renderer.info.frame);renderer.setRenderTarget(input);inputQuad.render(renderer);renderer.setRenderTarget(output);quad.render(renderer);});
       }
       await c.runtime.device.queue.onSubmittedWorkDone();
       const edge=sequence.resizeAt===undefined?16:8,rgba=await renderer.readRenderTargetPixelsAsync(output,edge,edge,1,1);
       check(rgba instanceof Float32Array&&rgba.length===4&&rgba.every(Number.isFinite),'Unexpected temporal float attachment');
       shots.push({rgba:Array.from(rgba),frames,resetApplied,historySize:[node._qaWidth??node._oldRT.width,node._qaHeight??node._oldRT.height]});
      }finally{node.dispose();cleanup.nodesDisposed++;if(mode==='mean')check(node.disposeCalls===1,'Mean lifecycle');material.dispose();cleanup.outputMaterialsDisposed++;}
     }
     records.push({format,sequence:sequence.id,values:sequence.values,damp,mode,resetAt:sequence.resetAt??null,resizeAt:sequence.resizeAt??null,shots});
    }
   }finally{input.dispose();output.dispose();cleanup.inputTargetsDisposed++;cleanup.outputTargetsDisposed++;}
  }
 }finally{renderer.setRenderTarget(previousTarget);renderer.setClearColor(oldColour,oldAlpha);renderer.setPixelRatio(oldRatio);renderer.setSize(oldSize.x,oldSize.y,false);inputMaterial.dispose();cleanup.inputMaterialDisposed++;await driver.release();}
 check(c.errors.length===0,c.errors.join(';'));
 return{method:'temporal-mean-and-pinned-after-image-controlled-gpu-sequences-v1',records,cleanup,
  scope:{oneExistingGpuDevice:true,rgba32FloatOutput:true,historyFormats:['rgba32float','rgba16float'],selectedEndPhasePixels:true,
   perFrameVolumeReadback:false,normalAppImport:false,normalMotionQualified:false,physicalQualification:false}};
}
