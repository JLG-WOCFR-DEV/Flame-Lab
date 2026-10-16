#!/usr/bin/env node
/** Explicit phase-checkpoint campaign. Never starts a server, changes rAF,
 * reads GPU per frame, resets/refuels to force success, or certifies a flame
 * from a passive run. See THERMAL_VALIDATION_PLAN.md for equations/limits.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const arg=(key,fallback)=>{const i=process.argv.indexOf(`--${key}`);return i<0?fallback:process.argv[i+1];};
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const stamp=new Date().toISOString().replaceAll(':','-');
const heatedCheckpointsArg=arg('heated-checkpoints',null);
const maxPhaseStepsArg=arg('max-phase-steps',null);
const config={url:arg('url',null),fixture:resolve(arg('fixture',join(root,'scripts/liquids/fixtures/finite-fuel-5ml.json'))),
  output:resolve(arg('out',join(root,'artifacts/liquids',`thermal-browser-${stamp}`))),
  heatFrames:Number(arg('heat-frames','120')),offFrames:Number(arg('off-frames','120')),
  waterFrames:Number(arg('water-frames','0')),quenchFrames:Number(arg('quench-frames','120')),
  relightFrames:Number(arg('relight-frames','0')),pauseFrames:Number(arg('pause-frames','12')),
  watts:Number(arg('watts','5000')),waterLps:Number(arg('water-lps','0.1')),
  igniterX:Number(arg('igniter-x','1')),igniterY:Number(arg('igniter-y','0.18')),
  igniterRadius:Number(arg('igniter-radius','0.12')),
  igniterSpread:Number(arg('igniter-spread','0')),
  waterX:Number(arg('water-x','1')),waterY:Number(arg('water-y','0.35')),
  waterRadius:Number(arg('water-radius','0.12')),
  heatedCheckpoints:heatedCheckpointsArg===null?[]:heatedCheckpointsArg.split(',').map(Number),
  phaseTimeoutMs:Number(arg('phase-timeout-ms','180000')),headless:!process.argv.includes('--headed'),
  compareDisplay:process.argv.includes('--compare-display'),
  velocityAdvection:arg('velocity-advection','semi-lagrangian-v1'),
  explicitSubsteps:process.argv.includes('--explicit-substeps'),
  maxPhaseSteps:Number(maxPhaseStepsArg??'1200'),
  heatSteps:arg('heat-steps',null)==null?null:Number(arg('heat-steps')),
  offSteps:arg('off-steps',null)==null?null:Number(arg('off-steps')),
  waterSteps:arg('water-steps',null)==null?null:Number(arg('water-steps')),
  quenchSteps:arg('quench-steps',null)==null?null:Number(arg('quench-steps')),
  relightSteps:arg('relight-steps',null)==null?null:Number(arg('relight-steps')),
  waterControl:process.argv.includes('--control-water-phase'),
  requireCombustion:process.argv.includes('--require-combustion'),
  requireExtinction:process.argv.includes('--require-extinction'),requireReignition:process.argv.includes('--require-reignition')};
const limits={massRelative:1e-4,massAbsoluteKg:1e-9,energyRelative:1e-4,energyAbsoluteJ:1e-4,
  sensibleRelative:2e-4,fraction:1e-6,cfl:.45*(1+1e-5),dtDivergence:1e-5,
  gasCapacityAbsoluteFraction:2e-6,heatingRiseK:1,minimumBurnKg:1e-6,
  minimumObservationSeconds:1,extinctionFraction:.01,minimumRemainingFuelFraction:.2};
const report={schema:'flame-lab-liquid-thermal-campaign-v1',startedAt:new Date().toISOString(),config,limits,
  scope:'Numerical budgets and delivered heating by default; stronger gates only when requested.',
  checkpoints:[],intervals:[],phases:[],checks:[],screenshots:[],console:[],pageErrors:[],runtimeErrorCount:0,
  heatedCaptures:[],observations:{},ok:false,error:null};
report.drive=config.explicitSubsteps?'explicit-substeps':'raf-frames';
report.budgets=null;
const species=['F','O','P','S','N'];
const names=['waterEnergyJ','fuelEnergyJ','fuelVapourKg','oxygenKg','productsKg','steamKg','inertKg','gasEnergyJ'];
const massNames=['fuelVapourKg','oxygenKg','productsKg','steamKg','inertKg'];
const ledgerNames=['sourceMass','sourceEnergy','displacedF','displacedO','displacedP','displacedS','displacedN',
  'displacedEnergy','inF','inO','inP','inS','inN','outF','outO','outP','outS','outN','inEnergy','outEnergy',
  'evaporatedWater','evaporatedFuel','burnedFuel','heatLoss','igniterEnergy','liquidOutEnergy','limitedEnergyTransport'];
const displacedLedgerNames=['displacedF','displacedO','displacedP','displacedS','displacedN','displacedEnergy'];
const runtimeFiles=['src/liquids/LiquidGpuSolver.ts','src/liquids/LiquidVisualRenderer.ts','src/liquids/shaders/LiquidVisualShaders.ts','src/liquids/shaders/LiquidKernels.ts',
  'src/liquids/shaders/LiquidThermalKernels.ts','src/liquids/shaders/LiquidThermalForces.ts','src/liquids/shaders/LiquidVelocityAdvection.ts',
  'src/liquids/scene.ts','src/liquids/commands.ts','src/components/LiquidViewport.tsx','src/components/LiquidLab.tsx','src/liquid-lab.css'];
const u=2**-24,sum=a=>a.reduce((s,x)=>s+x,0),finite=x=>typeof x==='number'&&Number.isFinite(x);
const runtimeError=/GPUValidationError|(?:WGSL|shader|pipeline|WebGPU).*(?:error|fail|invalid)|(?:error|fail|invalid).*(?:WGSL|shader|pipeline|WebGPU)/i;
function ensure(condition,label,details){report.checks.push({label,ok:Boolean(condition),details});if(!condition)throw new Error(`${label}: ${JSON.stringify(details??null)}`);}
const massTolerance=scale=>Math.max(limits.massAbsoluteKg,limits.massRelative*Math.abs(scale));
function bounded(residual,tolerance,label,extra={}){ensure(finite(residual)&&Math.abs(residual)<=tolerance,label,{residual,tolerance,...extra});}
async function hashes(archive=false){const paths=[...runtimeFiles,'scripts/liquids/run-liquid-thermal-campaign.mjs'];const entries={};
  for(const p of paths){const data=await readFile(join(root,p));entries[p]=createHash('sha256').update(data).digest('hex');
    if(archive){const target=join(config.output,'source-before',p);await mkdir(dirname(target),{recursive:true});await writeFile(target,data);}}
  const fixture=await readFile(config.fixture);entries.fixture=createHash('sha256').update(fixture).digest('hex');
  if(archive)await writeFile(join(config.output,'source-before/fixture.json'),fixture);return entries;}
async function frames(page,count){await page.evaluate(n=>new Promise(done=>{let k=n;const tick=()=>{if(--k<=0)done();else requestAnimationFrame(tick);};requestAnimationFrame(tick);}),count);}
async function paused(page){await page.evaluate(()=>{const a=window.__FLAME_LAB_LIQUID_TEST_API__;a.setHeldCommands([]);a.pause(true);});
  await page.waitForFunction(()=>window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused===true);await frames(page,2);}
function inventory(s){const f=s.thermal.fields,V=s.dx*s.dy*s.depth;
  const w=1000*V*sum(s.alphaW),fuel=750*V*sum(s.alphaF),gas=Object.fromEntries(species.map((k,i)=>[k,sum(f[massNames[i]])]));
  const sensible=sum(f.waterEnergyJ)+sum(f.fuelEnergyJ)+sum(f.gasEnergyJ);
  return {waterKg:w,fuelKg:fuel,gas,massKg:w+fuel+sum(Object.values(gas)),sensibleJ:sensible,
    energyJ:sensible+3e7*fuel+3.03e7*gas.F+2.26e6*gas.S};}
function checkSnapshot(s,label){const n=s.width*s.height,V=s.dx*s.dy*s.depth,f=s.thermal?.fields;
  ensure(s.thermal?.mode==='reactive-v1',`${label}: reactive snapshot`);
  ensure(s.alphaW.length===n&&s.alphaF.length===n&&s.solid.length===n&&s.u.length===(s.width+1)*s.height&&s.v.length===s.width*(s.height+1),`${label}: mechanical dimensions`);
  ensure(names.every(k=>Array.isArray(f[k])&&f[k].length===n),`${label}: all eight thermal fields have N entries`);
  ensure([...names.map(k=>f[k]),s.alphaW,s.alphaF,s.u,s.v].every(a=>a.every(finite)),`${label}: finite committed fields`);
  ensure(names.every(k=>f[k].every(x=>x>=0)),`${label}: nonnegative thermal inventory`);
  const invalidThermalLedger=Object.fromEntries(ledgerNames.filter(k=>!finite(s.thermal.ledger[k])||s.thermal.ledger[k]<0)
    .map(k=>[k,s.thermal.ledger[k]]));
  ensure(Object.keys(invalidThermalLedger).length===0,`${label}: finite nonnegative thermal ledger`,
    {offending:invalidThermalLedger});
  ensure(Object.values(s.thermal.diagnostics).every(finite),`${label}: finite thermal diagnostics`);
  ensure(Object.values(s.ledger).every(finite),`${label}: finite cold ledger`);
  if(s.ledger.acceptedWaterM3===0&&s.ledger.acceptedFuelM3===0){
    const displaced=Object.fromEntries(displacedLedgerNames.map(k=>[k,s.thermal.ledger[k]]));
    const offending=Object.fromEntries(Object.entries(displaced).filter(([,v])=>!Object.is(v,0)));
    ensure(Object.keys(offending).length===0,`${label}: zero cumulative admitted liquid implies zero displacement`,
      {acceptedWaterM3:s.ledger.acceptedWaterM3,acceptedFuelM3:s.ledger.acceptedFuelM3,
        displaced,offending});
  }
  for(const material of ['Water','Fuel']){
    const l=s.ledger,q=l[`requested${material}M3`],accepted=l[`accepted${material}M3`],rejected=l[`rejected${material}M3`];
    const tolerance=Math.max(1e-10,1e-4*q);
    ensure([q,accepted,l[`out${material}M3`],l[`initial${material}M3`]].every(x=>x>=0)&&rejected>=-tolerance,`${label}: nonnegative ${material} source/outflow ledger`,{q,accepted,rejected,tolerance});
    bounded(q-accepted-rejected,tolerance,`${label}: requested = accepted + rejected (${material})`);
  }
  const d=s.diagnostics;
  ensure(d.flag===0&&!d.halt&&d.pressureFailure===0,`${label}: no rejected step`,d);
  ensure(finite(d.maxCfl)&&finite(d.maxDivergenceDt)&&d.maxCfl<=limits.cfl&&d.maxDivergenceDt<=limits.dtDivergence,`${label}: CFL/divergence`,d);
  ensure(finite(s.time)&&s.time>=0&&Number.isInteger(s.steps)&&s.steps>=0,`${label}: valid clock`);
  let fractionViolation=0,solidContent=0,capExcess=0,vapourExcess=0,maxTemperature=293.15,orphanEnergy=0;
  const phaseMaximumTemperatureK={water:293.15,fuel:293.15,gas:293.15};
  const phaseMaximumTemperatureCell={water:null,fuel:null,gas:null};
  for(let i=0;i<n;i++){
    const aw=s.alphaW[i],af=s.alphaF[i];fractionViolation=Math.max(fractionViolation,-aw,-af,aw+af-1);
    const masses=massNames.map(k=>f[k][i]),gm=sum(masses),vg=Math.max(0,1-aw-af)*V;
    if(s.solid[i]){solidContent=Math.max(solidContent,Math.abs(aw),Math.abs(af),gm,f.waterEnergyJ[i],f.fuelEnergyJ[i],f.gasEnergyJ[i]);continue;}
    capExcess=Math.max(capExcess,gm-1.1*1.2*vg);vapourExcess=Math.max(vapourExcess,masses[0]+masses[3]-.1*1.2*vg);
    const capacities=[Math.max(0,aw)*V*1000*4180,Math.max(0,af)*V*750*2200,
      masses[0]*2000+masses[1]*918+masses[2]*1500+masses[3]*1860+masses[4]*1040];
    const energies=[f.waterEnergyJ[i],f.fuelEnergyJ[i],f.gasEnergyJ[i]];
    for(let k=0;k<3;k++)if(capacities[k]>0){
      const temperature=293.15+energies[k]/capacities[k],phaseName=['water','fuel','gas'][k];
      maxTemperature=Math.max(maxTemperature,temperature);
      if(temperature>phaseMaximumTemperatureK[phaseName]){
        phaseMaximumTemperatureK[phaseName]=temperature;
        phaseMaximumTemperatureCell[phaseName]={index:i,heatCapacityJPerK:capacities[k],energyJ:energies[k],fraction:k<2?[aw,af][k]:Math.max(0,1-aw-af)};
      }
    }else orphanEnergy=Math.max(orphanEnergy,energies[k]);
  }
  ensure(fractionViolation<=limits.fraction,`${label}: phase capacity`,{fractionViolation});
  ensure(solidContent===0,`${label}: no liquid/gas/heat in solids`,{solidContent});
  ensure(orphanEnergy===0&&finite(maxTemperature),`${label}: energy has finite positive heat capacity`,{orphanEnergy,maxTemperature});
  const capTolerance=limits.gasCapacityAbsoluteFraction*1.2*V;
  ensure(capExcess<=capTolerance&&vapourExcess<=capTolerance,`${label}: per-cell gas and vapour caps`,{capExcess,vapourExcess,capTolerance});
  return {...inventory(s),maxTemperatureK:maxTemperature,phaseMaximumTemperatureK,phaseMaximumTemperatureCell,fractionViolation,capExcess,vapourExcess};
}
function interval(a,b,label){const ia=a.inventory,ib=b.inventory,la=a.raw.thermal.ledger,lb=b.raw.thermal.ledger;
  const d=k=>lb[k]-la[k],c=k=>b.raw.ledger[k]-a.raw.ledger[k],steps=b.raw.steps-a.raw.steps;
  ensure(steps>=0&&b.raw.time>=a.raw.time,`${label}: monotone integration clock`);
  const decreasingThermalLedger=Object.fromEntries(ledgerNames.filter(k=>d(k)<0)
    .map(k=>[k,{before:la[k],after:lb[k],delta:d(k)}]));
  ensure(Object.keys(decreasingThermalLedger).length===0,`${label}: monotone thermal counters`,
    {offending:decreasingThermalLedger});
  const ins=sum(species.map(k=>d(`in${k}`))),outs=sum(species.map(k=>d(`out${k}`)+d(`displaced${k}`)));
  const liquidOut=1000*c('outWaterM3')+750*c('outFuelM3');
  const rm=ib.massKg-ia.massKg+liquidOut+outs-ins-d('sourceMass');
  const em=d('outEnergy')+d('displacedEnergy')+d('liquidOutEnergy')+d('heatLoss');
  const ep=d('sourceEnergy')+d('igniterEnergy')+d('inEnergy');
  const re=ib.energyJ-ia.energyJ+em-ep;
  bounded(rm,massTolerance(ia.massKg+ins+d('sourceMass')),`${label}: global mass`);
  bounded(re,Math.max(limits.energyAbsoluteJ,limits.energyRelative*(ia.energyJ+ep)),`${label}: total formation+sensible energy`);
  const ew=d('evaporatedWater'),ef=d('evaporatedFuel'),burn=d('burnedFuel');
  bounded(ib.waterKg-ia.waterKg+1000*(c('outWaterM3')-c('acceptedWaterM3'))+ew,
    massTolerance(ia.waterKg+1000*c('acceptedWaterM3')),`${label}: liquid water`);
  bounded(ib.fuelKg-ia.fuelKg+750*(c('outFuelM3')-c('acceptedFuelM3'))+ef,
    massTolerance(ia.fuelKg+750*c('acceptedFuelM3')),`${label}: liquid fuel`);
  const chemistry={F:-ef+burn,O:3*burn,P:-4*burn,S:-ew,N:0};
  const produced={F:ef,O:0,P:4*burn,S:ew,N:0};
  for(const k of species)bounded(ib.gas[k]-ia.gas[k]+d(`out${k}`)+d(`displaced${k}`)-d(`in${k}`)+chemistry[k],
    massTolerance(ia.gas[k]+produced[k]+d(`in${k}`)),`${label}: species ${k}`);
  const sourceMass=1000*c('acceptedWaterM3')+750*c('acceptedFuelM3');
  bounded(d('sourceMass')-sourceMass,massTolerance(sourceMass),`${label}: admitted source mass independently cross-checked`);
  const ambient=report.scene.ambientTemperature,sourceFormation=3e7*750*c('acceptedFuelM3');
  const expectedSourceEnergy=(ambient-293.15)*(1000*4180*c('acceptedWaterM3')+750*2200*c('acceptedFuelM3'))+sourceFormation;
  bounded(d('sourceEnergy')-expectedSourceEnergy,Math.max(limits.energyAbsoluteJ,limits.energyRelative*Math.abs(expectedSourceEnergy)),`${label}: source sensible+formation energy`);
  for(const k of ['F','P','S'])bounded(d(`in${k}`),1e-12,`${label}: ambient contains no ${k}`);
  bounded(d('inO')-.233*ins,massTolerance(ins),`${label}: ambient oxygen fraction`);
  bounded(d('inEnergy')-(d('inO')*918+d('inN')*1040)*(ambient-293.15),Math.max(limits.energyAbsoluteJ,limits.energyRelative*Math.abs(d('inEnergy'))),`${label}: ambient enthalpy`);
  const form=prefix=>3.03e7*d(`${prefix}F`)+2.26e6*d(`${prefix}S`);
  const ss=d('sourceEnergy')-sourceFormation,si=d('inEnergy')-form('in'),so=d('outEnergy')-form('out'),sd=d('displacedEnergy')-form('displaced');
  const slo=d('liquidOutEnergy')-3e7*750*c('outFuelM3'),latent=3e5*ef+2.26e6*ew,heat=3.03e7*burn;
  const rs=ib.sensibleJ-ia.sensibleJ+so+sd+slo+d('heatLoss')+latent-ss-d('igniterEnergy')-si-heat;
  const sensibleTurnover=ia.sensibleJ+Math.abs(ss)+Math.abs(si)+d('igniterEnergy')+heat+latent;
  const subtractionRoundoff=8*u*(Math.abs(d('sourceEnergy'))+Math.abs(sourceFormation)+Math.abs(d('inEnergy'))+Math.abs(form('in'))+
    Math.abs(d('outEnergy'))+Math.abs(form('out'))+Math.abs(d('displacedEnergy'))+Math.abs(form('displaced'))+
    Math.abs(d('liquidOutEnergy'))+Math.abs(3e7*750*c('outFuelM3')));
  const sensibleTolerance=Math.max(limits.energyAbsoluteJ,limits.sensibleRelative*sensibleTurnover,subtractionRoundoff);
  bounded(rs,sensibleTolerance,`${label}: sensible energy independently balanced`,{subtractionRoundoff,sensibleTurnover});
  const entry={label,steps,seconds:b.raw.time-a.raw.time,massResidualKg:rm,energyResidualJ:re,sensibleResidualJ:rs,sensibleToleranceJ:sensibleTolerance,
    burnedKg:burn,igniterJ:d('igniterEnergy'),waterAcceptedM3:c('acceptedWaterM3'),fuelRemainingKg:ib.fuelKg,
    roundoffGamma:steps*u<1?steps*u/(1-steps*u):null};
  report.intervals.push(entry);return entry;
}
async function checkpoint(page,label){const raw=await page.evaluate(async()=>{
  const s=await window.__FLAME_LAB_LIQUID_TEST_API__.diagnostic();if(!s)throw new Error('Snapshot absent');
  const fields=[s.alphaW,s.alphaF,s.u,s.v,...Object.values(s.thermal?.fields??{})];
  const bytes=new Uint8Array(fields.reduce((n,f)=>n+f.byteLength,0));let offset=0;
  for(const f of fields){bytes.set(new Uint8Array(f.buffer,f.byteOffset,f.byteLength),offset);offset+=f.byteLength;}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  return {...s,alphaW:Array.from(s.alphaW),alphaF:Array.from(s.alphaF),u:Array.from(s.u),v:Array.from(s.v),solid:Array.from(s.solid),fieldSha256:hash,
    thermal:s.thermal?{...s.thermal,fields:Object.fromEntries(Object.entries(s.thermal.fields).map(([k,v])=>[k,Array.from(v)]))}:null};
});
  const file=join(config.output,`${label}.json`);await writeFile(file,JSON.stringify(raw));
  const summary={label,rawSnapshot:file,time:raw.time,steps:raw.steps,fieldSha256:raw.fieldSha256,
    velocityAdvection:raw.velocityAdvection,ledger:raw.ledger,thermalLedger:raw.thermal?.ledger,diagnostics:raw.diagnostics,thermalDiagnostics:raw.thermal?.diagnostics};
  report.checkpoints.push(summary);ensure(raw.velocityAdvection===config.velocityAdvection,`${label}: requested velocity advection active`,{requested:config.velocityAdvection,active:raw.velocityAdvection});const value=checkSnapshot(raw,label);summary.inventory=value;
  return {raw,inventory:value,label};
}
async function phase(page,label,count,command){const timing=await page.evaluate(async({count,command,timeout})=>{
  const api=window.__FLAME_LAB_LIQUID_TEST_API__;api.pause(false);
  // React must deliver resumed props before LiquidCommands accepts held input.
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  api.setHeldCommands(command);const intervals=[];let last=performance.now(),id,timer;
  try{await new Promise((done,reject)=>{let remaining=count;
    timer=setTimeout(()=>reject(new Error('Bounded phase timeout')),timeout);
    const tick=()=>{const now=performance.now();intervals.push(now-last);last=now;if(--remaining<=0)done();else id=requestAnimationFrame(tick);};id=requestAnimationFrame(tick);
  });}finally{clearTimeout(timer);if(id)cancelAnimationFrame(id);api.setHeldCommands([]);api.pause(true);}
  intervals.sort((a,b)=>a-b);return {frames:count,medianRafMs:intervals[Math.floor(count/2)],p95RafMs:intervals[Math.min(count-1,Math.floor(count*.95))],maxRafMs:intervals.at(-1)};
},{count,command,timeout:config.phaseTimeoutMs});
  await page.waitForFunction(()=>window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused===true);await frames(page,2);
  report.phases.push({label,command,timing});const s=await checkpoint(page,label);
  const screenshot=join(config.output,`${label}.png`);await page.screenshot({path:screenshot});report.screenshots.push(screenshot);return s;
}
/** Explicit paused steps; promise completion means submission, checked below. */
async function phaseBySubsteps(page,label,count,command){
  const previous=report.checkpoints.at(-1);
  const timing=await page.evaluate(async({count,command,timeout})=>{
    const api=window.__FLAME_LAB_LIQUID_TEST_API__;
    if(!api.getState().paused) throw new Error('Explicit phase requires pause');
    const started=performance.now();let timer,stopped=false;
    try{
      await Promise.race([
        (async()=>{for(let i=0;i<count;i++){
          if(stopped)throw new Error('Bounded phase timeout');
          await api.step(command);
        }})(),
        new Promise((_,reject)=>{timer=setTimeout(()=>{
          stopped=true;try{api.cancelStep();}catch{}
          reject(new Error('Bounded phase timeout'));
        },timeout);}),
      ]);
    }finally{stopped=true;clearTimeout(timer);api.cancelStep();}
    return {substepsRequested:count,elapsedMs:performance.now()-started,drive:'explicit-substeps'};
  },{count,command,timeout:config.phaseTimeoutMs});
  report.phases.push({label,command,timing});
  const s=await checkpoint(page,label);
  ensure(s.raw.steps-previous.steps===count,`${label}: exact committed substep count`,
    {requested:count,committed:s.raw.steps-previous.steps});
  const screenshot=join(config.output,`${label}.png`);await page.screenshot({path:screenshot});report.screenshots.push(screenshot);return s;
}
async function compareDisplay(page,baseline,prefix='display'){
  for(const mode of ['diagnostic','visual']){
    await page.getByRole('button',{name:mode==='visual'?'Visuel':'Diagnostic',exact:true}).click();
    await page.waitForFunction(mode=>window.__FLAME_LAB_LIQUID_TEST_API__.getState().displayMode===mode,mode);
    await frames(page,4);
    const image=join(config.output,`${prefix}-${mode}.png`);
    await page.locator('canvas.liquid-canvas').screenshot({path:image});report.screenshots.push(image);
    const current=await checkpoint(page,`${prefix}-${mode}`);
    ensure(current.raw.steps===baseline.raw.steps&&current.raw.time===baseline.raw.time
      &&current.raw.fieldSha256===baseline.raw.fieldSha256
      &&JSON.stringify(current.raw.ledger)===JSON.stringify(baseline.raw.ledger)
      &&JSON.stringify(current.raw.thermal.ledger)===JSON.stringify(baseline.raw.thermal.ledger),
      `${prefix}/${mode}: display leaves every committed field and ledger unchanged`);
  }
  const diagnostic=join(config.output,`${prefix}-diagnostic.png`);
  const visual=join(config.output,`${prefix}-visual.png`);
  const a=await readFile(diagnostic);
  const b=await readFile(visual);
  ensure(!a.equals(b),`${prefix}: visual and diagnostic captures differ`);
  return {diagnostic,visual};
}
function burnWindow(a,b){const A=a.raw.thermal.ledger.burnedFuel,B=b.raw.thermal.ledger.burnedFuel,K=b.raw.steps-a.raw.steps;
  return {seconds:b.raw.time-a.raw.time,burnedKg:B-A,noiseKg:Math.max(1e-10,(K+8)*u*Math.max(Math.abs(A),Math.abs(B))),steps:K};}
