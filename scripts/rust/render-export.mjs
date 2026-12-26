/** Deterministic render oracles from the untouched TS core; --check is read-only. */
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three/webgpu';
import {PRESETS as ALL_PRESETS} from '../../src/core/presets.ts';
import {TSL_ONLY_PRESETS} from '../../src/core/engine/select.ts';
// C52: TSL-only recipes stay out of the wasm parity exports.
const PRESETS=ALL_PRESETS.filter(p=>!TSL_ONLY_PRESETS.has(p.id));
import {DEFAULT_RENDER as TSL_RENDER,frozenRenderParams,sampleEmission,henyeyGreenstein,blackbodyLutCoordinate,blackbodyRadiance,emissionIntensity,blueIntensity} from '../../src/core/render/flameShading.ts';
import {TemporalHistory,resolveTemporalSample} from '../../src/core/render/temporalBlend.ts';
import {buildOccupancy,dilateOccupancy,cellExitDistance,skippedSamples,cellVisible} from '../../src/core/render/emptySpace.ts';
// C75: fixtures carry the frozen Rust contract; TSL-only keys never reach Rust.
const DEFAULT_RENDER=frozenRenderParams(TSL_RENDER);
const hashes={};for(const file of ['FlameCore.ts','render/FlameVolumeRenderer.ts','render/flameShading.ts','render/emptySpace.ts','render/temporalBlend.ts','render/TemporalVolumeNode.ts'])hashes[file]=createHash('sha256').update(readFileSync(new URL('../../src/core/'+file,import.meta.url))).digest('hex');
const emission=[];for(const preset of PRESETS){const p=frozenRenderParams({...DEFAULT_RENDER,...preset.render});for(const h of [-1,0,0.55,0.9,1.6,4,10])for(const s of [0,0.05,0.5])emission.push({params:p,heat:h,soot:s,reaction:3,expected:sampleEmission(h,s,3,p),coordinate:blackbodyLutCoordinate(h,p),radiance:blackbodyRadiance(h,p),intensity:emissionIntensity(h,s,p),blue:blueIntensity(3,s,p)});}
const phases=[-1,-0.3,0,0.7,1].flatMap(c=>[-0.95,0,0.35,0.95].map(g=>({c,g,expected:henyeyGreenstein(c,g)})));
const temporal=[];for(const blend of [0,0.2,0.8,0.95,1])for(const [current,previous,neighbour] of [[[4,2,0.5,0.2],[8,4,1,0.6],[10,10,10,1]],[[2,4,6,0.3],[100,-100,50,1],[3,3,7,0.4]],[[0,0,0,0],[10,8,1,1],[0,0,0,0]]]){const taps=Array.from({length:9},()=>[...current]);taps[8]=neighbour;temporal.push({current,previous,taps,blend,expected:resolveTemporalSample(current,previous,taps,blend,0)});}
const state=new TemporalHistory([-0.5,0,-0.5],[1,2,1]),identity=()=>new THREE.Matrix4().elements;
const histories=[];const update=(matrix=identity(),width=640,height=450,time=1,blend=0.8,reduced=false)=>histories.push({matrix:[...matrix],width,height,time,blend,reduced,expected:state.update(matrix,width,height,time,blend,reduced)});
update();update();for(const dx of [0.001,0.002,0.003]){const m=identity();m[12]=dx;update(m);}update(new THREE.Matrix4().makeRotationY(.02).elements);update(new THREE.Matrix4().makeScale(1.02,1.02,1).elements);update(identity(),320);update(identity(),320);update(identity(),320,225);update(identity(),640,450,0);update(identity(),640,450,1,.8,true);update();update();update(identity(),640,450,1,0);update();
const dims=[17,13,9],count=dims.reduce((a,b)=>a*b),scalars=new Float32Array(count*4),solids=new Uint8Array(count);scalars[(count-1)*4+1]=1;solids[0]=255;
const raw=buildOccupancy(scalars,dims,.1,DEFAULT_RENDER,solids),dilated=dilateOccupancy(raw,[5,4,3]);
const exits=[[[.25,1.5,3.75],[1,0,0]],[[.25,1.5,3.75],[-1,0,0]],[[0,1,2],[0,0,1]],[[0,1,2],[-1,0,0]],[[.5,.5,.5],[1,-1,1]],[[0,0,0],[0,0,0]]].map(([p,d])=>({p,d,expected:cellExitDistance(p,d)}));
const visibility=[[-1,-1,-1],[.55,0,0],[.5501,0,0],[0,.000625*.99,0],[0,.000625*1.01,0],[0,0,1e-4/.03*1.01]].map(([h,s,r])=>({h,s,r,expected:cellVisible(h,s,r,.02,DEFAULT_RENDER)}));
const cameras=[];for(const recipe of PRESETS)for(const offset of [0,.2,.4]){
 const c=new THREE.PerspectiveCamera(recipe.camera.fov,1280/900,recipe.worldHeight/200,recipe.worldHeight*60);c.coordinateSystem=THREE.WebGPUCoordinateSystem;c.position.fromArray(recipe.camera.position);c.lookAt(new THREE.Vector3(...recipe.camera.target));c.setViewOffset(1280,900,0,900*offset,1280,900);c.updateProjectionMatrix();c.updateMatrixWorld();
 const picks=[];for(const ndc of [[0,0],[-.7,.8],[.5,-.5]]){const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(...ndc),c);const normal=c.getWorldDirection(new THREE.Vector3());normal.y=0;if(normal.lengthSq()<1e-8)normal.set(0,0,-1);normal.normalize();const point=ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal,new THREE.Vector3(...recipe.camera.target)),new THREE.Vector3());picks.push({ndc,direction:ray.ray.direction.toArray(),point:point?.toArray()??null});}
 cameras.push({recipe:recipe.id,pose:recipe.camera,height:recipe.worldHeight,offset,matrix:new THREE.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse).elements,picks});
}
const gaussian=[6,10,14,18,22].map(radius=>({radius,weights:Array.from({length:radius},(_,i)=>.39894*Math.exp(-.5*i*i/(radius/3)**2)/(radius/3))}));
const data={schema:1,hashes,defaults:DEFAULT_RENDER,emission,phases,temporal,histories,occupancy:{dims,raw:[...raw],dilated:[...dilated]},exits,visibility,skips:[0,.0001,.5,1].map(distance=>({distance,expected:skippedSamples(distance,.13,1)})),cameras,gaussian};
const path=new URL('./render-cases.json',import.meta.url),text=JSON.stringify(data)+'\n';if(process.argv.includes('--check')){if(readFileSync(path,'utf8')!==text)throw Error('Render oracle drift: run npm run rust:render:export');}else writeFileSync(path,text);
console.log('render-export: exact TS fixtures verified');
