/** Deterministic offline analysis. Frames are not treated as independent pairs. */
import {readFile,writeFile,readdir} from 'node:fs/promises';
import path from 'node:path';
const dir=process.env.S1_OUT??'artifacts/refonte/C38/qualification';
const read=async name=>JSON.parse(await readFile(path.join(dir,name),'utf8'));
const quantile=(a,p)=>{const s=a.toSorted((a,b)=>a-b),x=(s.length-1)*p,i=Math.floor(x);return s[i]+(s[Math.min(i+1,s.length-1)]-s[i])*(x-i);};
const median=a=>quantile(a,.5);
const stats=a=>({n:a.length,min:Math.min(...a),p05:quantile(a,.05),q1:quantile(a,.25),median:median(a),q3:quantile(a,.75),p95:quantile(a,.95),max:Math.max(...a)});
function paired(a){
 let seed=0x38abbaa;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
 const bootstrap=Array.from({length:20000},()=>median(Array.from({length:a.length},()=>a[Math.floor(random()*a.length)])));
 return {...stats(a),bootstrap95Median:[quantile(bootstrap,.025),quantile(bootstrap,.975)],negative:a.filter(x=>x<0).length,values:a};
}
function union(ranges){
 let total=0n,end=0n;for(const[a,b]of ranges.map(r=>r.map(BigInt)).sort((a,b)=>a[0]<b[0]?-1:1)){if(a===0n||b<a)throw new Error('Invalid timestamp');if(b>end){total+=b-(a>end?a:end);end=b;}}return Number(total)/1e6;
}
function rows(d){
 if(d.engine==='tsl')return d.rowsMs;
 return Array.from({length:d.frames},(_,f)=>{const rs=Array.from({length:d.sections.length},(_,s)=>d.ticks.slice(f*(d.timestampStride??32)+s*2,f*(d.timestampStride??32)+s*2+2));return [union(rs.slice(0,1)),union(rs.slice(1,4)),union(rs.slice(4)),union(rs)].map(n=>n*(d.timestampPeriodNs??1));});
}
const files=(await readdir(dir)).filter(n=>/^\d+-(cold|warm)-(tsl|wasm).json$/.test(n));
if(files.length!==40)throw new Error(`Expected 40 runs, got ${files.length}`);
const runs=await Promise.all(files.map(read));
if(new Set(runs.map(r=>r.profile)).size!==40||new Set(runs.map(r=>r.pid)).size!==40)throw new Error('Process/profile reused');
for(const r of runs)if(r.hidden||r.errors.length||r.gpu?.hidden)throw new Error('Invalid run');
const startup={},decomposition={};
for(const condition of ['cold','warm']){
 const group=runs.filter(r=>r.condition===condition),pairs=[];
 for(let pair=0;pair<10;pair++){const tsl=group.find(r=>r.pair===pair&&r.engine==='tsl'),wasm=group.find(r=>r.pair===pair&&r.engine==='wasm');if(!tsl||!wasm)throw new Error('Missing pair');pairs.push({pair,tsl:tsl.startupMs,wasm:wasm.startupMs,deltaMs:wasm.startupMs-tsl.startupMs,ratio:wasm.startupMs/tsl.startupMs,readyTsl:tsl.readyMs,readyWasm:wasm.readyMs,readyDeltaMs:wasm.readyMs-tsl.readyMs});}
 startup[condition]={pairs,tsl:stats(pairs.map(p=>p.tsl)),wasm:stats(pairs.map(p=>p.wasm)),pairedDeltaMs:paired(pairs.map(p=>p.deltaMs)),pairedRatio:stats(pairs.map(p=>p.ratio)),readyPairedDeltaMs:paired(pairs.map(p=>p.readyDeltaMs)),readyTsl:stats(pairs.map(p=>p.readyTsl)),readyWasm:stats(pairs.map(p=>p.readyWasm))};
 decomposition[condition]={};
 for(const engine of ['tsl','wasm']){
  const g=group.filter(r=>r.engine===engine);const keys=[...new Set(g.flatMap(r=>Object.keys(r.instrumentation.sums)))];
  decomposition[condition][engine]={sums:Object.fromEntries(keys.map(k=>[k,stats(g.map(r=>r.instrumentation.sums[k]??0))])),firstSubmitToCompleteMs:stats(g.map(r=>r.instrumentation.firstSubmitToCompleteMs)),lastSubmitToCompleteMs:stats(g.map(r=>r.instrumentation.lastSubmitToCompleteMs)),shaderTransformMs:stats(g.map(r=>r.instrumentation.shaderTransformMs)),shaderCounts:g.map(r=>r.instrumentation.shaders.length),pipelineCounts:g.map(r=>r.instrumentation.pipelines.length)};
 }
}
const gpuRuns=runs.filter(r=>r.gpu).map(r=>{
 if(r.gpu.frames!==600||r.gpu.warmup!==120)throw new Error('GPU window incomplete');
 const rs=rows(r.gpu);return {pair:r.pair,engine:r.engine,sections:Array.from({length:4},(_,i)=>stats(rs.map(r=>r[i])))};
});
const gpuPairs=Array.from({length:10},(_,pair)=>{const a=gpuRuns.find(r=>r.pair===pair&&r.engine==='tsl'),b=gpuRuns.find(r=>r.pair===pair&&r.engine==='wasm');return{pair,tsl:a.sections[3].median,wasm:b.sections[3].median,deltaMs:b.sections[3].median-a.sections[3].median,ratio:b.sections[3].median/a.sections[3].median};});
const native=await read('native/measurements.json'),nativeRows=rows(native);
if(!native.singleInFlight||native.frames!==600||native.warmup!==120)throw new Error('Native single flight protocol missing');
let overlaps=0;for(let f=1;f<native.frames;f++){const prev=Array.from({length:native.sections.length},(_,s)=>BigInt(native.ticks[(f-1)*(native.timestampStride??32)+s*2+1])).reduce((a,b)=>a>b?a:b),start=BigInt(native.ticks[f*(native.timestampStride??32)]);if(start<prev)overlaps++;}
const images={};for(const seconds of [2,8,15])images[seconds]={own:await read(`image-own-${seconds}s.json`),fixed:await read(`image-fixed-${seconds}s.json`)};
const gpu={pairs:gpuPairs,pairedDeltaMs:paired(gpuPairs.map(p=>p.deltaMs)),pairedRatio:stats(gpuPairs.map(p=>p.ratio)),runs:gpuRuns};
const result={method:'Median per run, then paired median of ten independent runs; 20,000 paired bootstrap resamples, fixed seed; 95% percentile interval descriptive. Inclusive startup spans are not added.',startup,decomposition,gpu,native:{startupMs:native.startupMs,wallMs:native.wallMs,wallMsPerFrame:native.wallMs/native.frames,overlappingAdjacentFrames:overlaps,sections:Array.from({length:4},(_,i)=>stats(nativeRows.map(r=>r[i])))},machineLoad:{cpuBusyFraction:stats(runs.map(r=>r.cpuBusyFraction)),oneMinuteLoad:stats(runs.flatMap(r=>[r.before.loadavg[0],r.after.loadavg[0]])),chrome:[...new Set(runs.map(r=>r.chrome))]},images,verdict:{a:gpu.pairedDeltaMs.median<=0,bCold:startup.cold.pairedDeltaMs.median<=0,bWarm:startup.warm.pairedDeltaMs.median<=0,bIncludingImportsCold:startup.cold.readyPairedDeltaMs.median<=0,bIncludingImportsWarm:startup.warm.readyPairedDeltaMs.median<=0,c:'Requires visual assessment alongside image metrics'}};
await writeFile(path.join(dir,'summary.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({startup,gpu:{...gpu,runs:undefined},native:result.native,machineLoad:result.machineLoad,verdict:result.verdict},null,2));