async function main(){
  ensure(config.url,'--url required; campaign never starts a server');ensure(['http:','https:'].includes(new URL(config.url).protocol),'HTTP(S) server URL');
  const phases=['heat','off','water','quench','relight'];
  ensure(Number.isInteger(config.pauseFrames)&&config.pauseFrames>=2&&config.pauseFrames<=1200,'pauseFrames within [2,1200]');
  ensure(Number.isInteger(config.maxPhaseSteps)&&config.maxPhaseSteps>=1200&&config.maxPhaseSteps<=12000,
    'max phase steps within [1200,12000]',config.maxPhaseSteps);
  ensure(maxPhaseStepsArg===null||config.explicitSubsteps,
    'max-phase-steps requires explicit substeps');
  ensure(!phases.some(p=>process.argv.includes(`--${p}-${config.explicitSubsteps?'frames':'steps'}`)),
    'phase budget options must match drive mode');
  const budgets=Object.fromEntries(phases.map(p=>[p,config[p+(config.explicitSubsteps?'Steps':'Frames')]]));
  for(const p of phases){const minimum=p==='heat'||p==='off'?2:0;
    const maximum=config.explicitSubsteps?config.maxPhaseSteps:1200;
    ensure(Number.isInteger(budgets[p])&&budgets[p]>=minimum&&budgets[p]<=maximum,
      `${p} ${report.drive} budget within [${minimum},${maximum}] (all step budgets required)`);
  }
  if(heatedCheckpointsArg!==null){
    ensure(config.explicitSubsteps,'heated checkpoints require explicit substeps');
    ensure(config.heatedCheckpoints.length>=1&&config.heatedCheckpoints.length<=8,
      'heated checkpoint count within [1,8]',config.heatedCheckpoints);
    ensure(config.heatedCheckpoints.every((step,index)=>Number.isInteger(step)&&step>=1
      &&step<=budgets.heat&&(index===0||step>config.heatedCheckpoints[index-1])),
      'heated checkpoints strictly increasing within heat budget',config.heatedCheckpoints);
  }
  report.budgets={unit:config.explicitSubsteps?'substeps':'raf-frames',...budgets,pauseFrames:config.pauseFrames};
  const runPhase=config.explicitSubsteps?phaseBySubsteps:phase;
  ensure(config.watts>0&&config.watts<=5000&&finite(config.watts),'igniter watts in (0,5000]');
  ensure(config.waterLps>0&&config.waterLps<=5&&finite(config.waterLps),'water L/s in (0,5]');
  ensure(config.phaseTimeoutMs>=1000&&config.phaseTimeoutMs<=600000,'phase wall-time bounded');
  ensure(!config.requireExtinction||(budgets.water>0&&budgets.quench>0),'extinction gate requires water and observation phases');
  ensure(!config.requireReignition||(budgets.water>0&&budgets.quench>0&&budgets.relight>0),'reignition gate requires suppression and relight phases');
  ensure(!config.waterControl||(budgets.water>0&&!config.requireExtinction&&!config.requireReignition),'water-free control requires a comparison phase and cannot claim extinction or reignition');
  const fixture=JSON.parse(await readFile(config.fixture,'utf8'));ensure(fixture.thermalMode==='reactive-v1','fixture is reactive');
  ensure(finite(config.igniterX)&&config.igniterX>=0&&config.igniterX<=fixture.domain.width
    &&finite(config.igniterY)&&config.igniterY>=0&&config.igniterY<=fixture.domain.height,
    'igniter coordinates finite and within fixture domain',
    {x:config.igniterX,y:config.igniterY,width:fixture.domain.width,height:fixture.domain.height});
  ensure(finite(config.igniterRadius)&&config.igniterRadius>=.005&&config.igniterRadius<=.25,
    'igniter radius within command limits [0.005,0.25]',config.igniterRadius);
  ensure(finite(config.igniterSpread)&&config.igniterSpread>=0
    &&config.igniterX-config.igniterSpread/2>=0
    &&config.igniterX+config.igniterSpread/2<=fixture.domain.width,
    'igniter spread finite with all centers within fixture domain',
    {centerX:config.igniterX,spread:config.igniterSpread,width:fixture.domain.width});
  const waterPositionUsed=(budgets.water>0&&!config.waterControl)
    ||['--water-x','--water-y','--water-radius'].some(key=>process.argv.includes(key));
  if(waterPositionUsed){
    ensure(finite(config.waterX)&&config.waterX>=0&&config.waterX<=fixture.domain.width
      &&finite(config.waterY)&&config.waterY>=0&&config.waterY<=fixture.domain.height,
      'water coordinates finite and within fixture domain',
      {x:config.waterX,y:config.waterY,width:fixture.domain.width,height:fixture.domain.height});
    ensure(finite(config.waterRadius)&&config.waterRadius>=.005&&config.waterRadius<=.25,
      'water radius within command limits [0.005,0.25]',config.waterRadius);
  }
  report.commandPosition={x:config.igniterX,y:config.igniterY,radius:config.igniterRadius};
  report.waterCommandPosition={x:config.waterX,y:config.waterY,radius:config.waterRadius,
    active:budgets.water>0&&!config.waterControl};
  ensure(['semi-lagrangian-v1','maccormack-bounded-v1'].includes(config.velocityAdvection),'known velocity advection');
  ensure(config.velocityAdvection!=='maccormack-bounded-v1'||(fixture.domain.nx===64&&fixture.domain.ny===48),'experimental velocity advection requires 64x48');
  report.fixture=fixture;report.sourceSha256Before=await hashes(true);
  const {chromium}=await import('playwright');const browser=await chromium.launch({channel:'chrome',headless:config.headless,
    args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--disable-features=TranslateUI']});let page;
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900}});page=await context.newPage();page.setDefaultTimeout(120000);
    page.on('console',m=>{const text=`[${m.type()}] ${m.text()}`;if(runtimeError.test(text))report.runtimeErrorCount++;if(report.console.length<200)report.console.push(text.slice(0,1000));});
    page.on('pageerror',e=>report.pageErrors.push(String(e)));page.on('crash',()=>report.pageErrors.push('Renderer crashed'));
    await page.goto(config.url,{waitUntil:'domcontentloaded',timeout:60000});
    report.browser={version:browser.version(),...await page.evaluate(()=>({userAgent:navigator.userAgent,webgpu:Boolean(navigator.gpu),secureContext:window.isSecureContext}))};
    ensure(report.browser.webgpu&&report.browser.secureContext,'secure Chrome WebGPU available');
    await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy;},null,{timeout:90000});
    await page.getByRole('radio',{name:'Atelier Liquides expérimentaux'}).click();
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__?.getState().backend==='planar2d');
    await page.waitForFunction(()=>window.__FLAME_LAB_LIQUID_TEST_API__?.getState().ready===true,null,{timeout:90000});
    await paused(page);
    const noticeBefore=(await page.locator('.liquid-lab__notice[role="status"]').textContent())?.trim()??'';
    await page.getByLabel('Fichier de scène liquide',{exact:true}).setInputFiles(config.fixture);
    const importOutcome=await page.waitForFunction(previousNotice=>{
      if(document.querySelector('.liquid-lab__import[role="group"][aria-label="Scène à appliquer"]'))
        return {accepted:true};
      const notice=document.querySelector('.liquid-lab__notice[role="status"]')?.textContent?.trim();
      return notice&&notice!==previousNotice?{accepted:false,notice}:null;
    },noticeBefore,{timeout:30000});
    const importResult=await importOutcome.jsonValue();
    report.importNotice=importResult.notice??null;
    ensure(importResult.accepted,'fixture import accepted by liquid UI',importResult);
    await page.getByRole('group',{name:'Scène à appliquer'}).getByRole('button',{name:'Appliquer et réinitialiser',exact:true}).click();
    await frames(page,2);await page.waitForFunction(name=>{const s=window.__FLAME_LAB_LIQUID_TEST_API__?.getState();return s?.ready&&s.paused&&s.scene.name===name;},fixture.name,{timeout:90000});
    await page.evaluate(mode=>window.__FLAME_LAB_LIQUID_TEST_API__.setVelocityAdvection(mode),config.velocityAdvection);
    await frames(page,2);
    await page.waitForFunction(mode=>{const s=window.__FLAME_LAB_LIQUID_TEST_API__?.getState();return s?.ready&&s.paused&&s.velocityAdvection===mode;},config.velocityAdvection,{timeout:90000});
    report.scene=await page.evaluate(()=>window.__FLAME_LAB_LIQUID_TEST_API__.getState().scene);
    ensure(['width','height','depth','nx','ny'].every(k=>report.scene.domain[k]===fixture.domain[k])&&report.scene.thermalMode==='reactive-v1','fixture domain and thermal mode loaded');
    const initial=await checkpoint(page,'initial');ensure(initial.raw.time===0&&initial.raw.steps===0,'initial snapshot precedes every simulated step');
    const expectedFuel=sum(fixture.initial.filter(x=>x.material==='fuel').map(x=>x.width*x.height*fixture.domain.depth*750));
    bounded(initial.inventory.fuelKg-expectedFuel,massTolerance(expectedFuel),'initial finite fuel matches geometry');
    const initialMass=material=>sum(fixture.initial.filter(x=>x.material===material)
      .map(x=>x.width*x.height*fixture.domain.depth*(material==='water'?1000:750)));
    const initialHeat=material=>sum(fixture.initial.filter(x=>x.material===material)
      .map(x=>x.width*x.height*fixture.domain.depth*(material==='water'?1000*4180:750*2200)*(x.temperature-293.15)));
    const expectedWater=initialMass('water');
    bounded(initial.inventory.waterKg-expectedWater,massTolerance(expectedWater),'initial water matches geometry');
    const solidVolume=sum(fixture.solids.map(x=>x.width*x.height*fixture.domain.depth));
    const gasVolume=fixture.domain.width*fixture.domain.height*fixture.domain.depth-solidVolume
      -expectedWater/1000-expectedFuel/750;
    const expectedOxygen=gasVolume*1.2*.233,expectedInert=gasVolume*1.2*.767;
    bounded(initial.inventory.gas.O-expectedOxygen,massTolerance(expectedOxygen),'initial oxygen from geometric gas volume');
    bounded(initial.inventory.gas.N-expectedInert,massTolerance(expectedInert),'initial inert from geometric gas volume');
    for(const key of ['F','P','S'])bounded(initial.inventory.gas[key],1e-12,`initial gas ${key} absent`);
    const expectedHeat={waterEnergyJ:initialHeat('water'),fuelEnergyJ:initialHeat('fuel'),
      gasEnergyJ:(expectedOxygen*918+expectedInert*1040)*(fixture.ambientTemperature-293.15)};
    for(const [key,expected] of Object.entries(expectedHeat))bounded(sum(initial.raw.thermal.fields[key])-expected,
      Math.max(1e-5,limits.sensibleRelative*Math.abs(expected)),`initial ${key} matches fixture temperature`);
    ensure(ledgerNames.every(key=>initial.raw.thermal.ledger[key]===0),'initial thermal counters are zero');
    ensure(initial.inventory.fuelKg>0,'finite fuel present');
    const ignite=config.igniterSpread===0
      ?[{pointerId:201,tool:'ignite',x:config.igniterX,y:config.igniterY,
        radius:config.igniterRadius,litresPerSecond:0,ignitionWatts:config.watts}]
      :Array.from({length:4},(_,i)=>({pointerId:201+i,tool:'ignite',
        x:config.igniterX-config.igniterSpread/2+i*config.igniterSpread/3,y:config.igniterY,
        radius:config.igniterRadius,litresPerSecond:0,ignitionWatts:config.watts/4}));
    report.igniterCommands=ignite;
    let previousHeatedStep=0;
    for(const step of config.heatedCheckpoints){
      if(step===budgets.heat)break; // The existing final `heated` checkpoint owns this step.
      const label=`heated-step-${String(step).padStart(4,'0')}`;
      const captured=await phaseBySubsteps(page,label,step-previousHeatedStep,ignite);
      ensure(captured.raw.steps===step,`${label}: absolute heated substep count`,
        {expected:step,actual:captured.raw.steps});
      const images=await compareDisplay(page,captured,`${label}-display`);
      report.heatedCaptures.push({label,steps:captured.raw.steps,time:captured.raw.time,
        rawSnapshot:join(config.output,`${label}.json`),fieldSha256:captured.raw.fieldSha256,...images});
      previousHeatedStep=step;
    }
    const hot=await runPhase(page,'heated',budgets.heat-previousHeatedStep,ignite);
    if(config.explicitSubsteps)ensure(hot.raw.steps===budgets.heat,'heated: total absolute substep count',
      {expected:budgets.heat,actual:hot.raw.steps});
    const heat=interval(initial,hot,'initial → heated');
    ensure(heat.steps>0&&heat.seconds>0&&heat.igniterJ>0,'heat phase really integrated delivered watts',heat);
    ensure(heat.igniterJ<=config.watts*heat.seconds*(1+1e-4)+1e-4,'delivered igniter energy bounded by external power/time');
    ensure(hot.inventory.maxTemperatureK>=initial.inventory.maxTemperatureK+limits.heatingRiseK,'current temperature actually rose',{initial:initial.inventory.maxTemperatureK,heated:hot.inventory.maxTemperatureK});
    const finalRequested=config.heatedCheckpoints.includes(budgets.heat);
    if(config.compareDisplay||finalRequested){
      const images=await compareDisplay(page,hot);
      if(finalRequested)report.heatedCaptures.push({label:'heated',steps:hot.raw.steps,time:hot.raw.time,
        rawSnapshot:join(config.output,'heated.json'),fieldSha256:hot.raw.fieldSha256,...images});
    }
    const off=await runPhase(page,'igniter-off',budgets.off,[]);const afterHeat=interval(hot,off,'heated → igniter-off');interval(initial,off,'initial → igniter-off');
    ensure(afterHeat.steps>0&&afterHeat.seconds>0&&afterHeat.igniterJ===0,'allumer removed; positive observation time');
    const totalBurn=burnWindow(initial,off),baseline=burnWindow(hot,off);
    report.observations.heating=true;report.observations.combustionObserved=totalBurn.burnedKg>Math.max(limits.minimumBurnKg,10*totalBurn.noiseKg);
    report.observations.burn=totalBurn;report.observations.baselineWithoutIgniter=baseline;
    report.observations.sustainedAfterIgniter=baseline.seconds>=limits.minimumObservationSeconds&&baseline.burnedKg>Math.max(limits.minimumBurnKg,10*baseline.noiseKg);
    if(config.requireCombustion)ensure(report.observations.combustionObserved,'requested combustion gate',totalBurn);
    let latest=off;
    if(budgets.water>0){
      const water=config.waterControl?[]:[{pointerId:202,tool:'water',x:config.waterX,y:config.waterY,
        radius:config.waterRadius,litresPerSecond:config.waterLps,ignitionWatts:0}];
      const doseLabel=config.waterControl?'water-free-control':'water-added';
      const dosed=await runPhase(page,doseLabel,budgets.water,water);const dose=interval(off,dosed,`igniter-off → ${doseLabel}`);interval(initial,dosed,`initial → ${doseLabel}`);
      ensure((config.waterControl?dose.waterAcceptedM3===0:dose.waterAcceptedM3>0)&&dose.igniterJ===0,
        config.waterControl?'control has no water or igniter':'water actually admitted without igniter',dose);latest=dosed;
      if(budgets.quench>0){const quiet=await runPhase(page,'after-water',budgets.quench,[]);const q=interval(dosed,quiet,'water-added → after-water');interval(initial,quiet,'initial → after-water');
        ensure(q.igniterJ===0,'suppression observation has no igniter');const suppressed=burnWindow(dosed,quiet);
        const sufficient=baseline.seconds>=1&&suppressed.seconds>=1&&baseline.burnedKg>Math.max(limits.minimumBurnKg,10*baseline.noiseKg);
        const rateUpper=(suppressed.burnedKg+suppressed.noiseKg)/Math.max(suppressed.seconds,1e-30),rateLower=(baseline.burnedKg-baseline.noiseKg)/Math.max(baseline.seconds,1e-30);
        const remaining=quiet.inventory.fuelKg/initial.inventory.fuelKg;
        report.observations.suppression={status:config.waterControl?'water-free-control':sufficient?(rateUpper<.01*rateLower&&remaining>.2?'observed':'not-observed'):'inconclusive',baseline,suppressed,rateUpper,rateLower,remainingFuelFraction:remaining,
          causalComparison:'Requires a separate water-free control with comparable simulated-time windows; this run alone measures rate reduction.'};
        latest=quiet;
      }
    }
    if(config.requireExtinction)ensure(report.observations.suppression?.status==='observed','requested water-suppression gate',report.observations.suppression);
    if(budgets.relight>0){const before=latest;const relit=await runPhase(page,'relight-attempt',budgets.relight,ignite);interval(before,relit,'before → relight-attempt');interval(initial,relit,'initial → relight-attempt');
      const burned=burnWindow(before,relit);report.observations.reignition={status:report.observations.suppression?.status==='observed'&&burned.burnedKg>Math.max(limits.minimumBurnKg,10*burned.noiseKg)?'observed':'not-established',burned,drainOrRefuel:false};latest=relit;}
    if(config.requireReignition)ensure(report.observations.reignition?.status==='observed','requested reignition gate',report.observations.reignition);
    await frames(page,config.pauseFrames);const stable=await checkpoint(page,'pause-stable');
    ensure(stable.raw.time===latest.raw.time&&stable.raw.steps===latest.raw.steps&&stable.raw.fieldSha256===latest.raw.fieldSha256,'pause preserves all committed fields and time');
    ensure(JSON.stringify(stable.raw.ledger)===JSON.stringify(latest.raw.ledger)&&JSON.stringify(stable.raw.thermal.ledger)===JSON.stringify(latest.raw.thermal.ledger),'pause preserves both ledgers');
    report.observations.fuelFate={initialKg:initial.inventory.fuelKg,remainingLiquidKg:latest.inventory.fuelKg,remainingVapourKg:latest.inventory.gas.F,
      burnedKg:latest.raw.thermal.ledger.burnedFuel-initial.raw.thermal.ledger.burnedFuel,
      unburnedGasExportKg:latest.raw.thermal.ledger.outF+latest.raw.thermal.ledger.displacedF-initial.raw.thermal.ledger.outF-initial.raw.thermal.ledger.displacedF,
      liquidExportKg:750*(latest.raw.ledger.outFuelM3-initial.raw.ledger.outFuelM3)};
    ensure(report.pageErrors.length===0&&report.runtimeErrorCount===0,'no browser/shader/device errors',{pageErrors:report.pageErrors,runtimeErrorCount:report.runtimeErrorCount});
    report.sourceSha256After=await hashes();ensure(JSON.stringify(report.sourceSha256After)===JSON.stringify(report.sourceSha256Before),'runtime, fixture and campaign unchanged during run');
    report.ok=true;
  }catch(error){if(page){try{await paused(page);const f=join(config.output,'failure.png');await page.screenshot({path:f,timeout:5000});report.screenshots.push(f);}catch{}}
    throw error;
  }finally{await browser.close().catch(()=>{});}
}
await mkdir(config.output,{recursive:true});
try{await main();}catch(error){report.error=error?.stack??String(error);process.exitCode=1;}
finally{if(report.sourceSha256Before&&!report.sourceSha256After){try{
    report.sourceSha256After=await hashes();
    const unchanged=JSON.stringify(report.sourceSha256After)===JSON.stringify(report.sourceSha256Before);
    report.checks.push({label:'runtime, fixture and campaign unchanged during failed run',ok:unchanged});
  }catch(error){report.sourceHashError=String(error);}}
  report.finishedAt=new Date().toISOString();await writeFile(join(config.output,'report.json'),JSON.stringify(report,null,2));
  console.log(`[liquid-thermal-campaign] ${report.ok?'PASS':'FAIL'} (scope: numerical budgets + heating${config.requireCombustion?' + required combustion':''}) ${join(config.output,'report.json')}`);
  if(report.error)console.error(report.error);}
