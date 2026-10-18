import { createAuthoredFlowForce, flowForceDelta } from '/src/volume/authoredFlowForces.ts';
import { setAuthoredFlowForces, syncAuthoredFlowForces } from '/src/volume/engine/volumeFlowForceOps.ts';
import { prepareMotion, advanceMotion } from './flame-motion-probes.mjs';
const DT=1/120;
const check=(ok,m)=>{if(!ok)throw new Error(m)};
const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(v=>v.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>new Uint32Array(a.buffer).every((v,i)=>v===new Uint32Array(b.buffer)[i]);
const smooth=v=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t)};
export async function forceOperatorProbes(c) {
 const e=c.engine;e.clearEmitterScene();e.reset();
 Object.assign(c.controls,{flowForces:[],emissionEnabled:false,collisionsEnabled:false,buoyancy:0,smokeWeight:0,turbulence:0,velocityDamping:0,paused:true});
 e.applyControls({...c.controls},false);
 for(const k of ['uBuoyancy','uWeight','uTurbulence','uVelDamping','uFloorFilmLift'])e[k].value=0;
 e.emitterWindSlots.forEach(s=>s.activity.value=0);
 const center=e.volumeCenter.toArray(),size=e.volumeWorldSize.toArray();
 const make=(kind,i=0)=>({...createAuthoredFlowForce(kind,'probe-'+i),center:[...center],radius:Math.min(...size)*.35,strength:kind==='impulse'?5:2});
 const tests=[{name:'empty',forces:[],end:DT},
 ...['wind','vortex','impulse'].map(kind=>({name:kind,forces:[make(kind)],end:DT})),
 {name:'negative-vortex',forces:[{...make('vortex'),strength:-2,axis:[1,0,0]}],end:DT},
 {name:'disabled',forces:[{...make('wind'),enabled:false}],end:DT},
 {name:'before-start',forces:[{...make('wind'),start:1}],end:DT},
 {name:'partial-interval',forces:[{...make('wind'),start:DT/2}],end:DT},
 {name:'expired',forces:[{...make('wind'),duration:.01}],end:1},
 {name:'impulse-first',forces:[{...make('impulse'),start:DT}],end:DT},
 {name:'impulse-next',forces:[{...make('impulse'),start:DT}],end:2*DT},
 {name:'eight-cap',forces:Array.from({length:8},(_,i)=>({...make('impulse',i),strength:20,radius:100})),end:DT}];
 const records=[];
 for(const t of tests){c.seed(e.velocityA,[0,0,0,0]);c.seed(e.dyeA,[0,0,0,0]);setAuthoredFlowForces(e,t.forces);syncAuthoredFlowForces(e,t.end,DT);e.uDt.value=DT;
  await c.compute(e.advectVelocityForcePass);const values=await c.read(e.velocityB);let violations=0,active=0,maxError=0,maxRatio=0,maxSpeed=0;
  for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++){
   const uv=[(x+.5)/c.grid[0],(y+.5)/c.grid[1],(z+.5)/c.grid[2]],p=uv.map((v,k)=>(v-.5)*size[k]+center[k]),d=flowForceDelta(t.forces,p,t.end,DT),edge=Math.min(...uv,...uv.map(v=>1-v)),fade=smooth(edge/.08),i=((z*c.grid[1]+y)*c.grid[0]+x)*4;
   maxSpeed=Math.max(maxSpeed,Math.hypot(values[i],values[i+1],values[i+2]));if(Math.hypot(...d)>1e-7)active++;
   for(let k=0;k<4;k++){const expected=k===3?0:d[k]*fade,error=Math.abs(values[i+k]-expected),tolerance=.0001+Math.abs(expected)/1024;
    maxError=Math.max(maxError,error);maxRatio=Math.max(maxRatio,error/tolerance);if(!Number.isFinite(values[i+k])||error>tolerance)violations++;}
  }
  check(violations===0,t.name+' shader/CPU mismatch '+violations+' ratio '+maxRatio);
  if(['wind','vortex','impulse','negative-vortex','eight-cap'].includes(t.name))check(active>0&&maxSpeed>0,t.name+' vacuous');
  if(['empty','disabled','before-start','expired','impulse-next'].includes(t.name))check(maxSpeed===0,t.name+' should be inert');
  records.push({name:t.name,end:t.end,activeCount:e.uFlowForceActiveCount.value,activeVoxels:active,maxError,maxRatio,maxSpeed,violations,decodedVelocitySha256:await hash(values)});
 }
 // Non-zero input: the zero-gain variant must retain the original kernel exactly.
 c.seed(e.velocityA,(x,y,z)=>[Math.sin(x)*.2,Math.cos(y)*.1,Math.sin(z)*.3,0]);setAuthoredFlowForces(e,[]);
 await c.compute(e.advectVelocityPass);const classic=await c.read(e.velocityB);await c.compute(e.advectVelocityForcePass);const variant=await c.read(e.velocityB);
 check(same(classic,variant),'Idle variant changes the historical velocity field');
 return {method:'authored-force-held-input-gpu-v1',dt:DT,grid:c.grid,worldCenter:center,worldSize:size,tolerance:'absolute 0.0001 + abs(expected)/1024, declared before measurement',records,idleParity:{exact:true,classic:await hash(classic),variant:await hash(variant)},readbacks:'explicit phases only'};
}
async function readPressure(c) {
 const gpu=c.engine.getNativeTexture(c.engine.pressureA);check(gpu.format==='r32float','Expected scalar pressure storage');
 const row=Math.ceil(c.grid[0]*4/256)*256,buffer=c.runtime.device.createBuffer({size:row*c.grid[1]*c.grid[2],usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToBuffer({texture:gpu},{buffer,bytesPerRow:row,rowsPerImage:c.grid[1]},{width:c.grid[0],height:c.grid[1],depthOrArrayLayers:c.grid[2]});c.runtime.device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);
 const view=new DataView(buffer.getMappedRange()),values=new Float32Array(c.n);for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++)values[(z*c.grid[1]+y)*c.grid[0]+x]=view.getFloat32((z*c.grid[1]+y)*row+x*4,true);return values;
 }finally{buffer.destroy()}
}
async function fields(c){const r={};for(const name of ['velocityA','dyeA','flameA','pressureA']){const a=name==='pressureA'?await readPressure(c):await c.read(c.engine[name]);check(a.every(Number.isFinite),'nonfinite '+name);r[name]=await hash(a);}return r;}
export async function forceSceneProbes(c,kind) {
 const e=c.engine,records=[];
 for(const mode of ['off','on','replay']){
  await prepareMotion(c,'torch',0);
  const f={...createAuthoredFlowForce(kind,'scene-force'),center:e.volumeCenter.toArray(),radius:Math.min(...e.volumeWorldSize.toArray())*.4,strength:kind==='impulse'?5:3,start:kind==='impulse'?.25:0,duration:2,enabled:mode!=='off'};
  c.controls.flowForces=[f];e.applyControls({...c.controls},false);
  await advanceMotion(c,120);
  const h=await fields(c),v=await c.read(e.velocityA),d=await c.read(e.dyeA);let smoke=0,maxSpeed=0;
  for(let i=0;i<c.n;i++){smoke+=d[i*4];maxSpeed=Math.max(maxSpeed,Math.hypot(v[i*4],v[i*4+1],v[i*4+2]));}
  check(smoke>0&&maxSpeed>0,'Vacuous torch replay');c.render();
  records.push({mode,time:e.simulationTime,steps:c.motion.step,dispatches:c.motion.dispatches,fields:h,smoke,maxSpeed,png:e.canvas.toDataURL('image/png').split(',')[1]});
 }
 check(JSON.stringify(records[1].fields)===JSON.stringify(records[2].fields),kind+' replay differs');
 check(records[0].fields.velocityA!==records[1].fields.velocityA,kind+' does not change flow');
 check(records.every(r=>r.dispatches===records[0].dispatches),'Force adds a dispatch');
 c.controls.flowForces=[];e.applyControls({...c.controls},false);syncAuthoredFlowForces(e,e.simulationTime,DT);
 check(e.uFlowForceActiveCount.value===0,'Rollback not inert');
 return {kind,quality:c.quality,grid:c.grid,records,replayExact:true,rollback:true,source:'existing torch recipe, fixed 120 steps; no physical validation'};
}
