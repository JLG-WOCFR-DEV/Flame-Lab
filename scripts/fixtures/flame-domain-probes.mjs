import { computeFlameActiveBox } from '/src/volume/flameActiveBox.ts';
import { tagTimestampedComputeGroup, getThreeTimestampBackend } from '/src/diagnostics/gpuPassProfiler.ts';

/** Attribute the failed cost gate without changing any simulation pass. */
export async function profileFlameDomain(c) {
  const e=c.engine;
  await benchmarkFlameDomain(c);
  const backend=getThreeTimestampBackend(e.renderer);
  const variants=[
    {name:'dense-advection',boxed:false,nodes:[e.advectFlamePass]},
    {name:'boxed-advection-only',boxed:true,nodes:[e.advectFlamePass]},
    {name:'bounds-only',boxed:true,nodes:[e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass]},
    {name:'clear-finalize-only',boxed:true,nodes:[e.clearFlameBoundsPass,e.finalizeFlameBoundsPass]},
    {name:'reduction-only',boxed:true,nodes:[e.reduceFlameBoundsPass]},
  ];
  const samples=[];
  for(let round=0;round<9;round++)for(const v of (round%2?[...variants].reverse():variants)) {
    // Establish identical non-empty bounds before each isolated phase.
    e.setFlameOptions({activeBox:true});
    await c.compute(e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass);
    e.setFlameOptions({activeBox:v.boxed});
    const nodes=tagTimestampedComputeGroup([...v.nodes],9_100_050+variants.indexOf(v));
    await e.renderer.resolveTimestampsAsync('compute');
    const start=performance.now();
    for(let i=0;i<40;i++)e.renderer.compute(nodes);
    const encoded=performance.now(),uid=backend?.getTimestampUID(nodes);
    await c.runtime.device.queue.onSubmittedWorkDone();
    const completed=performance.now();
    await e.renderer.resolveTimestampsAsync('compute');
    samples.push({name:v.name,round,encodingMs:(encoded-start)/40,wallMs:(completed-start)/40,
      gpuMs:uid&&backend.hasTimestampQuery(uid)?backend.getTimestamp(uid):null});
  }
  e.setFlameOptions({activeBox:false});
  const median=values=>{const s=values.filter(v=>v!==null).sort((a,b)=>a-b);return s.length?s[Math.floor(s.length/2)]:null;};
  return {method:'flame-domain-stage-attribution-v1',grid:c.grid,iterations:40,summary:variants.map(v=>({name:v.name,
    encodingMs:median(samples.filter(s=>s.name===v.name).map(s=>s.encodingMs)),
    wallMs:median(samples.filter(s=>s.name===v.name).map(s=>s.wallMs)),
    gpuMs:median(samples.filter(s=>s.name===v.name).map(s=>s.gpuMs))})),samples,errors:c.errors};
}

