import { stepAdvectedFlame } from '/src/volume/flameField.ts';
import { rotateFlameVelocity } from '/src/volume/flameShredding.ts';

/** Explicit browser phases, with native R32F readback instead of snapshot quantization. */
export async function runFlameFieldProbes(c) {
  const e=c.engine, results=[];
  const check=(condition,message)=>{if(!condition)throw new Error(message);};
  const near=(actual,expected,tolerance=1e-6)=>check(Math.abs(actual-expected)<=tolerance,`${actual} != ${expected}`);
  e.clearEmitterScene();e.reset();e.setFlameOptions({enabled:true,activeBox:false,lifespanSeconds:1,smokePerSecond:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0});
  e.uDt.value=1/120;c.seed(e.flameA,1);c.seed(e.velocityA,[0,0,0,0]);c.seed(e.dyeA,[2.5,6,.25,.75]);
  const before=await c.read(e.dyeA);
  for(let i=0;i<120;i++){e.renderer.compute([e.advectFlamePass,e.finalizeFlamePass]);if(i%20===19)await c.runtime.device.queue.onSubmittedWorkDone();}
  const flame=c.summary(await c.read(e.flameA)),after=await c.read(e.dyeA);
  check(flame.max<1e-6 && flame.invalid===0,'Linear lifetime');check(before.every((v,i)=>v===after[i]),'Zero gain dye rollback');
  results.push({phase:'lifetime-120-zero-gains',flame,dyeUnchanged:true});
  e.setFlameOptions({lifespanSeconds:0});c.seed(e.flameA,.4);await c.compute(e.advectFlamePass,e.finalizeFlamePass);
  near(c.summary(await c.read(e.flameA)).max,.4);results.push({phase:'zero-lifespan',preserved:true});
  c.seed(e.flameA,(x)=>x/(c.grid[0]-1));
  const halfCellVelocity=e.volumeWorldSize.x/c.grid[0]*.5*120;
  c.seed(e.velocityA,[halfCellVelocity,0,0,0]);await c.compute(e.advectFlamePass);
  const transported=await c.read(e.flameB);let transportError=0;
  for(let x=1;x<c.grid[0]-1;x++)transportError=Math.max(transportError,Math.abs(transported[x]-(x-.5)/(c.grid[0]-1)));
  check(transportError<3e-5,'Manual trilinear transport');results.push({phase:'half-cell-transport',transportError});
  e.setFlameOptions({smokePerSecond:2,heatTarget:2,heatStrengthPerSecond:100,lifespanSeconds:1/30});
  e.uDt.value=1/30;c.seed(e.flameB,.5);c.seed(e.flameSource,0);c.seed(e.dyeA,[2.5,6,.25,.75]);
  await c.compute(e.flameOutputsPass,e.commitAdvectedDyePass,e.finalizeFlamePass);
  const dye=await c.read(e.dyeA),oracle=stepAdvectedFlame({state:{flame:.5,density:2.5,temperature:6},deltaSeconds:1/30,lifespanSeconds:1/30,gains:{smokePerSecond:2,heatTarget:2,heatStrengthPerSecond:100}});
  near(dye[0],oracle.density,.003);near(dye[1],6);near(dye[2],.25);near(dye[3],.75);near(c.summary(await c.read(e.flameA)).max,0);
  results.push({phase:'pre-depletion-soot-no-cooling',density:dye[0],oracleDensity:oracle.density,temperature:dye[1]});
  e.setFlameOptions({heatTarget:12});c.seed(e.dyeA,[0,0,0,0]);c.seed(e.flameB,1);
  await c.compute(e.flameOutputsPass,e.commitAdvectedDyePass);
  const hot=await c.read(e.dyeA);near(hot[1],12*(1-Math.exp(-100/30)),.015);check(hot[1]<=12,'Temperature ceiling');
  results.push({phase:'heat-ceiling',temperature:hot[1]});

  e.setFlameOptions({shreddingPerSecond:100});e.uDt.value=1/120;c.seed(e.flameA,x=>(x+1)/(c.grid[0]+1));c.seed(e.velocityB,[0,3,4,0]);
  await c.compute(e.flameShredPass,e.flameShredCommitPass);const velocity=await c.read(e.velocityB);let speedError=0,rotationError=0;
  for(let i=0;i<c.n;i++){const x=i%c.grid[0],expected=rotateFlameVelocity([0,3,4],[1,0,0],(x+1)/(c.grid[0]+1),100,1/120);
    speedError=Math.max(speedError,Math.abs(Math.hypot(...velocity.slice(i*4,i*4+3))-5));
    for(let k=0;k<3;k++)rotationError=Math.max(rotationError,Math.abs(velocity[i*4+k]-expected[k]));}
  check(speedError<.006 && rotationError<.006,'Rodrigues GPU half precision');results.push({phase:'shredding',speedError,rotationError});
  c.seed(e.flameA,.5);c.seed(e.velocityB,[0,3,4,0]);await c.compute(e.flameShredPass,e.flameShredCommitPass);
  const flat=await c.read(e.velocityB);check(flat.every((v,i)=>v===[0,3,4,0][i%4]),'Flat gradient identity');

  e.reset();e.setFlameOptions({expansionPerSecond:3});
  const center=c.grid.map(x=>x/2-.5);c.seed(e.flameB,(x,y,z)=>[x,y,z].every((v,k)=>Math.abs(v-center[k])<2)?.5:0);
  e.uDt.value=0;await c.compute(e.flameExpansionPass,e.flameExpansionCommitPass);const zeroDt=await c.read(e.divergence);
  await c.compute(e.clearPressurePass);e.uDt.value=1/120;await c.compute(e.flameExpansionPass,e.flameExpansionCommitPass);
  const rhs=await c.read(e.divergence);check(rhs.every((v,i)=>v===zeroDt[i]),'Expansion has no dt');near(Math.min(...rhs),-1.5);
  await c.compute(e.jacobiAB,e.jacobiBA,e.projectPass);const expanded=await c.read(e.velocityA);let outward=0;
  for(let i=0;i<c.n;i++){const pos=[i%c.grid[0],Math.floor(i/c.grid[0])%c.grid[1],Math.floor(i/(c.grid[0]*c.grid[1]))];
    for(let k=0;k<3;k++)outward+=expanded[i*4+k]*(pos[k]-center[k]);}
  check(outward>0,'Expansion sign');results.push({phase:'expansion',rhs:c.summary(rhs),outward,dtIndependent:true});

  e.reset();e.setFlameOptions({enabled:true,lifespanSeconds:1,smokePerSecond:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0});
  c.controls.emissionEnabled=true;e.applyControls(c.controls,true);e.addGroundFlameEmitter();await c.step(2);
  const source=c.summary(await c.read(e.flameSource));near(source.max,1);check(source.sum>0,'Actual heat injection source');
  c.controls.emissionEnabled=false;e.applyControls(c.controls);await c.step(1);near(c.summary(await c.read(e.flameSource)).sum,0);
  results.push({phase:'actual-resolve-source',source,sourceRemoved:true});
  check(c.errors.length===0,'Uncaptured GPU errors: '+c.errors.join(';'));
  return {method:'flame-field-gpu-explicit-phases-v1',result:'PASS',grid:c.grid,adapter:c.runtime.capabilities,results};
}
