/** Full, untouched TS renderer, constant C42 scene input. Snapshot only, no timing. */
import * as THREE from 'three/webgpu';
import {float,vec3,vec4} from 'three/tsl';
import {FlameSolver} from '../../src/core/sim/FlameSolver.ts';
import {FlameVolumeRenderer} from '../../src/core/render/FlameVolumeRenderer.ts';
import {createGridSpec} from '../../src/core/sim/gridSpec.ts';
import {rasterizeSolids} from '../../src/core/sim/solids.ts';
import {getPreset} from '../../src/core/presets.ts';
window.__C41_ERRORS__=[];addEventListener('error',e=>window.__C41_ERRORS__.push(String(e.error??e.message)));addEventListener('unhandledrejection',e=>window.__C41_ERRORS__.push(String(e.reason)));
try{
const query=new URLSearchParams(location.search),recipe=getPreset(query.get('recipe')??'bois'),canvas=document.querySelector('canvas');
const renderer=new THREE.WebGPURenderer({canvas,antialias:false});renderer.setPixelRatio(1);renderer.setSize(1280,900,false);renderer.setClearColor(0,0);renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;await renderer.init();
const device=renderer.backend.device;device.addEventListener('uncapturederror',e=>window.__C41_ERRORS__.push(String(e.error)));
const grid=createGridSpec('M',recipe.worldHeight,recipe.aspect),solver=new FlameSolver({renderer,grid,boundary:recipe.boundary});solver.setCombustion(recipe.combustion);solver.setFlow(recipe.flow);solver.setBrushes(recipe.brushes);solver.setSolidMask(rasterizeSolids(grid,[0,0,0],recipe.solids));
const camera=new THREE.PerspectiveCamera(recipe.camera.fov,1280/900,recipe.worldHeight/200,recipe.worldHeight*60);camera.position.fromArray(recipe.camera.position);camera.lookAt(new THREE.Vector3(...recipe.camera.target));camera.updateMatrixWorld();
const scene=new THREE.Scene();scene.background=new THREE.Color(0x0b0b0e);
const volume=new FlameVolumeRenderer({renderer,solver,scene,camera,params:recipe.render});
volume.sceneViewZ=float(-camera.far);const resolved=volume.temporalPass;
volume.pipeline.outputNode=vec4(vec3(scene.background.r,scene.background.g,scene.background.b).mul(float(1).sub(resolved.a)).add(resolved.rgb).add(volume.bloomPass.rgb),1);
solver.step(1/60);volume.render(solver.simulationTime);await device.queue.onSubmittedWorkDone();
const raf=()=>new Promise(r=>requestAnimationFrame(r));
const base64=bytes=>{let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(binary);};
async function read(texture,bpp){const {width,height,depthOrArrayLayers:depth}=texture,row=Math.ceil(width*bpp/256)*256;const buffer=device.createBuffer({size:row*height*depth,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});const e=device.createCommandEncoder();e.copyTextureToBuffer({texture},{buffer,bytesPerRow:row,rowsPerImage:height},{width,height,depthOrArrayLayers:depth});device.queue.submit([e.finish()]);await buffer.mapAsync(GPUMapMode.READ);const source=new Uint8Array(buffer.getMappedRange()),bytes=new Uint8Array(width*bpp*height*depth);for(let i=0;i<height*depth;i++)bytes.set(source.subarray(i*row,i*row+width*bpp),i*width*bpp);buffer.unmap();buffer.destroy();return base64(bytes);}
window.__C41__={
 info:{recipe:recipe.id,tier:'M',grid,params:volume.params,camera:recipe.camera,resolution:[1280,900],three:THREE.REVISION},
 async snapshot(){solver.reset();volume.frame=0;volume.temporalPass.resetHistory();let hidden=0;
  for(let i=0;i<480;i++){if(i%2===0){await raf();if(document.hidden)hidden++;}solver.step(1/60);}
  await device.queue.onSubmittedWorkDone();const scalars=await read(renderer.backend.get(solver.scalars).texture,8);
  for(let i=0;i<32;i++){await raf();if(document.hidden)hidden++;volume.render(solver.simulationTime);await device.queue.onSubmittedWorkDone();}
  return {scalars,image:canvas.toDataURL('image/png'),hidden,simulationTime:solver.simulationTime,holdFrames:32,errors:window.__C41_ERRORS__,
    raw:await read(renderer.backend.get(volume.volumePass.getTextureNode().value).texture,8),
    resolved:await read(renderer.backend.get(volume.temporalPass.output.value).texture,8),
    bloom:await read(renderer.backend.get(volume.bloomPass.getTextureNode().value).texture,8)};
 },dispose(){volume.dispose();solver.dispose();renderer.dispose();}
};
}catch(error){window.__C41_ERRORS__.push(String(error.stack??error));}
