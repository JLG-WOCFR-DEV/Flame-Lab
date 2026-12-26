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
import { estimateBrushPower, withoutFuelProfile } from '../../src/core/sim/emitters.ts';
import { BUCHE } from '../../src/core/props/buche.ts';
import { placeCapsuleProp } from '../../src/core/props/placeProp.ts';
const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const source = read('src/core/FlameCore.ts');
const propsSource = read('src/core/render/sceneProps.ts').replace(/^export /gm, '');
const compile = s => stripTypeScriptTypes(s);
// C55: authored prop models are module data; pass them like FlameCore's PROP_MODELS.
// C170: the capsule pose is shared with the aim (placeProp.ts) and passed in like THREE.
const createProp = new Function('THREE', 'placeCapsuleProp', compile(propsSource.slice(propsSource.indexOf('function createPropMesh('), propsSource.indexOf('\n/**\n * C171.4:'))) + '\nreturn createPropMesh;')(THREE, placeCapsuleProp);
const MODELS = { buche: BUCHE };
const update = source.slice(source.indexOf('  private updateFireLight():'), source.indexOf('\n}\n\n/** Colour of the key light'));
const Probe = new Function('THREE', 'estimateBrushPower', compile(`class Probe {${update}}`) + '\nreturn Probe;')(THREE, estimateBrushPower);
// C55: shortest decimal that parses back to the same float32 (Rust reads f32); values are unchanged.
const f32 = v => { for (let p = 1; p <= 9; p++) { const s = Number(v.toPrecision(p)); if (Math.fround(s) === v) return s; } return v; };
export function meshSnapshot(mesh) {
  mesh.updateWorldMatrix(true, false);
  const g=mesh.geometry,m=mesh.material;
  const rows = (a,n) => a ? Array.from({length:a.count},(_,i)=>Array.from({length:n},(_,k)=>f32(a.array[i*a.itemSize+k]))) : [];
  return { name:mesh.name, positions:rows(g.getAttribute('position'),3), normals:rows(g.getAttribute('normal'),3), colors:rows(g.getAttribute('color'),3).map((c,i)=>[...c,g.getAttribute('ember')?f32(g.getAttribute('ember').array[i]):1]), indices:Array.from(g.index?.array??Array.from({length:g.attributes.position.count},(_,i)=>i)), world:Array.from({length:4},(_,i)=>mesh.matrixWorld.elements.slice(i*4,i*4+4)), material:{color:m.color.toArray(),roughness:m.roughness,metalness:m.metalness,emissive:m.emissive.toArray().map(x=>x*m.emissiveIntensity),doubleSided:m.side===THREE.DoubleSide} };
}
export function sceneRecipe(p) {
  return {id:p.id,worldHeight:p.worldHeight,lightGain:p.lightGain,brushes:p.brushes,camera:p.camera,lightDirection:p.render.lightDirection??DEFAULT_RENDER.lightDirection,props:p.props.map(p=>meshSnapshot(createProp(p.solid,p.color,p.emissiveHeat??0,p.model&&MODELS[p.model])))};
}
const floorSource=source.slice(source.indexOf('    const floor ='),source.indexOf('    this.scene.add(floor);'));
const floor=new Function('THREE',compile(floorSource)+'\nreturn floor;')(THREE);
const lightCases=[];
const recipes=PRESETS.map(preset=>{
  const p = { ...preset, brushes: preset.brushes.map(withoutFuelProfile) };
  for(const time of [0,0.1,1,8,27.5]) for(const tools of [[],[{...p.brushes[0],a:[0.3,0.6,-0.2],b:[0.5,0.8,-0.3]}]]) {
    // C171.1: the light reads the recipe brushes after priming (none in the catalogue).
    const probe=new Probe();probe.preset=p;probe.recipeBrushes=p.brushes;probe.toolBrushes=tools;probe.solver={simulationTime:time};probe.fireLight=new THREE.PointLight();probe.updateFireLight();
    lightCases.push({recipe:p.id,time,tools,position:probe.fireLight.position.toArray(),intensity:probe.fireLight.intensity});
  }
  return sceneRecipe(p);
});
const frozen=JSON.parse(read('crates/flame-core/src/scene/reference.json'));
const paths=['src/core/FlameCore.ts','src/core/presets.ts','src/core/props/buche.ts','src/core/sim/emitters.ts'];
const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(read(p)).digest('hex')]));
// Keep the C42 provenance of the embedded wasm snapshot. The generated geometry
// and light probes below still check the live FlameCore source for output drift.
hashes['src/core/FlameCore.ts'] = frozen.hashes['src/core/FlameCore.ts'];
// The Rust scene pass adapts the r185 lighting files (PhysicalLightingModel,
// BRDF_GGX_Multiscatter, DFGLUT): their revision and hashes stay that provenance.
// The npm package moved on (r186 multi-scatter fix, r188 ambient specular and
// multi-bounce AO); the DFG LUT below is still read from the installed package.
for (const p of Object.keys(frozen.hashes).filter(p=>p.startsWith('node_modules/three/'))) hashes[p]=frozen.hashes[p];
const dfgSource=read('node_modules/three/src/nodes/functions/BSDF/DFGLUT.js');
const dfg=Array.from(dfgSource.match(/const DATA = new Uint16Array\( \[([\s\S]*?)\]/)[1].matchAll(/0x[0-9a-f]+/g),m=>Number(m[0]));
const data={schema:1,three:frozen.three,hashes,floor:meshSnapshot(floor),recipes,lightCases,dfg};
const output=new URL('crates/flame-core/src/scene/reference.json',root);
const encoded=JSON.stringify(data)+'\n';
if (process.argv.includes('--cabin')) {
  const cabin = ALL_PRESETS.find(p => p.id === 'cabane');
  const scene = sceneRecipe(cabin);
  // Draw zero is the floor. Positive group indices mark members, negative ones mark debris.
  const draws = [[0, 0], ...cabin.props.map(p => [
    Number(!!p.solid.combustible), 1 + cabin.collapse.findIndex(g => g.members.includes(p.solid.tag)),
  ])];
  cabin.collapse.forEach((g, index) => {
    for (const solid of g.debris) {
      scene.props.push(meshSnapshot(createProp(solid, '#7a5a3a', 0)));
      draws.push([1, -(index + 1)]);
    }
  });
  writeFileSync(new URL('crates/flame-core/assets/native-cabin-scene.json', root), JSON.stringify({ ...scene, draws }) + '\n');
} else if(process.argv.includes('--check')) {if(readFileSync(output,'utf8')!==encoded)throw Error('C42 reference drift; npm run rust:scene:export');}
else if (import.meta.main) writeFileSync(output,encoded);
console.log(`C42: ${recipes.length} recipes, ${lightCases.length} CPU light probes, DFG ${dfg.length} half words, Three r${THREE.REVISION}`);
