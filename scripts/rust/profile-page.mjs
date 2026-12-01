/** C54 bench-only page: one engine per page, isolated render passes on a restored field. No timing here leaves the page during a sample. */
window.__C54_ERRORS__=[];addEventListener('error',e=>window.__C54_ERRORS__.push(String(e.error??e.message)));addEventListener('unhandledrejection',e=>window.__C54_ERRORS__.push(String(e.reason)));
const query=new URLSearchParams(location.search),engine=query.get('engine'),recipe=query.get('recipe')??'bois';
const canvas=document.querySelector('canvas'),RENDER={raySteps:96,renderScale:0.5},SIM_TIME=8,STEPS=480;
export const PASSES=['occupancy','light','raymarch','temporal','bloom','composite'];
const raf=()=>new Promise(r=>requestAnimationFrame(r));
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);};
const sha256=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
const field=async()=>new Uint8Array(await (await fetch(`/artifacts/refonte/C54/fields/${recipe}.rgba16`,{cache:'no-store'})).arrayBuffer());
// Union of one sample's pass intervals, in ns; overlapping passes count once.
const union=ranges=>{let end=0n,total=0n;for(const[a,b]of ranges.toSorted((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:0)){if(a===0n||b<a)throw Error('Timestamp invalide');if(b>end){total+=b-(a>end?a:end);end=b;}}return Number(total);};
const median=a=>{const s=a.toSorted((x,y)=>x-y);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
let hidden=0;const watch=()=>{if(document.hidden)hidden++;};

async function tsl(){
  const {FlameCore}=await import('../../src/core/FlameCore.ts');
  const {installTslDiagnostics}=await import('../../src/core-app/traceTsl.ts');
  const core=await FlameCore.create({canvas,preset:recipe,tier:'M',maxPixelRatio:1});
  await core.warmup();core.setRenderParams(RENDER);
  const renderer=core.renderer,device=renderer.backend.device,solver=core.solver,volume=core.volume;
  device.addEventListener('uncapturederror',e=>window.__C54_ERRORS__.push(String(e.error?.message??e.error)));
  const texture=()=>renderer.backend.get(solver.scalars).texture;
  const [nx,ny,nz]=solver.grid.dims;
  async function read(){const row=Math.ceil(nx*8/256)*256,buffer=device.createBuffer({size:row*ny*nz,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const e=device.createCommandEncoder();e.copyTextureToBuffer({texture:texture()},{buffer,bytesPerRow:row,rowsPerImage:ny},{width:nx,height:ny,depthOrArrayLayers:nz});device.queue.submit([e.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);const src=new Uint8Array(buffer.getMappedRange()),out=new Uint8Array(nx*8*ny*nz);
    for(let i=0;i<ny*nz;i++)out.set(src.subarray(i*row,i*row+nx*8),i*nx*8);buffer.unmap();buffer.destroy();return out;}
  const hold=async()=>{for(let i=0;i<32;i++){await raf();watch();core.renderFrame();await device.queue.onSubmittedWorkDone();}};
  // Section of a render call, as the C45 trace classifies it.
  const classify=o=>o===core.scene?'scene':o===volume.volumeScene?'raymarch':o.name?.startsWith('Bloom')?'bloom':o.name==='core/temporal-volume'?'temporal':'composite';
  const pipeline=volume.pipeline,frame={renderer};
  const run={
    occupancy:()=>{if(volume.u.emptySpaceSkip.value===1){renderer.compute(volume.occupancyPass);renderer.compute(volume.dilationPass);}},
    light:()=>renderer.compute(volume.lightComputePass),
    raymarch:()=>volume.volumePass.updateBefore(frame),
    temporal:()=>volume.temporalPass.updateBefore(frame),
    bloom:()=>volume.bloomPass.updateBefore(frame),
    composite:()=>pipeline.render(),
  };
  return {
    info:{engine,recipe,three:(await import('three/webgpu')).REVISION,dims:solver.grid.dims,params:core.renderParams,skip:volume.u.emptySpaceSkip.value},
    // Reference field: fixed 480 steps from a reset, the bench's 8 s state.
    async capture(){solver.reset();for(let i=0;i<STEPS;i++){if(i%2===0){await raf();watch();}solver.step(1/60);}
      const bytes=await read(),shader=await renderer.debug.getShaderAsync(volume.volumeScene,core.camera,volume.mesh);
      return {scalars:base64(bytes),sha256:await sha256(bytes),wgsl:shader.fragmentShader,simulationTime:solver.simulationTime,hidden};},
    async restore(){const bytes=await field();device.queue.writeTexture({texture:texture()},bytes,{bytesPerRow:nx*8,rowsPerImage:ny},{width:nx,height:ny,depthOrArrayLayers:nz});
      solver.simulationTime=SIM_TIME;await hold();const back=await read();
      const size=t=>t&&[t.width,t.height];
      return {sha256:await sha256(bytes),readback:await sha256(back),targets:{volume:size(volume.volumePass.renderTarget),temporal:volume.temporalPass.targets?.map(size),bloom:size(volume.bloomPass.getTextureNode?.().value?.image)}};},
    async profile(pass,warmup,frames){
      const diag=installTslDiagnostics(core),original=renderer.render,target=pass;
      // Only the profiled pass's own draws run; a quad never re-triggers its producers.
      renderer.render=function(object,...rest){return classify(object)===target?original.call(renderer,object,...rest):undefined;};
      try{diag.reset();
        for(let i=0;i<warmup+frames;i++){watch();if(i>=warmup)diag.beginFrame(i-warmup);run[pass]();if(i>=warmup)diag.endFrame();await device.queue.onSubmittedWorkDone();}
        const records=await diag.read(),rows=Array.from({length:frames},()=>[]);
        for(const r of records)rows[r.frameIndex].push([BigInt(r.startNs),BigInt(r.endNs)]);
        return rowsMs(rows.map(r=>r.length?union(r)/1e6:NaN),rows.map(r=>r.length)); // WebGPU ticks are ns.
      }finally{renderer.render=original;diag.dispose();}
    },
    dispose(){core.dispose();},
  };
}

async function wasm(){
  const mod=await import(/* @vite-ignore */ '/artifacts/refonte/C54/wasm-pkg/flame_wasm.js');await mod.default();
  const bench=await mod.create(canvas,undefined,recipe,JSON.stringify(RENDER));
  const hold=async()=>{for(let i=0;i<32;i++){await raf();watch();bench.frame(-1,false,false);await bench.finish();}};
  return {
    info:{engine,recipe,wgpu:'30.0.2',...JSON.parse(bench.profile_info())},
    async restore(){const bytes=await field();bench.restore_scalars(bytes,STEPS);await hold();return {sha256:await sha256(bytes)};},
    async profile(pass,warmup,frames){
      for(let i=0;i<warmup+frames;i++){watch();bench.profile_post(pass,i>=warmup?i-warmup:-1);await bench.finish();}
      const data=JSON.parse(await bench.profile_ticks(pass,frames)),ticks=data.ticks.map(BigInt),rows=[],counts=[];
      for(let f=0;f<frames;f++){const ranges=[];for(let s=data.sections[0];s<data.sections[1];s++){const a=ticks[f*data.stride+s*2],b=ticks[f*data.stride+s*2+1];if(a>0n)ranges.push([a,b]);}
        counts.push(ranges.length);rows.push(ranges.length?union(ranges)*data.periodNs/1e6:NaN);}
      return rowsMs(rows,counts);
    },
    dispose(){bench.dispose();bench.dispose();},
  };
}
function rowsMs(rows,counts){const valid=rows.filter(Number.isFinite);return {medianMs:valid.length?median(valid):null,samples:valid.length,passes:[...new Set(counts)],rowsMs:rows};}

try{
  const api=engine==='tsl'?await tsl():engine==='wasm'?await wasm():null;
  if(!api)throw Error('engine=tsl|wasm requis');
  window.__C54__={...api,hidden:()=>hidden,errors:()=>window.__C54_ERRORS__};
}catch(error){window.__C54_ERRORS__.push(String(error.stack??error));}
