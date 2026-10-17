import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {_electron as electron} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification} from './build-provenance/preflight.mjs';
import {VOLUME_QUALITY_PROFILES} from '../src/volume/quality.ts';
import {VOLUME_SCENE_SCHEMA_VERSION} from '../src/scene/sceneDocument.ts';

const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=resolve(arg('out','artifacts/native-source-cycle-2026-10-13/campaign-r1'));
await mkdir(resolve(out,'..'),{recursive:true});await mkdir(out,{recursive:false});
const protocol='scripts/run-native-source-cycle.mjs',protocolSha256=sha256(await readFile(protocol));
const report={method:'native-torch-jet-simulated-phase-look-cycle-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,
  sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocolSha256,cases:[],errors:[],warnings:[],
  scope:{physicalExtinction:false,performanceBaseline:false,rawGpuPayloadsRetained:false,windowsNvidia:false,
    exactCrossCaseTimes:false,targetsAreSimulatedSeconds:true,discreteCapturesOnlyAtExplicitPhases:true,
    hudMetricsWallCadenceMs:500,maxPhaseOvershootSimSeconds:.6,continuousQaVideoIsNotCostEvidence:true}};
matrix:for(const quality of arg('quality','safe,balanced').split(','))for(const recipe of arg('recipes','torche,animated-jet').split(',')){
  assert(['safe','balanced'].includes(quality)&&['torche','animated-jet'].includes(recipe));
  const profile=VOLUME_QUALITY_PROFILES[quality],caseOut=join(out,quality+'-'+recipe);await mkdir(caseOut);
  const userData=await mkdtemp(join(tmpdir(),'flame-native-cycle-'));let app,video;
  const record={quality,recipe,phases:[],detail:[],views:[],timeTransitions:[],screenshots:[],checks:[]};report.cases.push(record);
  try{
    app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,recordVideo:{dir:join(caseOut,'raw-video'),size:{width:1280,height:900}},env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
    const page=await app.firstWindow();video=page.video();assert(video);page.setDefaultTimeout(45000);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});await page.bringToFront();
    const ready=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();await verifyRendererForCampaign(page,build);
    const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
    await page.evaluate(q=>window.__FLAME_LAB_TEST_API__.setQuality(q),quality);await ready();
    const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();
    if(recipe==='animated-jet'){
      await page.getByRole('radio',{name:'Sources',exact:true}).check();
      await page.getByRole('region',{name:'Recettes de sources',exact:true}).getByRole('button').filter({hasText:'Jet animé'}).click();await ready();
      await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();
    }else{
      await page.locator('.volume-fx-card').filter({hasText:'Torche'}).first().click();await ready();
      const close=page.getByRole('button',{name:'Replier la bibliothèque',exact:true});if(await close.count())await close.click();
    }
    const controls={paused:true,emissionEnabled:true,qualityPolicy:'fixed',adaptiveSimulationQuality:false,simulationQuality:1,
      simulationSpeed:1,temporalDenoise:false,debugView:'beauty',emissionReconstruction:false,autoRotateEmitter:false,
      cameraFollowEmitter:false,pressureIterations:profile.defaultPressureIterations,raySteps:profile.defaultRaySteps,
      renderScale:profile.defaultRenderScale,denoise:profile.defaultDenoise,bloom:profile.defaultBloom,sharpen:profile.defaultSharpen,sharpenAmount:profile.defaultSharpenAmount};
    await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),controls);await ready();
    await page.getByRole('button',{name:'Réinitialiser la simulation',exact:true}).click();
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.timelineTime===0);
    // Recipe restore publishes readiness before the first 500 ms metrics feed.
    // Admit the requested profile only after its real grid and reset clock arrive.
    await page.waitForFunction(({quality,grid})=>{const h=window.__FLAME_LAB_TEST_API__.getRuntimeHealth();return h.quality===quality&&h.simulatedSeconds===0&&h.grid.length===grid.length&&h.grid.every((v,i)=>v===grid[i]);},{quality,grid:[...profile.grid]},{timeout:8000,polling:'raf'});
    const health=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
    const document=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null'));
    const save=async expected=>{
      const previous=(await document())?.savedAt;await page.keyboard.press('Meta+k');
      const dialog=page.getByRole('dialog',{name:'Commandes'}),search=dialog.getByLabel('Rechercher une commande',{exact:true});
      await search.fill('Sauvegarder dans Flame Lab');await dialog.getByRole('option').filter({hasText:'Sauvegarder dans Flame Lab'}).waitFor();
      await search.press('Enter');await dialog.waitFor({state:'hidden'});
      await page.waitForFunction(({previous,expected})=>{const d=JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null');return d&&d.savedAt!==previous&&Object.entries(expected).every(([k,v])=>d.controls[k]===v);},{previous,expected});
      await ready();return document();
    };
    record.source=await save(controls);assert.equal(record.source.schemaVersion,VOLUME_SCENE_SCHEMA_VERSION);assert.equal(record.source.simulationTime,0);
    record.initialHealth=await health();assert.deepEqual(record.initialHealth.grid,[...profile.grid]);assert.equal(record.initialHealth.adapter.isFallback,false);
    const stable=()=>page.evaluate(()=>new Promise(resolve=>{let last='',count=0;function tick(){const c=document.querySelector('canvas.flame-canvas');const key=[c.width,c.height,c.clientWidth,c.clientHeight].join(',');count=key===last?count+1:0;last=key;if(count>=5)resolve(key);else requestAnimationFrame(tick);}requestAnimationFrame(tick);}));
    record.canvas=await stable();
    const storeBookmark=async id=>{const upper=id.toUpperCase(),button=page.getByRole('button',{name:'Enregistrer bookmark '+upper,exact:true});await button.click();await page.getByRole('button',{name:'Bookmark caméra '+upper,exact:true}).waitFor();return page.evaluate(id=>JSON.parse(localStorage.getItem('flame-lab-camera-bookmarks-v1')).volume[id],id);};
    record.cameraA=await storeBookmark('a');
    await page.evaluate(()=>{window.__cycleBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,blob=>{if(blob)window.__cycleBlobs.push(blob);callback(blob);},...args);};});
    const capture=async label=>{
      await stable();await page.evaluate(()=>window.__cycleBlobs=[]);
      const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
      const blobs=await page.evaluate(async()=>Promise.all(window.__cycleBlobs.map(async b=>{const bytes=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);})));assert.equal(blobs.length,2);
      const images=[];for(let side=0;side<2;side++){
        const bytes=Buffer.from(blobs[side],'base64'),png=utilsBundle.PNG.sync.read(bytes),file=label+'-'+(side?'b':'a')+'.png';await writeFile(join(caseOut,file),bytes);
        assert.equal(sha256(bytes),side?pair.hashB:pair.hashA);images.push({file,bytes:bytes.length,sha256:sha256(bytes),pixelSha256:sha256(png.data),width:png.width,height:png.height});
      }
      const receipt={pair,images,health:await health()};
      await writeFile(join(caseOut,label+'-receipt.json'),JSON.stringify(receipt,null,2)+'\n');
      assert(pair.pixels.identical&&pair.identicalLooks);assert.equal(images[0].pixelSha256,images[1].pixelSha256);return receipt;
    };
    const pauseAt=async target=>{
      if(target>0){const transition=await page.evaluate(async target=>{
          const api=window.__FLAME_LAB_TEST_API__;api.setVolumeControls({paused:false});const deadline=performance.now()+120000;
          while(api.getState().emitterScene.timelineTime<target){if(performance.now()>deadline)throw new Error('Simulated phase did not advance');await new Promise(resolve=>requestAnimationFrame(resolve));}
          const reached={health:api.getRuntimeHealth().simulatedSeconds,timeline:api.getState().emitterScene.timelineTime};
          api.setVolumeControls({paused:true});for(let i=0;i<4;i++)await new Promise(resolve=>requestAnimationFrame(resolve));return reached;
        },target);record.timeTransitions.push({target,...transition});await ready();}
      const saved=await save({paused:true,emissionReconstruction:false});record.timeTransitions.at(-1)?.target===target&&(record.timeTransitions.at(-1).savedTime=saved.simulationTime);
      // HUD/scene metrics publish every 500 ms. This is a live observation,
      // with recorded actual time, rather than a fixed-substep bake oracle.
      assert(saved.simulationTime>=target&&saved.simulationTime<target+.6,`Phase ${target}: saved ${saved.simulationTime}, expected [${target}, ${target+.6})`);return saved;
    };
    const warmTargets=Array.from({length:13},(_,i)=>i*.5);
    for(const target of warmTargets){
      const saved=await pauseAt(target),look=await capture('source-'+String(target).replace('.','p'));
      record.phases.push({phase:target===0?'cold':target<3?'startup':'steady',target,simulationTime:saved.simulationTime,emissionEnabled:true,camera:record.cameraA,...look});
      assert.equal((await save({paused:true})).simulationTime,saved.simulationTime);
    }
    record.steadyDocument=await save({paused:true,emissionReconstruction:false});
    const original=record.phases.at(-1).images[0].pixelSha256;
    for(const [mode,enabled] of [['linear',true],['rollback',false]]){
      await page.evaluate(enabled=>window.__FLAME_LAB_TEST_API__.setVolumeControls({emissionReconstruction:enabled}),enabled);await ready();
      const saved=await save({paused:true,emissionReconstruction:enabled});assert.equal(saved.simulationTime,record.steadyDocument.simulationTime);
      const look=await capture(mode);record.detail.push({mode,enabled,document:saved,...look});if(!enabled)assert.equal(look.images[0].pixelSha256,original);
    }
    record.linearImageChanged=record.detail[0].images[0].pixelSha256!==original;
    const downloads=[];await app.evaluate(({BrowserWindow},folder)=>{globalThis.cycleDownloads=[];BrowserWindow.getAllWindows()[0].webContents.session.on('will-download',(_event,item)=>{const suggestedFile=item.getFilename();if(!/^flame-lab-[a-zA-Z0-9_.-]+\.png$/.test(suggestedFile))throw new Error('Unexpected cycle download');const file=String(globalThis.cycleDownloads.length+1).padStart(3,'0')+'-'+suggestedFile;item.setSavePath(folder+'/'+file);const r={file,suggestedFile,state:'pending'};globalThis.cycleDownloads.push(r);item.once('done',(_event,state)=>Object.assign(r,{state,bytes:item.getReceivedBytes()}));});},caseOut);
    const canvas=page.locator('canvas.flame-canvas'),box=await canvas.boundingBox();assert(box);
    for(const id of ['a','b','c']){
      let camera=record.cameraA;
      if(id==='b'){
        await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await page.mouse.wheel(0,-240);await page.waitForTimeout(350);camera=await storeBookmark(id);
      }else if(id==='c'){
        await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await page.mouse.down({button:'right'});await page.mouse.move(box.x+box.width*.5+150,box.y+box.height*.5+30,{steps:12});await page.mouse.up({button:'right'});await page.waitForTimeout(350);camera=await storeBookmark(id);
      }
      for(const [plate,color] of [['dark','#050508'],['light','#e7e4db']]){
        const artifact=await page.evaluate(({raySteps,renderScale,color})=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill({seed:0x464c,raySteps,renderScale,denoise:false,still:{width:1280,height:720,framing:'contain',background:'solid',backgroundColor:color}}),{raySteps:profile.defaultRaySteps,renderScale:profile.defaultRenderScale,color});
        for(let tries=0;tries<100;tries++){const all=await app.evaluate(()=>globalThis.cycleDownloads);if(all.length===downloads.length+1&&all.every(d=>d.state==='completed'&&d.bytes>0)){downloads.push(all.at(-1));break;}await page.waitForTimeout(100);}
        assert.equal(downloads.length,record.views.length+1);const download=downloads.at(-1);assert.equal(download.suggestedFile,artifact.fileName);const bytes=await readFile(join(caseOut,download.file)),png=utilsBundle.PNG.sync.read(bytes);
        assert.deepEqual([png.width,png.height],[1280,720]);record.views.push({id,plate,color,camera,artifact,download,file:download.file,bytes:bytes.length,sha256:sha256(bytes),pixelSha256:sha256(png.data)});
      }
    }
    await page.getByRole('button',{name:'Bookmark caméra A',exact:true}).click();await stable();
    record.afterCameraReturn=await capture('after-camera-return');
    const beforeCut=await save({paused:true,emissionReconstruction:false});assert.equal(beforeCut.simulationTime,record.steadyDocument.simulationTime);assert.deepEqual(beforeCut.emitters,record.steadyDocument.emitters,'Camera gestures changed source geometry or settings');
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,emissionEnabled:false}));
    record.cut=await save({paused:true,emissionEnabled:false});assert.equal(record.cut.simulationTime,beforeCut.simulationTime);
    for(const delta of [.5,1,2,3,4,5,6,8,10]){
      const target=record.cut.simulationTime+delta,saved=await pauseAt(target),look=await capture('residual-'+delta);
      assert.equal(saved.controls.emissionEnabled,false);record.phases.push({phase:'residual',target,deltaAfterCut:delta,simulationTime:saved.simulationTime,emissionEnabled:false,camera:record.cameraA,...look});
      assert.equal((await save({paused:true,emissionEnabled:false})).simulationTime,saved.simulationTime);
    }
    record.finalDocument=await save({paused:true,emissionEnabled:false,emissionReconstruction:false});
    // A separate uninterrupted observation follows the discrete captures.
    // Browser video is a QA artifact, not a readback added to the engine loop.
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,emissionEnabled:true,emissionReconstruction:false}));await ready();
    await page.getByRole('button',{name:'Réinitialiser la simulation',exact:true}).click();await page.waitForFunction(()=>{const api=window.__FLAME_LAB_TEST_API__;return api.getState().emitterScene.timelineTime===0&&api.getRuntimeHealth().simulatedSeconds===0;});
    await page.evaluate(()=>{const marker=document.createElement('div');marker.id='cycle-observer';marker.style.cssText='position:fixed;left:18px;bottom:14px;z-index:99999;background:#111c;color:white;padding:6px 10px;font:12px monospace;pointer-events:none';document.body.append(marker);window.__cycleObserverPhase='Source active';window.__cycleObserverTimer=setInterval(()=>{marker.textContent='R1 · Cycle continu · '+window.__cycleObserverPhase+' · t='+window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds.toFixed(3)+' s';},100);});
    record.continuous={startHealth:await health(),startedAt:new Date().toISOString(),recordingAffectsCost:true};
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false}));
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=6,null,{polling:'raf',timeout:120000});
    await page.evaluate(()=>{window.__cycleObserverPhase='Coupure puis résidu';window.__FLAME_LAB_TEST_API__.setVolumeControls({emissionEnabled:false});});
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getState().metrics.emissionEnabled===false);
    record.continuous.cutHealth=await health();record.continuous.cutMetrics=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState().metrics);
    await page.waitForFunction(t=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=t+10,record.continuous.cutHealth.simulatedSeconds,{polling:'raf',timeout:120000});
    await page.evaluate(()=>{window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true});window.__cycleObserverPhase='Fin du cycle';clearInterval(window.__cycleObserverTimer);});await ready();
    record.continuous.endHealth=await health();record.continuous.completedAt=new Date().toISOString();
    record.finalDocument=await save({paused:true,emissionEnabled:false,emissionReconstruction:false});
    for(const key of ['raySteps','renderScale','pressureIterations','simulationSpeed','flowForces','domainWidth','domainHeight','domainDepth'])assert.deepEqual(record.finalDocument.controls[key],record.source.controls[key]);
    assert.equal((await health()).deviceLost,false);record.attestation=await finishCampaignBuildVerification(root,page,build);record.status='pass';
    console.log('[native-source-cycle]',quality,recipe,'PASS',record.phases.length,'phases',record.views.length,'views');
  }catch(error){record.status='fail';record.failure=error.stack||error.message;report.errors.push(record.failure);
    if(app){const page=await app.firstWindow();record.failureState=await page.evaluate(()=>({health:window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),state:window.__FLAME_LAB_TEST_API__?.getState(),body:document.body.innerText.slice(-5000)})).catch(()=>null);
      const bytes=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')).catch(()=>null);if(bytes)await writeFile(join(caseOut,'failure.png'),Buffer.from(bytes,'base64'));}
  }finally{await app?.close();if(video){const file='native-observation.webm';await video.saveAs(join(caseOut,file));const bytes=await readFile(join(caseOut,file));record.video={file,bytes:bytes.length,sha256:sha256(bytes),scope:'full QA session; uninterrupted cycle identified by R1 overlay, not a cost benchmark'};}await rm(userData,{recursive:true,force:true});await writeFile(join(caseOut,'report.json'),JSON.stringify(record,null,2)+'\n');}
  if(report.errors.length)break matrix;
}
assert.equal(sha256(await readFile(protocol)),protocolSha256);report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log('[native-source-cycle]',report.status,report.errors);if(report.errors.length)process.exitCode=1;
