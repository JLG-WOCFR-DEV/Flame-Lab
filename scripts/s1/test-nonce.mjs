import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {injectNonce} from './nonce.mjs';
const domain='const D=vec3i(64,128,64); const SIZE=vec3f(0.9,1.8,0.9); const ORIGIN=vec3f(-0.45,0.0,-0.45); const CD=vec3i(16,32,16); const CELL_COUNT=524288u; const LIGHT_COUNT=65536u; const OCCUPANCY_COUNT=8192u;';
const common=domain+await readFile('crates/flame-core/shaders/common.wgsl','utf8');
const folder='artifacts/refonte/C38/qualification-nonce-tests';await mkdir(folder,{recursive:true});
for(const name of ['sim','multigrid','render']){
 const source=(name==='multigrid'?'':common)+await readFile(`crates/flame-core/shaders/${name}.wgsl`,'utf8');
 const a=injectNonce(source,1234),b=injectNonce(source,2345);
 assert.notEqual(a.code,b.code);assert.ok(a.code.includes('vec4<f32>(0.125)')); assert.equal(a.stages.length,(source.match(/@(compute|vertex|fragment)\b/g)??[]).length);
 for(const stage of a.stages)assert.ok(a.code.includes(`== ${stage.value}u`));
 await writeFile(`${folder}/${name}.wgsl`,a.code);
}
assert.throws(()=>injectNonce('',1234));assert.throws(()=>injectNonce('@compute fn f() {}',2000001));
const fragment='@fragment fn main() -> @location(0) vec4f { let c = vec4f(1); return c; }';
const injected=injectNonce(fragment,1234).code;assert.ok(injected.includes('@builtin(position)'));assert.ok(injected.indexOf('let c')<injected.indexOf('if ('));
console.log('PASS: live guards for every core entry point; missing builtins; source changes; bounded nonce.');
