// Explicit operator-only probe. No animation loop and no production mutation.
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',v))].map(v=>v.toString(16).padStart(2,'0')).join('');
const names=['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource'];
const scalar=n=>n.startsWith('flame');
const encode=async values=>{
 const bytes=new Uint8Array(values.buffer,values.byteOffset,values.byteLength);
 check(new Uint8Array(new Float32Array([1]).buffer).join(',')==='0,0,128,63','Little-endian float32 required');
 const compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 let text='';for(let i=0;i<compressed.length;i+=16384)text+=String.fromCharCode(...compressed.subarray(i,i+16384));
 return {encoding:'gzip-float32-le-decoded-level0-v1',bytes:bytes.length,sha256:await hash(bytes),gzipBytes:compressed.length,gzipSha256:await hash(compressed),data:btoa(text)};
};
export async function prepareScalarTransport(c){
 check(!c.scalarTransport,'Probe already prepared');const e=c.engine,saved=[];
 for(const name of names){const values=await c.read(e[name]);check(values.every(Number.isFinite),'Nonfinite initial '+name);saved.push({name,values,hash:await hash(values)});}
 const uniforms=['uDt','uCooling','uDissipation','uCollisionsEnabled','uFlameLifespan'];
 const state={saved,uniforms,values:uniforms.map(n=>e[n].value),world:e.uVolumeWorldSize.value.clone(),options:{...e.flameOptions},beforeClock:e.simulationTime};
 c.scalarTransport=state;e.setFlameOptions({enabled:true,activeBox:false,smokePerSecond:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0});
 e.uVolumeWorldSize.value.set(...c.grid);e.uCooling.value=0;e.uDissipation.value=0;e.uCollisionsEnabled.value=0;e.uFlameLifespan.value=0;
 for(const name of ['advectDyePass','commitAdvectedDyePass','maccormackCorrectDyePass','maccormackCommitDyePass','advectFlamePass','finalizeFlamePass'])check(e[name],'Missing existing pass '+name);
 return {grid:c.grid,quality:c.quality,worldUniformOverride:[...c.grid],velocityUnit:1,cellSize:1,cooling:0,dissipation:0,collisions:0,lifespanUniform:0,sourceInjection:false,velocityTransport:false,pressureProjection:false,wholeSimulation:false,formats:{dye:e.getNativeTexture(e.dyeA).format,flame:e.getNativeTexture(e.flameA).format},originalWorld:state.world.toArray(),clock:e.simulationTime,beforeHashes:Object.fromEntries(saved.map(s=>[s.name,s.hash]))};
}
export async function scalarTransportCase(c,{axis,courant,scheme}){
 check(c.scalarTransport&&[0,1,2].includes(axis)&&[0,.25,.5,1].includes(courant)&&['semi-lagrangian','maccormack'].includes(scheme),'Invalid scalar probe');
 const e=c.engine,center=Math.floor(c.grid[axis]/4),sigma=2,amplitude=.75;
 const gaussian=(x,y,z)=>amplitude*Math.exp(-.5*(([x,y,z][axis]-center)/sigma)**2);
 c.seed(e.velocityA,[axis===0?1:0,axis===1?1:0,axis===2?1:0,0]);
 c.seed(e.dyeA,(x,y,z)=>{const v=gaussian(x,y,z);return [v,v,0,0];});c.seed(e.dyeB,[0,0,0,0]);
 c.seed(e.flameA,gaussian);c.seed(e.flameB,0);c.seed(e.flameSource,0);e.uDt.value=courant;
 const passes=[e.advectDyePass,...(scheme==='maccormack'?[e.maccormackCorrectDyePass,e.maccormackCommitDyePass]:[]),e.commitAdvectedDyePass,e.advectFlamePass,e.finalizeFlamePass];
 const snapshots=[];let previous=0;
 for(const step of [0,1,8,32]){
  if(step>previous)await c.compute(...Array.from({length:step-previous},()=>passes).flat());
  const fields={};for(const name of ['dyeA','flameA']){const values=await c.read(e[name]);check(values.every(Number.isFinite),'Nonfinite '+name);fields[name]={channels:values.length/c.n,gpuFormat:e.getNativeTexture(e[name]).format,...await encode(values)};}
  snapshots.push({step,fields});previous=step;
 }
 check(c.errors.length===0,c.errors.join(';'));check(e.simulationTime===c.scalarTransport.beforeClock,'Probe advanced physical clock');
 return {axis,courant,scheme,lifetimeScheme:'semi-lagrangian',grid:c.grid,center,sigma,amplitude,steps:32,dispatches:32*passes.length,snapshots,errors:[...c.errors],physicalClockUnchanged:true};
}
export async function restoreScalarTransport(c){
 const e=c.engine,s=c.scalarTransport;check(s,'No prepared scalar probe');
 e.setFlameOptions(s.options);e.uVolumeWorldSize.value.copy(s.world);s.uniforms.forEach((n,i)=>e[n].value=s.values[i]);
 for(const f of s.saved)c.seed(e[f.name],(x,y,z)=>{const i=(z*c.grid[1]+y)*c.grid[0]+x;return scalar(f.name)?f.values[i]:Array.from(f.values.subarray(i*4,i*4+4));});
 await c.runtime.device.queue.onSubmittedWorkDone();const after={};for(const f of s.saved){after[f.name]=await hash(await c.read(e[f.name]));check(after[f.name]===f.hash,'Canonical field restoration differs '+f.name);}
 check(e.simulationTime===s.beforeClock,'Clock restoration differs');check(c.errors.length===0,c.errors.join(';'));
 c.scalarTransport=null;return {method:'seven-decoded-canonical-fields-and-uniforms-restored-v1',before:Object.fromEntries(s.saved.map(f=>[f.name,f.hash])),after,wholeGpuState:false,clockUnchanged:true};
}
