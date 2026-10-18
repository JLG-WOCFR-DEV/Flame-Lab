import assert from 'node:assert/strict';
export const GUIDED_METHOD='fixed-clock-guided-flame-comparison-v1';
export const GUIDED_KINDS=['nappe','bois','piece'];
export const GUIDED_QUALITIES=['safe','balanced'];
export const GUIDED_VARIANTS=['off','combined'];
export const GUIDED_CHECKPOINTS=[0,120,360,720,960,1440];
export function evaluateGuided(report) {
 try {
  assert.equal(report.method,GUIDED_METHOD);assert.deepEqual(report.errors,[]);
  assert.match(report.sourceBefore.value,/^[a-f0-9]{64}$/);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
  assert.equal(report.cases.length,6);
  for(const kind of GUIDED_KINDS)for(const quality of GUIDED_QUALITIES){
   const matches=report.cases.filter(c=>c.kind===kind&&c.quality===quality);assert.equal(matches.length,1);
   const c=matches[0],grid=quality==='safe'?[64,64,128]:[80,80,160];assert.deepEqual(c.grid,grid);
   assert.equal(c.environment.capabilities.adapterIsFallback,false);assert.deepEqual(c.errors,[]);
   assert.equal(c.cleanup.restoration.fieldsRestored,true);assert.equal(c.cleanup.restoration.sceneRestored,true);
   assert.equal(c.cleanup.disposed,true);assert.equal(c.cleanup.rollback,true);assert.equal(c.records.length,12);
   for(const variant of GUIDED_VARIANTS){
    const records=c.records.filter(r=>r.variant===variant);assert.deepEqual(records.map(r=>r.step),GUIDED_CHECKPOINTS);
    for(const r of records){
     assert(Math.abs(r.simulationTime-r.step/120)<1e-9);assert.equal(r.emitting,r.step<720);
     assert.equal(r.stats.invalid,0);assert(r.stats.densityMin>=0&&r.stats.temperatureMin>=0);
     assert(r.stats.flameMin>=0&&r.stats.flameMax<=1);assert.equal(r.options.enabled,variant==='combined');
     assert.deepEqual(r.camera,c.records[0].camera);assert.deepEqual(r.domain,c.records[0].domain);
     assert.deepEqual(r.recipe,c.records.find(s=>s.variant===variant).recipe);
     assert.equal(r.recipe.controls.qualityPolicy,'fixed');assert.equal(r.recipe.source.igniteAt,.6);
     const emitter=r.scene.emitters[0];assert.equal(r.scene.emitters.length,1);
     if(kind==='nappe'&&r.step===0){assert.equal(emitter.floorFilmSourceState,'cold');assert.equal(emitter.floorFilmStockFraction,1);}
     if(kind==='bois'&&r.step===0)assert.equal(emitter.woodVfxStockFraction,1);
     assert.equal(r.collision.enabled,kind==='piece');if(kind==='piece')assert.equal(r.collision.status,'ready');
     assert.equal(r.renderControls.pressureIterations,quality==='safe'?2:4);
     assert.equal(r.renderControls.raySteps,quality==='safe'?40:56);assert.equal(r.renderControls.renderScale,quality==='safe'?.42:.7);
     assert(Number.isFinite(r.elapsedMs)&&r.elapsedMs>=0);assert(Number.isInteger(r.dispatches)&&r.dispatches>=0);
     for(const field of ['dye','flame']){assert.equal(r.fields[field].bytes,grid.reduce((a,b)=>a*b,1)*4*(field==='dye'?4:1));assert.match(r.fields[field].sha256,/^[a-f0-9]{64}$/);}
     assert.match(r.image.sha256,/^[a-f0-9]{64}$/);assert.equal(r.image.width,1280);assert.equal(r.image.height,640);
     if(variant==='off')assert.equal(r.stats.flameMax,0);
    }
    if(variant==='combined')assert(records.some(r=>r.step>0&&r.step<=720&&r.stats.flameMax>0),'Guided source never feeds life');
   }
   const at=v=>c.records.find(r=>r.variant===v&&r.step===0);
   assert.equal(at('off').fields.dye.sha256,at('combined').fields.dye.sha256,'Unequal initial fields');
   assert.deepEqual(at('off').recipe,at('combined').recipe,'Recipe changed across variants');
  }
  return {status:'pass',numericalEvidence:'pass',visualReview:'required',physicalCalibration:false,fullFramePerformance:'unmeasured'};
 }catch(error){return {status:'fail',reason:error.message};}
}
