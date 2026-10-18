#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {_electron as electron} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {createServer} from 'vite';
import {verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification} from './build-provenance/preflight.mjs';
const root=process.cwd(),out=resolve(process.argv.includes('--out')?process.argv[process.argv.indexOf('--out')+1]:'artifacts/look-resize-aa-2026-10-11/repro-r1');await mkdir(out,{recursive:true});
const build=await verifyCurrentDesktopBuild(root),sha=x=>createHash('sha256').update(x).digest('hex');
const scriptSha256=sha(await readFile(join(root,'scripts/run-look-resize-aa-diagnostic-electron.mjs')));
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true},appType:'custom'});
const t=await vite.ssrLoadModule('/src/workbench/takeComparison.ts'),{DEFAULT_VOLUME_CONTROLS:defaults}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');await vite.close();
const userData=await mkdtemp(join(tmpdir(),'flame-scene-takes-'));
const r={method:'look-resize-aa-native-diagnostic-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,scriptSha256,checks:[],errors:[],performanceBaseline:false,physicalQualification:false};let app;
try {
 app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});const page=await app.firstWindow();page.setDefaultTimeout(30000);
 page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text())});
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus()});await page.bringToFront();
 const ready=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();await verifyRendererForCampaign(page,build);
 const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('safe'));await ready();
 await app.evaluate(({BrowserWindow},out)=>{globalThis.takeDownloads=[];BrowserWindow.getAllWindows()[0].webContents.session.on('will-download',(_event,item)=>{const fileName=item.getFilename();if(!/^[a-zA-Z0-9_.-]+$/.test(fileName))throw new Error('Unsafe download name');const path=`${out}/${globalThis.takeDownloads.length}-${fileName}`;item.setSavePath(path);const receipt={fileName,path,state:'pending'};globalThis.takeDownloads.push(receipt);item.once('done',(_event,state)=>Object.assign(receipt,{state,bytes:item.getReceivedBytes()}));});},out);
 const downloads=async count=>{await page.waitForFunction(()=>true);for(let i=0;i<150;i++){const list=await app.evaluate(()=>globalThis.takeDownloads);if(list.length===count&&list.every(d=>d.state==='completed'&&d.bytes>0))return list;await page.waitForTimeout(100);}throw new Error('Downloads incomplete');};
 const command=async label=>{await page.keyboard.press('Meta+k');const d=page.getByRole('dialog',{name:'Commandes'}),search=d.getByLabel('Rechercher une commande',{exact:true});await search.fill(label);await d.getByRole('option').filter({hasText:label}).first().waitFor();await search.press('Enter');};
 const dialog=()=>page.getByRole('dialog',{name:'Comparer les prises',exact:true});
 const show=async()=>{await command('Comparer les prises');await dialog().waitFor();};
 const close=async()=>{await dialog().getByRole('button',{name:'Fermer',exact:true}).click();await dialog().waitFor({state:'detached'});};
 const time=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds);
 const load=async label=>{const reveal=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await reveal.count())await reveal.click();const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();await page.getByRole('radio',{name:'Sources',exact:true}).check();await page.getByRole('region',{name:'Recettes de sources',exact:true}).getByRole('button').filter({hasText:label}).click();await page.getByRole('region',{name:'Recette active',exact:true}).getByText(label,{exact:true}).waitFor();await ready();};
 const run=async seconds=>{await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();await page.waitForFunction(t=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>t,seconds);await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));};
 const screenshot=async file=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));const encoded=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));await writeFile(join(out,file),Buffer.from(encoded,'base64'));};
 await page.evaluate(()=>{window.__takeUrls=new Set();window.__takeRevoked=[];const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const url=create(b);window.__takeUrls.add(url);return url;};URL.revokeObjectURL=url=>{window.__takeUrls.delete(url);window.__takeRevoked.push(url);revoke(url);};});
 await load('Jet animé');await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();await show();assert.equal(await dialog().getByRole('button',{name:'Capturer A',exact:true}).isEnabled(),false);await close();await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>1.2);await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
 const beforeA=await time();await page.evaluate(options=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill(options),t.TAKE_CAPTURE_OPTIONS);const initial=await downloads(1);const referenceA=utilsBundle.PNG.sync.read(await readFile(initial[0].path));
 await show();await dialog().getByRole('button',{name:'Capturer A',exact:true}).click();await dialog().getByRole('region',{name:'Prise A',exact:true}).getByRole('img').waitFor();assert.equal(await time(),beforeA);
 const name=dialog().getByLabel('Nom de la prise A',{exact:true});await name.fill('Jet de référence');await name.press('Tab');await screenshot('take-a.png');await close();
 r.checks.push('Playing capture is disabled; pointer capture A preserves exact paused time and can be named');
 await load('Vortex');await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('balanced'));await ready();await run(2.4);const beforeB=await time();await show();await dialog().getByRole('button',{name:'Reprendre le cadrage de A',exact:true}).click();await dialog().getByRole('button',{name:'Capturer B',exact:true}).press('Enter');await dialog().getByRole('region',{name:'Prise B',exact:true}).getByRole('img').waitFor();assert.equal(await time(),beforeB);
 await dialog().getByText('Voir les paramètres modifiés',{exact:true}).click();await page.waitForFunction(()=>document.querySelector('.scene-takes__differences details')?.open);await screenshot('pair-wide.png');
 assert((await dialog().getByRole('region',{name:'Écarts entre les prises',exact:true}).innerText()).includes('Instants différents'));
 await dialog().getByRole('button',{name:'Exporter les prises ZIP',exact:true}).click();const all=await downloads(2),zip=all[1];
 const py=spawnSync('python3',['-c',"import json,sys,zipfile,pathlib\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert set(z.namelist())=={'takes.json','comparison.json','a.png','b.png'}\n assert z.testzip() is None\n assert sum(i.file_size for i in z.infolist())<6*1024*1024\n out=pathlib.Path(sys.argv[2]);out.mkdir(exist_ok=True)\n for name in ['takes.json','comparison.json','a.png','b.png']: (out/name).write_bytes(z.read(name))\n print(json.dumps({'pair':json.loads(z.read('takes.json')),'comparison':json.loads(z.read('comparison.json'))}))",zip.path,join(out,'received')],{encoding:'utf8'});assert.equal(py.status,0,py.stderr);
 const received=JSON.parse(py.stdout),pair=t.parseSceneTakePair(JSON.stringify(received.pair),defaults);assert.deepEqual(t.compareSceneTakes(pair.a,pair.b),received.comparison);
 assert.equal(pair.a.document.schemaVersion,8);assert.equal(pair.b.document.schemaVersion,8);assert.equal(pair.a.document.quality,'safe');assert.equal(pair.b.document.quality,'balanced');assert.equal(pair.a.label,'Jet de référence');assert.equal(pair.a.document.emitters[0].settings.directionalSource.speed,10);assert.equal(pair.b.document.controls.flowForces.length,1);assert.equal(pair.a.document.simulationTime,beforeA);assert.equal(pair.b.document.simulationTime,beforeB);assert.deepEqual(pair.a.build,build.identity);assert.deepEqual(pair.b.build,build.identity);
 assert(received.comparison.differences.some(d=>d.path.includes('directionalSource')));assert(received.comparison.differences.some(d=>d.path==='controls.flowForces'));assert.equal(received.comparison.sameProfile,false);assert.equal(received.comparison.sameTime,false);assert.equal(received.comparison.sameCamera,true);
 r.receivedImages=[];for(const slot of ['a','b']){const bytes=await readFile(join(out,'received',`${slot}.png`)),png=utilsBundle.PNG.sync.read(bytes);assert.equal(sha(bytes),pair[slot].image.sha256);assert.equal(bytes.length,pair[slot].image.bytes);assert.deepEqual([png.width,png.height],[640,360]);if(slot==='a')assert.deepEqual(png.data,referenceA.data);r.receivedImages.push({slot,sha256:sha(bytes),pixelSha256:sha(png.data),bytes:bytes.length});}
 r.pair=pair;r.comparison=received.comparison;r.downloads=all;r.checks.push('Received ZIP CRC, scene8 source/force/camera/profile/time/build, PNG hashes and exact reference-A pixels verified independently');
 await page.waitForFunction(()=>window.__takeUrls.size===2);const priorB=await dialog().getByRole('region',{name:'Prise B',exact:true}).getByRole('img').getAttribute('src');
 await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.__takeToBlobOriginal=original;HTMLCanvasElement.prototype.toBlob=function(callback,...args){HTMLCanvasElement.prototype.toBlob=original;callback(null);};});
 await dialog().getByRole('button',{name:'Remplacer B',exact:true}).click();await dialog().getByRole('alert').waitFor();assert.equal(await dialog().getByRole('region',{name:'Prise B',exact:true}).getByRole('img').getAttribute('src'),priorB);assert.equal(await time(),beforeB);assert.equal(await page.evaluate(()=>window.__takeUrls.size),2);
 await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.__takeEncodingEntered=false;HTMLCanvasElement.prototype.toBlob=function(callback,...args){HTMLCanvasElement.prototype.toBlob=original;original.call(this,blob=>{window.__takeEncodingEntered=true;setTimeout(()=>callback(blob),500);},...args);};});
 await dialog().getByRole('button',{name:'Remplacer B',exact:true}).click();await page.waitForFunction(()=>window.__takeEncodingEntered);
 const refusal=await page.evaluate(async()=>{try{await window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'});return null;}catch(e){return e.message;}});assert(refusal);r.mutualExclusionRefusal=refusal;
 await page.keyboard.press('Escape');await dialog().waitFor({state:'detached'});await page.waitForTimeout(700);await show();assert.equal(await dialog().getByRole('region',{name:'Prise B',exact:true}).getByRole('img').getAttribute('src'),priorB);assert.equal(await time(),beforeB);assert.equal(await page.evaluate(()=>window.__takeUrls.size),2);r.checks.push('Real GPU render followed by encoding error and Escape keeps prior B, exact clock and two URLs; concurrent look capture refused');
 await close();await page.evaluate(options=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill(options),t.TAKE_CAPTURE_OPTIONS);const restored=await downloads(3);assert.deepEqual(utilsBundle.PNG.sync.read(await readFile(restored[2].path)).data,utilsBundle.PNG.sync.read(await readFile(join(out,'received/b.png'))).data);
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setMinimumSize(560,650);w.setSize(560,900)});await show();await screenshot('pair-560.png');const box=await dialog().locator('article').evaluate(e=>({clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,viewport:innerWidth}));assert.equal(box.viewport,560);assert(box.scrollWidth<=box.clientWidth+1);r.narrowViewportOverride={productionMinimumWidth:840,testMinimumWidth:560,box};
 for(let i=0;i<10;i++){await page.keyboard.press('Tab');assert(await dialog().evaluate(e=>e.contains(document.activeElement)));}await page.keyboard.press('Escape');await dialog().waitFor({state:'detached'});assert(await page.evaluate(()=>document.activeElement!==document.body));r.checks.push('560px stacked layout has no horizontal overflow; Tab stays inside and Escape restores focus');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));await show();await dialog().getByRole('button',{name:'Effacer A',exact:true}).click();await dialog().getByRole('button',{name:'Effacer B',exact:true}).click();await page.waitForFunction(()=>window.__takeUrls.size===0);assert.equal(await dialog().getByRole('button',{name:'Exporter les prises ZIP',exact:true}).isEnabled(),false);await close();
 // Exercise the actual Look capture plate, not the HQ take path.
 const lookClockBefore=await time();
 await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){HTMLCanvasElement.prototype.toBlob=original;callback(null);};});
 r.lookEncodingError=await page.evaluate(async()=>{try{await window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'});return null;}catch(e){return e.message;}});
 assert(r.lookEncodingError?.includes('toBlob'));assert.equal(await time(),lookClockBefore);
 // Invalidate a real pending A encode with a native window resize.
 await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.__lookEncodingEntered=false;HTMLCanvasElement.prototype.toBlob=function(callback,...args){HTMLCanvasElement.prototype.toBlob=original;original.call(this,blob=>{window.__lookEncodingEntered=true;setTimeout(()=>callback(blob),300);},...args);};});
 const resizedCapture=page.evaluate(async()=>{try{await window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'});return null;}catch(e){return e.message;}});
 await page.waitForFunction(()=>window.__lookEncodingEntered);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(560,900));
 r.lookResizeRefusal=await resizedCapture;assert(r.lookResizeRefusal?.toLowerCase().includes('resize'));assert.equal(await time(),lookClockBefore);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));
 r.checks.push('Native Look encoding failure and resize during A encode reject cleanly with unchanged simulation time');
 const dimensions=()=>page.evaluate(()=>{const c=document.querySelector('canvas.flame-canvas');return {buffer:[c.width,c.height],css:[c.clientWidth,c.clientHeight],viewport:[innerWidth,innerHeight]};});
 const settle=()=>page.evaluate(()=>new Promise(resolve=>{let frames=0;const tick=()=>{if(++frames===5)resolve();else requestAnimationFrame(tick);};requestAnimationFrame(tick);}));
 r.stationary=process.argv.includes('--stationary');r.resizePairs=[];
 const count=process.argv.includes('--repetitions')?Number(process.argv[process.argv.indexOf('--repetitions')+1]):10;assert(Number.isInteger(count)&&count>0&&count<=100);
 for(let i=0;i<count;i++)for(const timing of ['immediate','five-frames']){
  if(!process.argv.includes('--stationary')){
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(560,900));await show();await close();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));await show();await close();
  }
  if(timing==='five-frames')await settle();
  const before=await dimensions();let pair=null,error=null;
  try{pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));}catch(e){error=e.message;}
  const after=await dimensions();r.resizePairs.push({repetition:i,timing,before,after,pair,error});
  console.log(JSON.stringify({repetition:i,timing,identical:pair?.pixels.identical,maxAbs:pair?.pixels.maxAbs,meanAbs:pair?.pixels.meanAbs,error}));
 }
 r.sameLookMismatches=r.resizePairs.filter(x=>x.pair&&!x.pair.pixels.identical).length;
 r.captureRefusals=r.resizePairs.filter(x=>x.error).length;
 const successes=r.resizePairs.filter(x=>x.pair);
 for(const timing of ['immediate','five-frames'])assert(successes.filter(x=>x.timing===timing).length>=5, `Too few successful ${timing} captures`);
 assert(r.resizePairs.filter(x=>x.error).every(x=>x.error.toLowerCase().includes('resize')),'unexpected capture refusal');
 // Same still after the Look errors and repeated pairs proves restoration of
 // camera and rendered live look on the original scene state.
 await page.evaluate(options=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill(options),t.TAKE_CAPTURE_OPTIONS);
 const afterLook=await downloads(4);assert.deepEqual(utilsBundle.PNG.sync.read(await readFile(afterLook[3].path)).data,utilsBundle.PNG.sync.read(await readFile(join(out,'received/b.png'))).data);
 r.checks.push('Live B still remains pixel exact after Look failure, resize and repeated captures');
 const pausedClock=await time();await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false}));
 await page.waitForFunction(before=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>before+.2,pausedClock,{timeout:10000});
 await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
 r.lookLoopResumed=true;r.successfulLookPairs=successes.length;
 r.environment=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth());assert.equal(r.environment.adapter.isFallback,false);assert.equal(r.environment.deviceLost,false);r.attestation=await finishCampaignBuildVerification(root,page,build);assert.equal(scriptSha256,sha(await readFile(join(root,'scripts/run-look-resize-aa-diagnostic-electron.mjs'))));assert.deepEqual(r.errors,[]);r.result=r.sameLookMismatches===0?'PASS':'FAIL';if(r.result==='FAIL')r.failure=`${r.sameLookMismatches} same-look pixel mismatches in ${r.resizePairs.length} resize pairs`;
}catch(error){r.result='FAIL';r.failure=error.stack||error.message;if(app){const page=await app.firstWindow();r.diagnostic=await page.evaluate(()=>({body:document.body.innerText.slice(0,8000),health:window.__FLAME_LAB_TEST_API__?.getRuntimeHealth()})).catch(()=>null);const encoded=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')).catch(()=>null);if(encoded)await writeFile(join(out,'failure.png'),Buffer.from(encoded,'base64'));}}
finally{await app?.close();await rm(userData,{recursive:true,force:true});r.completedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');}
console.log(JSON.stringify({result:r.result,out,failure:r.failure}));if(r.result!=='PASS')process.exitCode=1;
