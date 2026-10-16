import { computeFlameActiveBox } from '/src/volume/flameActiveBox.ts';
import { prepareFlameShape, runFlameShapePhase } from './flame-shape-campaign.mjs';
const check = (value, message) => { if (!value) throw new Error(message); };
const bits = values => new Uint32Array(values.buffer, values.byteOffset, values.length);
const equal = (a, b) => a.length === b.length && bits(a).every((value, i) => value === bits(b)[i]);
const hash = async values => [...new Uint8Array(await crypto.subtle.digest('SHA-256', values))]
  .map(v => v.toString(16).padStart(2, '0')).join('');
const readBounds = async e => [...new Uint32Array(await e.renderer.getArrayBufferAsync(e.flameBoundsActive.value))].slice(0, 7);
const stepBounds = (c, fused) => c.compute(c.engine.clearFlameBoundsPass,
  fused ? c.engine.advectDyeFlameBoundsPass : c.engine.advectDyePass,
  ...(!fused ? [c.engine.reduceFlameBoundsPass] : []), c.engine.finalizeFlameBoundsPass);

export async function boundsFusionProbes(c) {
  const e = c.engine;
  e.clearEmitterScene(); e.setFlameOptions({enabled:true,activeBox:true});
  const center = c.grid.map(d => Math.floor(d / 2));
  const support = (x,y,z) => [x,y,z].every((v,k) => Math.abs(v-center[k])<2) ? .5 : 0;
  const tests = [
    ['still',support,[0,0,0,0],[0,0,0,0],1/120],
    ['moving',support,[0,0,0,0],[3,6,-2,0],1/120],
    ['disconnected',(x,y,z) => (x===1&&y===2&&z===3)||(x===c.grid[0]-2&&y===c.grid[1]-2&&z===c.grid[2]-2) ? .8 : 0,[0,0,0,0],[0,0,0,0],1/120],
    ['full',.5,[.1,1,.25,0],[1,-2,3,0],1/120],
    ['edge',(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?1:0,[0,0,0,0],[0,0,0,0],1/120],
    ['density-only',0,(x,y,z)=>[x===1&&y===2&&z===3?.25:0,0,0,0],[0,0,0,0],1/120],
    ['signed-motion',support,[0,0,0,0],(x,y,z)=>[x===0?-120:0,y===0?36:0,z===0?-60:0,0],1/120],
    ['zero-dt',support,[0,0,0,0],[100,100,100,0],0],
    ['nonfinite-edge',(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?NaN:0,[0,0,0,0],[0,0,0,0],1/120],
  ];
  const cases = [];
  for (const [name,flame,dye,velocity,dt] of tests) {
    e.reset(); e.uDt.value=dt;
    c.seed(e.flameA,flame);c.seed(e.dyeA,dye);c.seed(e.velocityA,velocity);
    const [f,d,v]=await Promise.all([c.read(e.flameA),c.read(e.dyeA),c.read(e.velocityA)]);
    const density=new Float32Array(c.n),speed=new Float32Array(c.n*3);
    for(let i=0;i<c.n;i++){density[i]=d[4*i];for(let k=0;k<3;k++)speed[3*i+k]=v[4*i+k];}
    const expected=computeFlameActiveBox({grid:c.grid,worldSize:e.volumeWorldSize.toArray(),flame:f,density,velocity:speed,deltaSeconds:dt});
    await stepBounds(c,false);const separate=await readBounds(e), separateDye=await c.read(e.dyeB);
    await c.compute(e.resetFlameBoundsPass);
    await stepBounds(c,true);const fused=await readBounds(e), fusedDye=await c.read(e.dyeB);
    check(fused.every((v,i)=>v===[...expected.min,...expected.max,expected.hold][i]),name+' CPU bounds mismatch');
    check(fused.every((v,i)=>v===separate[i]),name+' separate bounds mismatch');
    check(equal(separateDye,fusedDye),name+' dye changed');
    let transport=null;
    if(name!=='nonfinite-edge') {
      e.setFlameOptions({activeBox:true});await c.compute(e.advectFlamePass);const boxed=await c.read(e.flameB);
      e.setFlameOptions({activeBox:false});await c.compute(e.advectFlamePass);const dense=await c.read(e.flameB);
      check(equal(boxed,dense),name+' flame truncated');
      check(!boxed.some(v=>!Number.isFinite(v)),name+' non-finite transport');
      transport={bitEqual:true,boxed:await hash(boxed),dense:await hash(dense)};
    }
    e.setFlameOptions({activeBox:true});
    cases.push({name,separate,fused,expected,dye:{bitEqual:true,separate:await hash(separateDye),fused:await hash(fusedDye)},transport});
  }
  // Same support growth/empty contraction through the fused useful pass.
  e.reset();e.uDt.value=1/120;c.seed(e.flameA,support);c.seed(e.dyeA,[0,0,0,0]);c.seed(e.velocityA,[0,0,0,0]);
  await stepBounds(c,true);const initial=await readBounds(e);
  c.seed(e.flameA,(x,y,z)=>x===c.grid[0]-1&&y===c.grid[1]-1&&z===c.grid[2]-1?.5:0);
  await stepBounds(c,true);const grown=await readBounds(e);
  check(grown.slice(3,6).every((v,k)=>v===c.grid[k]),'growth not immediate');
  c.seed(e.flameA,0);
  for(let i=0;i<122;i++)e.renderer.compute([e.clearFlameBoundsPass,e.advectDyeFlameBoundsPass,e.finalizeFlameBoundsPass]);
  await c.runtime.device.queue.onSubmittedWorkDone();const empty=await readBounds(e);
  check(empty.slice(0,6).every(v=>v===0),'empty did not contract');
  e.reset();const reset=await readBounds(e);
  check(reset.slice(0,3).every(v=>v===0)&&reset.slice(3,6).every((v,k)=>v===c.grid[k]),'reset must restore full bounds');
  // Explicitly restore previously captured A fields into a contracted engine.
  c.seed(e.flameA,support);await stepBounds(c,true);const restoredFlame=await c.read(e.flameA);
  e.reset();c.seed(e.flameA,(x,y,z)=>restoredFlame[(z*c.grid[1]+y)*c.grid[0]+x]);await stepBounds(c,true);const restored=await readBounds(e);
  check(restored.every((v,k)=>v===initial[k]),'restored support differs');
  // Production session restore of density/velocity. The portable snapshot
  // intentionally excludes the transient flame field; this is density support.
  e.reset();c.seed(e.flameA,0);c.seed(e.dyeA,(x,y,z)=>[support(x,y,z),0,0,0]);
  c.seed(e.velocityA,[0,0,0,0]);await stepBounds(c,true);const densityInitial=await readBounds(e);
  const session=await e.exportSceneSessionSnapshot({includeFields:true,fieldMigrationMode:'stretch'});
  e.reset();await e.restoreSceneSessionSnapshot(session,{restoreFields:true,announce:false});
  await stepBounds(c,true);const sessionRestored=await readBounds(e);
  check(sessionRestored.every((v,k)=>v===densityInitial[k]),'session-restored density support differs');
  e.setFlameBoundsFusion(false);e.setFlameOptions({activeBox:false});
  check(c.errors.length===0,c.errors.join(';'));
  return {method:'flame-bounds-fusion-explicit-coverage-v1',grid:c.grid,cases,lifecycle:{initial,grown,empty,reset,restored,densityInitial,sessionRestored},errors:c.errors,result:'PASS'};
}

export async function boundsFusionShapes(c) {
  const e=c.engine,cases=[];
  for(const kind of ['torch','jet'])for(const scheme of ['semi-lagrangian','maccormack']) {
    const states=[];
    for(const routing of ['dense','separate','amortized']) {
      await prepareFlameShape(c,kind);c.controls.advectionScheme=scheme;e.applyControls(c.controls,true);
      e.setFlameBoundsFusion(routing==='amortized');
      const phase=await runFlameShapePhase(c,kind,'combined',routing!=='dense');
      const fields={};for(const key of ['velocityA','dyeA','flameA','flameB','flameSource']) {
        const values=await c.read(e[key]);check(!values.some(v=>!Number.isFinite(v)),kind+' '+key+' non-finite');
        fields[key]=await hash(values);
      }
      states.push({routing,phase,fields,canvas:c.engine.canvas.toDataURL('image/png')});
    }
    check(states.slice(1).every(s=>Object.keys(s.fields).every(key=>s.fields[key]===states[0].fields[key])),kind+' '+scheme+' runtime parity');
    cases.push({kind,scheme,states,bitEqual:true});
  }
  e.setFlameBoundsFusion(false);e.setFlameOptions({activeBox:false});
  return {method:'flame-bounds-fusion-full-substep-parity-v1',grid:c.grid,quality:c.quality,cases,errors:c.errors,result:'PASS'};
}

export async function boundsFusionCost(c) {
  const e=c.engine,cases=[];
  for(const scenario of ['still','moving','full']) {
    e.clearEmitterScene();e.reset();e.uDt.value=1/120;e.setFlameOptions({enabled:true,activeBox:true});
    c.seed(e.flameA,scenario==='full'?.5:(x,y,z)=>Math.abs(x-c.grid[0]/2)<4&&Math.abs(y-c.grid[1]/2)<4&&Math.abs(z-c.grid[2]/2)<6?.5:0);
    c.seed(e.dyeA,[0,0,0,0]);c.seed(e.velocityA,scenario==='moving'?[3,6,-2,0]:[0,0,0,0]);
    const variants=[
      {name:'dense',boxed:false,nodes:[e.advectDyePass,e.advectFlamePass]},
      {name:'separate',boxed:true,nodes:[e.advectDyePass,e.clearFlameBoundsPass,e.reduceFlameBoundsPass,e.finalizeFlameBoundsPass,e.advectFlamePass]},
      {name:'amortized',boxed:true,nodes:[e.clearFlameBoundsPass,e.advectDyeFlameBoundsPass,e.finalizeFlameBoundsPass,e.advectFlamePass]},
    ];
    for(const variant of variants){e.setFlameOptions({activeBox:variant.boxed});for(let i=0;i<12;i++)await c.compute(...variant.nodes);}
    const samples=[];
    for(let round=0;round<9;round++)for(let offset=0;offset<3;offset++) {
      const variant=variants[(round+offset)%3];await e.renderer.resolveTimestampsAsync('compute');
      e.setFlameOptions({activeBox:variant.boxed});const start=performance.now();
      for(let i=0;i<80;i++)e.renderer.compute(variant.nodes);
      const encoded=performance.now();await c.runtime.device.queue.onSubmittedWorkDone();
      samples.push({round,variant:variant.name,iterations:80,encodingMs:(encoded-start)/80,wallMs:(performance.now()-start)/80});
    }
    cases.push({scenario,samples});
  }
  e.setFlameBoundsFusion(false);e.setFlameOptions({activeBox:false});
  return {method:'flame-bounds-fusion-dye-plus-transport-cost-v1',grid:c.grid,cases,errors:c.errors};
}
