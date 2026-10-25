/** C44 admission and pairing: incomplete evidence never qualifies. */
import assert from 'node:assert/strict';
import { pairOrder, studioCell, pairedSummary, admitTrace, SECTIONS } from './engine-protocol.mjs';
import { summarize } from './trace-analysis.mjs';
const orders=Array.from({length:10},(_,i)=>pairOrder(i+1));
assert.equal(orders.filter(o=>o[0]==='tsl').length,5);
for(const environment of ['build','dev'])for(const cache of ['cold','warm']){
 const pairs=Array.from({length:8},(_,i)=>i+1).filter(i=>{const c=studioCell(i);return c.environment===environment&&c.cache===cache;});
 assert.equal(pairs.length,2);assert.notDeepEqual(pairOrder(pairs[0]),pairOrder(pairs[1]));
}
const pass=(pair,engine,value)=>({pair,preset:'bois',engine,valid:true,environment:'build',cache:'cold',summary:{gpu:{total:{median:value}}}});
const passes=[pass(1,'tsl',1),pass(1,'wasm',2),pass(2,'wasm',9),pass(2,'tsl',10)];
const summary=pairedSummary(passes,['bois'],2,'trace')[0];
assert.equal(summary.ratio.median,1.45);assert.equal(summary.qualifies,false);
assert.notEqual(summary.ratio.median,(2+9)/(1+10),'Median of paired ratios, not ratio of medians.');
assert.equal(pairedSummary(passes.slice(0,3),['bois'],2,'trace')[0].complete,false);
assert.equal(pairedSummary([...passes,passes[0]],['bois'],2,'trace')[0].complete,false);
const boundary=[pass(1,'tsl',100),pass(1,'wasm',103),pass(2,'wasm',103),pass(2,'tsl',100)];
assert.equal(pairedSummary(boundary,['bois'],2,'trace')[0].qualifies,true);
boundary[1].summary.gpu.total.median=103.001;
assert.equal(pairedSummary(boundary,['bois'],2,'trace')[0].qualifies,false);
const startup=passes.map(p=>({...p,summary:{fromFirstRafMs:p.engine==='tsl'?10:9}}));
assert.equal(pairedSummary(startup,['bois'],2,'startup')[0].deltaMedian,-1);
assert.equal(pairedSummary(startup,['bois'],2,'startup')[0].qualifies,true);
assert.equal(pairedSummary(startup,['bois'],2,'startup')[1].qualifies,false,'Missing warm captures');
const surfaces=pairedSummary(startup,['bois'],2,'startup',['studio','bench']);
assert.equal(surfaces.length,4);assert.equal(surfaces.filter(s=>s.surface==='bench').every(s=>!s.complete),true);
const mixed=startup.map(p=>({...p,surface:p.engine==='tsl'?'studio':'bench'}));
assert.equal(pairedSummary(mixed,['bois'],2,'startup',['studio','bench']).every(s=>!s.complete),true,'Never pair different surfaces');
const raw={engine:'wasm',frames:[{id:0,rafMs:100,intervalMs:null,cpuMs:1,substeps:1,simulationTime:1},{id:1,rafMs:117,intervalMs:17,cpuMs:1,substeps:1,simulationTime:2}],
 gpu:[0,1].map(i=>({frameId:i,rafMs:100+17*i,totalMs:2,spanMs:3,renderPassSumMs:4,computeMs:null,simulationMs:null,lightMs:null,renderMs:2,
 sections:Object.fromEntries(SECTIONS.map(s=>[s,{status:'present',ms:1}]))})),errors:[],droppedRecords:0,readbacks:{outsideSnapshot:0,snapshot:2},rafTimestampsMs:[100,117]};
const conditions={method:'flame-core-window-gpu-trace-v2',engine:'wasm',gpuSupported:true,gpuRequested:true,bloomPasses:'complete'};
admitTrace(raw,conditions,'wasm',2);
assert.throws(()=>admitTrace(raw,conditions,'tsl',2));
assert.throws(()=>admitTrace({...raw,droppedRecords:1},conditions,'wasm',2));
assert.throws(()=>admitTrace({...raw,readbacks:{outsideSnapshot:1,snapshot:2}},conditions,'wasm',2));
const absent=structuredClone(raw);for(const s of absent.gpu)s.sections.simulation={status:'absent',ms:null};
assert.throws(()=>admitTrace(absent,conditions,'wasm',2));
const stats=summarize(absent);assert.equal(stats.gpu.simulation,null);assert.equal(stats.gpu.compute,null);assert.equal(stats.gpu.sections.simulation,null);assert.equal(stats.gpu.total.count,2);
console.log('C44 protocol: PASS — orders, matrix, paired ratios, limits, missing/duplicate evidence, engine, readbacks, truncation, null sections.');
