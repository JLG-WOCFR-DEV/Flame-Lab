/** C42: extract reference geometry and CPU probes from the unchanged TS source. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three/webgpu';
import { PRESETS as ALL_PRESETS } from '../../src/core/presets.ts';
import { TSL_ONLY_PRESETS } from '../../src/core/engine/select.ts';
// C52: TSL-only recipes stay out of the wasm parity exports.
const PRESETS = ALL_PRESETS.filter((p) => !TSL_ONLY_PRESETS.has(p.id));
import { DEFAULT_RENDER } from '../../src/core/render/flameShading.ts';
import { estimateBrushPower } from '../../src/core/sim/emitters.ts';
const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const source = read('src/core/FlameCore.ts');
const compile = s => stripTypeScriptTypes(s);
const createProp = new Function('THREE', compile(source.slice(source.indexOf('function createPropMesh('))) + '\nreturn createPropMesh;')(THREE);
const update = source.slice(source.indexOf('  private updateFireLight():'), source.indexOf('\n}\n\nfunction createPropMesh'));
const Probe = new Function('THREE', 'estimateBrushPower', compile(`class Probe {${update}}`) + '\nreturn Probe;')(THREE, estimateBrushPower);
export function meshSnapshot(mesh) {
  mesh.updateWorldMatrix(true, false);
  const g=mesh.geometry,m=mesh.material;
  const rows = (a,n) => a ? Array.from({length:a.count},(_,i)=>Array.from({length:n},(_,k)=>a.array[i*a.itemSize+k])) : [];
  return { name:mesh.name, positions:rows(g.getAttribute('position'),3), normals:rows(g.getAttribute('normal'),3), colors:[], indices:Array.from(g.index?.array??Array.from({length:g.attributes.position.count},(_,i)=>i)), world:Array.from({length:4},(_,i)=>mesh.matrixWorld.elements.slice(i*4,i*4+4)), material:{color:m.color.toArray(),roughness:m.roughness,metalness:m.metalness,emissive:m.emissive.toArray().map(x=>x*m.emissiveIntensity),doubleSided:m.side===THREE.DoubleSide} };
}
const floorSource=source.slice(source.indexOf('    const floor ='),source.indexOf('    this.scene.add(floor);'));
const floor=new Function('THREE',compile(floorSource)+'\nreturn floor;')(THREE);
const lightCases=[];
const recipes=PRESETS.map(p=>{
  for(const time of [0,0.1,1,8,27.5]) for(const tools of [[],[{...p.brushes[0],a:[0.3,0.6,-0.2],b:[0.5,0.8,-0.3]}]]) {
    const probe=new Probe();probe.preset=p;probe.toolBrushes=tools;probe.solver={simulationTime:time};probe.fireLight=new THREE.PointLight();probe.updateFireLight();
    lightCases.push({recipe:p.id,time,tools,position:probe.fireLight.position.toArray(),intensity:probe.fireLight.intensity});
  }
  return {id:p.id,worldHeight:p.worldHeight,lightGain:p.lightGain,brushes:p.brushes,camera:p.camera,lightDirection:p.render.lightDirection??DEFAULT_RENDER.lightDirection,props:p.props.map(p=>meshSnapshot(createProp(p.solid,p.color,p.emissiveHeat??0)))};
});
const paths=['src/core/FlameCore.ts','src/core/presets.ts','src/core/sim/emitters.ts',
 'node_modules/three/src/nodes/functions/PhysicalLightingModel.js','node_modules/three/src/nodes/functions/BSDF/BRDF_GGX_Multiscatter.js','node_modules/three/src/nodes/functions/BSDF/DFGLUT.js'];
const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(read(p)).digest('hex')]));
const dfgSource=read(paths.at(-1));
const dfg=Array.from(dfgSource.match(/const DATA = new Uint16Array\( \[([\s\S]*?)\]/)[1].matchAll(/0x[0-9a-f]+/g),m=>Number(m[0]));
const data={schema:1,three:THREE.REVISION,hashes,floor:meshSnapshot(floor),recipes,lightCases,dfg};
const output=new URL('crates/flame-core/src/scene/reference.json',root);
const encoded=JSON.stringify(data)+'\n';
if(process.argv.includes('--check')) {if(readFileSync(output,'utf8')!==encoded)throw Error('C42 reference drift; npm run rust:scene:export');}
else writeFileSync(output,encoded);
console.log(`C42: ${recipes.length} recipes, ${lightCases.length} CPU light probes, DFG ${dfg.length} half words, Three r${THREE.REVISION}`);
