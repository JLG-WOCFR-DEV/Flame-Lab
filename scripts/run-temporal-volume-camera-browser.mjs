import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/2.1'),out=join(root,'camera');await mkdir(out,{recursive:true});
const report={method:'native-temporal-camera-and-motion-preference-v1',errors:[]};let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});
  page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(30000);
  await page.addInitScript(()=>performance.setResourceTimingBufferSize(3000));
  page.on('response',response=>{
    if(response.url().includes('VolumeTemporalMeanNode'))report.observedModuleUrl=response.url();
  });
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text());});
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe');
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__?.getState().status.phase==='ready');
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  report.moduleUrl=await page.evaluate(async observedModuleUrl=>{
    // Use the module URL actually imported by Vite (including its HMR revision).
    const moduleUrl=observedModuleUrl??performance.getEntriesByType('resource').find(entry=>entry.name.includes('VolumeTemporalMeanNode'))?.name;
    if(!moduleUrl)throw Error('Active temporal module not observed');
    const {VolumeTemporalMeanNode}=await import(moduleUrl);
    const prepare=VolumeTemporalMeanNode.prototype.prepareFrame,dispose=VolumeTemporalMeanNode.prototype.dispose;
    window.__temporalCameraProbe={records:[],disposals:0};
    VolumeTemporalMeanNode.prototype.prepareFrame=function(...args){
      const result=prepare.apply(this,args),p=window.__temporalCameraProbe;
      if(p.records.length<512)p.records.push({weight:this.damp.value,valid:this.historyValid.value,
        size:[this._oldRT.width,this._oldRT.height],type:this._oldRT.texture.type});return result;
    };
    VolumeTemporalMeanNode.prototype.dispose=function(){window.__temporalCameraProbe.disposals++;return dispose.call(this);};
    window.__FLAME_LAB_TEST_API__.setVolumeControls({temporalDenoise:true,temporalDenoiseDamp:.84,qualityPolicy:'fixed'});
    return moduleUrl;
  },report.observedModuleUrl);
  await page.getByRole('button',{name:'Présentation',exact:true}).click();
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=3);
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===.84),null,{timeout:15000});
  await page.evaluate(()=>{window.__temporalCameraProbe.records=[];});
  const canvas=page.locator('canvas').first(),box=await canvas.boundingBox();assert(box);
  report.cameraBefore=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());
  // Drag an empty wall region; a drag over the selected source moves that source.
  await page.mouse.move(box.x+box.width*.25,box.y+box.height*.2);await page.mouse.down();
  for(let i=1;i<=3;i++){
    await page.mouse.move(box.x+box.width*(.25+i*.05),box.y+box.height*(.2-i*.02),{steps:12});
    await page.screenshot({path:join(out,`orbit-${i}.png`)});
  }
  await page.mouse.up();
  report.cameraAfter=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());
  assert.notDeepEqual(report.cameraAfter,report.cameraBefore,'mouse must actually move the camera');
  report.orbit=await page.evaluate(()=>window.__temporalCameraProbe.records.slice());
  assert(report.orbit.filter(r=>r.weight===0).length>=3,'continuous orbit must reject history');
  await page.evaluate(()=>{window.__temporalCameraProbe.records=[];const api=window.__FLAME_LAB_TEST_API__,pose=api.getVolumeCameraPose();api.applyVolumeCameraPose({...pose,fov:pose.fov+5});});
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===0));
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===.84));
  report.fov=await page.evaluate(()=>window.__temporalCameraProbe.records.slice());
  await page.evaluate(()=>{window.__temporalCameraProbe.records=[];});
  await page.setViewportSize({width:1240,height:860});
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===0));
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===.84));
  report.resize=await page.evaluate(()=>window.__temporalCameraProbe.records.slice());
  assert(report.resize.some(r=>r.size[0]!==report.fov.at(-1).size[0]||r.size[1]!==report.fov.at(-1).size[1]));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>window.__temporalCameraProbe.disposals>0);
  await page.evaluate(()=>{window.__temporalCameraProbe.records=[];});
  await page.evaluate(()=>new Promise(resolve=>{let n=12;const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}));
  assert.equal(await page.evaluate(()=>window.__temporalCameraProbe.records.length),0,'reduced motion removes accumulation');
  report.reducedMotionDisposals=await page.evaluate(()=>window.__temporalCameraProbe.disposals);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>window.__temporalCameraProbe.records.some(r=>r.weight===.84));
  report.restored=await page.evaluate(()=>window.__temporalCameraProbe.records.slice());
  const last=report.restored.at(-1);assert.equal(last.type,1016,'pinned Three HalfFloatType');report.history={targets:2,dimensions:last.size,bytesPerPixel:8,
    totalBytes:2*last.size[0]*last.size[1]*8};
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;
  report.failedProbe=await page?.evaluate(()=>window.__temporalCameraProbe).catch(()=>null);
  await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