/** User-triggered proof. All texture/buffer readbacks happen only in this fixture. */
export async function runFlameDomainProbes(c) {
  const e=c.engine,check=(v,m)=>{if(!v)throw new Error(m);};
  const readBounds=async()=>Array.from(new Uint32Array(await e.renderer.getArrayBufferAsync(e.flameBoundsActive.value))).slice(0,7);
  const update=()=>c.compute(e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass);
  e.clearEmitterScene();e.reset();e.uDt.value=1/120;e.setFlameOptions({enabled:true,activeBox:true});
  const center=c.grid.map(d=>Math.floor(d/2));
  const support=(x,y,z)=>[x,y,z].every((v,k)=>Math.abs(v-center[k])<2)?.5:0;
  c.seed(e.flameA,support);c.seed(e.dyeA,[0,0,0,0]);c.seed(e.velocityA,[0,0,0,0]);
  await update();const initial=await readBounds();
  const field=await c.read(e.flameA);
  const reference=computeFlameActiveBox({grid:c.grid,worldSize:e.volumeWorldSize.toArray(),flame:field,
    density:new Float32Array(c.n),velocity:new Float32Array(c.n*3),deltaSeconds:1/120});
  check(initial.every((v,i)=>v===[...reference.min,...reference.max,reference.hold][i]),'GPU box versus independent CPU oracle');
  const parity=[];
  for(const [name,velocity] of [['still',[0,0,0,0]],['transport',[e.volumeWorldSize.x/c.grid[0]*180,0,-e.volumeWorldSize.z/c.grid[2]*300,0]]]) {
    c.seed(e.velocityA,velocity);e.setFlameOptions({activeBox:true});await update();await c.compute(e.advectFlamePass);
    const boxed=await c.read(e.flameB);e.setFlameOptions({activeBox:false});await c.compute(e.advectFlamePass);
    const dense=await c.read(e.flameB);check(boxed.every((v,i)=>v===dense[i]),'Box truncated '+name);
    parity.push({phase:name,bitEqual:true,bounds:await readBounds()});
  }
  c.seed(e.flameA,(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?.5:0);
  e.setFlameOptions({activeBox:true});await update();const grown=await readBounds();
  check(grown[3]===c.grid[0]&&grown[4]===c.grid[1]&&grown[5]===c.grid[2],'Immediate expansion');
  c.seed(e.flameA,0);c.seed(e.velocityA,[0,0,0,0]);
  for(let i=0;i<122;i++)e.renderer.compute([e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass]);
  await c.runtime.device.queue.onSubmittedWorkDone();const empty=await readBounds();check(empty.slice(0,6).every(v=>v===0),'Delayed contraction');
  // RGBA16F seed encoding sanitizes NaN, so inject it into native R32F instead.
  c.seed(e.flameA,NaN);await update();const invalid=await readBounds();
  check(invalid.slice(0,3).every(v=>v===0)&&invalid.slice(3,6).every((v,i)=>v===c.grid[i]),'Invalid transport requires full box');
  e.reset();check((await readBounds()).slice(3,6).every((v,i)=>v===c.grid[i]),'Reset restores full bounds');
  const reductionCases=[];
  // Exercise reduction lanes and partial edge blocks against the whole-field oracle.
  for(const [name,field,density,velocity,dt] of [
    ['lane-0',(x,y,z)=>x===4&&y===4&&z===4?1:0,[0,0,0,0],[0,0,0,0],1/120],
    ['lane-63',(x,y,z)=>x===7&&y===7&&z===7?1:0,[0,0,0,0],[0,0,0,0],1/120],
    ['edge',(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?1:0,[0,0,0,0],[0,0,0,0],1/120],
    ['density-only',0,(x,y,z)=>[x===1&&y===2&&z===3?.25:0,0,0,0],[0,0,0,0],1/120],
    ['signed-motion',support,[0,0,0,0],(x,y,z)=>[x===0?-120:0,y===0?36:0,z===0?-60:0,0],1/120],
    ['zero-dt',support,[0,0,0,0],[100,100,100,0],0],
    ['nonfinite-edge',(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?NaN:0,[0,0,0,0],[0,0,0,0],1/120],
  ]) {
    e.reset();e.uDt.value=dt;
    c.seed(e.flameA,field);c.seed(e.dyeA,density);c.seed(e.velocityA,velocity);await update();
    const actual=await readBounds(),f=await c.read(e.flameA),d=await c.read(e.dyeA),v=await c.read(e.velocityA);
    const densityValues=new Float32Array(c.n),velocityValues=new Float32Array(c.n*3);
    for(let i=0;i<c.n;i++){densityValues[i]=d[i*4];for(let k=0;k<3;k++)velocityValues[i*3+k]=v[i*4+k];}
    const expected=computeFlameActiveBox({grid:c.grid,worldSize:e.volumeWorldSize.toArray(),flame:f,density:densityValues,velocity:velocityValues,deltaSeconds:dt});
    check(actual.every((value,i)=>value===[...expected.min,...expected.max,expected.hold][i]),'Reduction oracle: '+name);
    reductionCases.push({name,actual,expected});
  }
  check(c.errors.length===0,'GPU errors: '+c.errors.join(';'));
  return {method:'flame-domain-explicit-phases-v1',result:'PASS',grid:c.grid,initial,reference,parity,grown,empty,invalid,reductionCases};
}

export async function benchmarkFlameDomain(c, {scenario='sparse-still', iterations=80, rounds=9}={}) {
  const e=c.engine;e.reset();e.uDt.value=1/120;
  c.seed(e.flameA,scenario==='full'?.5:(x,y,z)=>Math.abs(x-c.grid[0]/2)<4&&Math.abs(y-c.grid[1]/2)<4&&Math.abs(z-c.grid[2]/2)<6?.5:0);
  c.seed(e.dyeA,[0,0,0,0]);c.seed(e.velocityA,scenario==='sparse-moving'?[3,6,-2,0]:[0,0,0,0]);e.setFlameOptions({enabled:true,activeBox:true});
  const boxedNodes=[e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass,e.advectFlamePass];
  await c.compute(...boxedNodes);e.setFlameOptions({activeBox:false});await c.compute(e.advectFlamePass);
  const samples=[];
  for(let round=0;round<rounds;round++)for(const boxed of (round%2?[true,false]:[false,true])) {
    // Explicit phase readback outside the timer prevents timestamp-pool saturation.
    await e.renderer.resolveTimestampsAsync('compute');
    e.setFlameOptions({activeBox:boxed});const nodes=boxed?boxedNodes:[e.advectFlamePass],start=performance.now();
    for(let i=0;i<iterations;i++)e.renderer.compute(nodes);await c.runtime.device.queue.onSubmittedWorkDone();
    samples.push({boxed,msPerStep:(performance.now()-start)/iterations});
  }
  const median=values=>{const s=values.sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
  const denseMs=median(samples.filter(s=>!s.boxed).map(s=>s.msPerStep)),boxedMs=median(samples.filter(s=>s.boxed).map(s=>s.msPerStep));
  e.setFlameOptions({activeBox:false});
  if(c.errors.length)throw new Error(c.errors.join(';'));
  return {method:'queue-completion-wall-time-explicit-batch',scenario,grid:c.grid,iterations,rounds,samples,denseMs,boxedMs,ratio:boxedMs/denseMs,
    accepted:boxedMs<denseMs,claim:'Local phase cost including CPU encoding and queue completion; not FPS or GPU timestamp certification.'};
}

export async function benchmarkFlameDomainMatrix(c) {
  const cases=[];
  for(const scenario of ['sparse-still','sparse-moving','full'])cases.push(await benchmarkFlameDomain(c,{scenario}));
  return {method:'flame-domain-cost-matrix-v1',grid:c.grid,cases,accepted:cases.every(c=>c.accepted),errors:c.errors};
}
