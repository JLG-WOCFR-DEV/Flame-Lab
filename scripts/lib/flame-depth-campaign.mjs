import assert from 'node:assert/strict';
import {summarizeRenderQueueWindow} from './render-queue-window.mjs';
export const FLAME_DEPTH_CAMPAIGN_METHOD='held-field-opaque-depth-campaign-v3';
const names=['outside-front','outside-middle','outside-behind','inside-near','inside-behind','near-inside-thin','on-box-face'];
const lengths=[0,12,24,1,12,.25,1];
export function evaluateFlameDepthCampaign(report) {
 try {
  assert.equal(report.method,FLAME_DEPTH_CAMPAIGN_METHOD);
  assert.match(report.sourceBefore.value,/^[a-f0-9]{64}$/);assert.equal(report.sourceBefore.value,report.sourceAfter.value,'Source drift');
  assert.equal(report.environment.capabilities.adapterIsFallback,false);assert.deepEqual(report.environment.grid,[64,64,128]);
  assert.deepEqual(report.errors,[]);assert(report.cleanup.rollback&&report.cleanup.disposed);
  assert.equal(report.interpretation.perFrameReadback,false);assert.equal(report.interpretation.physicalCalibration,false);
  assert.deepEqual(report.fixture.domain,{center:[0,6.8,0],size:[12,12,24]});assert.equal(report.fixture.sigma,.15);
  assert.deepEqual(report.fixture.cases.map(c=>c.name),names);
  assert.deepEqual(report.fixture.cases.map(c=>c.visibleLength),lengths);
  const fractions=[[0,-10,-3,.3],[0,-10,-20,1],[0,-10,1,0],[-2,-10,-3,.125],[0,-.00001,-.000005,.5],[0,0,-1,1]];
  assert.equal(report.fractions.length,fractions.length);
  report.fractions.forEach((c,i)=>{
   assert.deepEqual([c.startViewZ,c.endViewZ,c.opaqueViewZ,c.expected],fractions[i]);
   assert(Number.isFinite(c.gpu)&&Math.abs(c.gpu-c.expected)<2e-6,'GPU endpoint differs from analytic fraction');
  });
  for(const f of [report.fixture.fields,report.attenuationFieldsAfter,report.emissionFieldsBefore,report.final.fields])
   for(const key of ['dye','flame'])assert.match(f[key],/^[a-f0-9]{64}$/);
  assert.deepEqual(report.fixture.fields,report.attenuationFieldsAfter,'Depth rendering changed attenuation fields');
  assert.deepEqual(report.emissionFieldsBefore,report.final.fields,'Depth rendering changed emission fields');
  assert.equal(report.final.depthMode,'historical');assert.equal(report.records.length,45);
  const schedule=[...[.42,1].flatMap(scale=>names.map(name=>({name,scale,resized:false}))),{name:'inside-near',scale:.42,resized:true}];
  const comparisons=[];
  for(let i=0;i<schedule.length;i++) {
   const [clear,historical,forward]=report.records.slice(i*3,i*3+3),target=schedule[i];
   assert.deepEqual([clear.mode,historical.mode,forward.mode],['clear','historical','camera-forward']);
   for(const r of [clear,historical,forward]) {
    for(const key of ['name','scale','resized'])assert.equal(r[key],target[key]);
    assert.deepEqual([r.width,r.height],target.resized?[960,560]:[1280,640]);assert.deepEqual(r.pixels,[r.width,r.height]);
    assert(Number.isFinite(r.centerMean)&&r.centerMean>=0&&r.centerMean<=255);
    assert.match(r.image.sha256,/^[a-f0-9]{64}$/);assert.match(r.image.rgbaSha256,/^[a-f0-9]{64}$/);
    const origin=r.camera.position, direction=r.rayDirection;
    assert.equal(r.camera.fov,35);assert.equal(r.camera.freeFly,false);
    assert(origin.every(Number.isFinite)&&direction.every(Number.isFinite));
    assert(Math.abs(Math.hypot(...direction)-1)<1e-6);
    assert(Math.abs(direction[0])<1e-6&&direction[2]<-.99);
    const fixtureCase=report.fixture.cases.find(c=>c.name===r.name);
    assert.equal(r.planeZ,fixtureCase.planeZ);
    assert(r.camera.target.every((value,axis)=>Math.abs(value-fixtureCase.camera.target[axis])<1e-6));
    let entry=0,exit=Infinity;
    for(let axis=0;axis<3;axis++){
     const lower=report.fixture.domain.center[axis]-report.fixture.domain.size[axis]/2;
     const upper=report.fixture.domain.center[axis]+report.fixture.domain.size[axis]/2;
     if(Math.abs(direction[axis])<1e-9){assert(origin[axis]>=lower&&origin[axis]<=upper);continue;}
     const a=(lower-origin[axis])/direction[axis],b=(upper-origin[axis])/direction[axis];
     entry=Math.max(entry,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    }
    exit=Math.min(exit,(r.planeZ-origin[2])/direction[2]);
    assert(Math.abs(r.visibleLength-Math.max(0,exit-entry))<1e-8,'Actual camera ray reference drift');
    assert(Math.abs(r.expectedTransmission-Math.exp(-.15*r.visibleLength))<1e-12);
   }
   assert(clear.centerMean>250,'Linear white plate unavailable');
   assert.equal(clear.optical.active,false);assert.equal(forward.optical.options.depthMode,'camera-forward');assert.equal(forward.optical.active,true);
   const actual=forward.centerMean/clear.centerMean,error=Math.abs(actual-forward.expectedTransmission);
   comparisons.push({...target,expected:forward.expectedTransmission,actual,error,
    historicalError:Math.abs(historical.centerMean/clear.centerMean-forward.expectedTransmission)});
   assert(error<=.02,'Opaque depth composition differs: '+target.name+' '+error);
  }
  assert(comparisons.some(c=>c.name==='inside-near'&&c.historicalError>.05),'Historical inside-camera defect not reproduced');
  assert.deepEqual(report.emission.map(r=>r.mode),['historical','camera-forward']);
  assert(report.emission[0].centerMean>10,'Historical behind-opaque emission defect not reproduced');
  assert(report.emission[1].centerMean<1,'Light behind opaque plane remains visible');
  return {status:'pass',endpointShader:'pass',opaqueCenterComposition:'pass',opaqueEmission:'pass',comparisons,
   enabledByDefault:false,fullR2cQualified:false,remaining:['depth edge upsampling','angle and silhouette','cost and memory','snapshot/export/native profiles']};
 }catch(error){return {status:'fail',reason:error.message.split('\n')[0]};}
}

export function evaluateFlameDepthCost(report) {
 try {
  assert.equal(evaluateFlameDepthCampaign(report).status,'pass');
  assert.deepEqual(report.cost.map(c=>c.name),['outside-front','outside-behind','inside-near']);
  const results=report.cost.map(bench=>({name:bench.name,...summarizeRenderQueueWindow(bench,{
   method:'held-field-depth-queue-bracket-v1',modes:['historical','camera-forward']})}));
  const pass=results.every(r=>r.ratio<=1.1)&&results[0].ratio<=.9;
  return {status:pass?'pass':'no-go',results,gate:'all-cases-within-10-percent-and-foreground-at-least-10-percent-faster-v1',
   enabledByDefault:false,fullR2cQualified:false,appFPSMeasured:false};
 }catch(error){return {status:'fail',reason:error.message.split('\n')[0]};}
}
