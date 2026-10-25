/** Raw-to-summary only; never substitutes CPU wall time for GPU timestamps. */
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
const root=new URL('../../artifacts/refonte/C38/',import.meta.url);
const read=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const median=a=>{const s=a.toSorted((a,b)=>a-b),n=s.length;return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2;};
function union(ranges){
 const sorted=ranges.map(([a,b])=>[BigInt(a),BigInt(b)]).sort((a,b)=>a[0]<b[0]?-1:1);let total=0n,end=0n;
 for(const[a,b]of sorted){if(a===0n||b<a)throw new Error('Invalid GPU timestamp range');if(b>end){total+=b-(a>end?a:end);end=b;}}
 return Number(total)/1e6;
}
function rows(data){
 if(data.engine==='tsl')return data.rowsMs;
 return Array.from({length:data.frames},(_,f)=>{
  const ranges=Array.from({length:data.sections.length},(_,s)=>data.ticks.slice(f*(data.timestampStride??32)+s*2,f*(data.timestampStride??32)+s*2+2));
  return [union(ranges.slice(0,1)),union(ranges.slice(1,4)),union(ranges.slice(4)),union(ranges)].map(v=>v*(data.timestampPeriodNs??1));
 });
}
const names=(await readdir(new URL('web/',root))).filter(n=>/^\d+-(tsl|wasm)\.json$/.test(n)).sort();
const runs=[];
for(const name of names){const data=await read('web/'+name);if(data.frames!==600||data.warmup!==120||data.errors.length||data.hidden)throw new Error('Invalid run '+name);
 const r=rows(data);runs.push({file:name,engine:data.engine,frames:data.frames,warmup:data.warmup,startupMs:data.startupMs,readyMs:data.readyMs,medianMs:Array.from({length:4},(_,i)=>median(r.map(r=>r[i]))),rowsMs:r});}
const pairs=runs.filter(r=>r.engine==='tsl').map(tsl=>{const wasm=runs.find(r=>r.file===tsl.file.replace('tsl','wasm'));if(!wasm)throw new Error('Unpaired '+tsl.file);return{tsl:tsl.file,wasm:wasm.file,gpuDeltaMs:wasm.medianMs[3]-tsl.medianMs[3],gpuRatio:wasm.medianMs[3]/tsl.medianMs[3],startupDeltaMs:wasm.startupMs-tsl.startupMs,startupRatio:wasm.startupMs/tsl.startupMs};});
const native=await read('native/measurements.json'),nr=rows(native);
const size={};for(const name of ['flame_wasm_bg.wasm','flame_wasm.js']){const bytes=await readFile(new URL('../../artifacts/refonte/C38/target/wasm-pkg/'+name,import.meta.url));size[name]={raw:bytes.length,gzip:gzipSync(bytes,{level:9}).length};}
const summary={schema:1,sections:['simulation','light','render','total-union'],method:'Median per run, then median of paired differences. GPU ranges union as C17; no summed overlapping passes.',runs,pairs,paired:{gpuDeltaMs:median(pairs.map(p=>p.gpuDeltaMs)),gpuRatio:median(pairs.map(p=>p.gpuRatio)),startupDeltaMs:median(pairs.map(p=>p.startupDeltaMs)),startupRatio:median(pairs.map(p=>p.startupRatio))},native:{startupMs:native.startupMs,frames:native.frames,warmup:native.warmup,medianMs:Array.from({length:4},(_,i)=>median(nr.map(r=>r[i])))},size};
await writeFile(new URL('summary.json',root),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({...summary,runs:runs.map(({rowsMs,...r})=>r)},null,2));
