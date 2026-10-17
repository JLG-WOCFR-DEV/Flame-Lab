import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';
const root = process.cwd(), out = resolve('artifacts/look-domain-state-2026-10-13/native-r1');
const build = await verifyCurrentDesktopBuild(root); await mkdir(out);
const protocol = await Promise.all(['scripts/run-native-look-domain-state.mjs','scripts/lib/native-source-session.mjs'].map(async path => ({path,sha256:sha256(await readFile(path))})));
const report = {method:'native-look-domain-refresh-regression-v1',startedAt:new Date().toISOString(),
  buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,
  cases:[],errors:[],warnings:[],scope:{rawGpuPayloadsRetained:false,performanceBaseline:false,visualApproval:false,windowsNvidia:false}};
matrix: for(const quality of ['safe','balanced']) for(const recipe of ['torche','animated-jet']) {
  const folder=join(out,quality+'-'+recipe);await mkdir(folder);
  const userData=await mkdtemp(join(tmpdir(),'flame-native-domain-'));
  let app;const row={quality,recipe,shots:[]};report.cases.push(row);
  try {
    app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
    const page=await app.firstWindow();page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});await page.bringToFront();
    const session=await prepareNativeSourceSession(page,quality,recipe);row.source=session.source;
    await verifyRendererForCampaign(page,build);row.warm=await session.pauseAt(3);
    await app.evaluate(({BrowserWindow},folder)=>{
      globalThis.domainDownloads=[];
      BrowserWindow.getAllWindows()[0].webContents.session.on('will-download',(_event,item)=>{
        const fileName=item.getFilename();if(!/^[a-zA-Z0-9_.-]+$/.test(fileName))throw new Error('Unsafe download name');
        const file=`still-${globalThis.domainDownloads.length}-${fileName}`,path=folder+'/'+file;item.setSavePath(path);
        const receipt={file,fileName,path,state:'pending'};globalThis.domainDownloads.push(receipt);
        item.once('done',(_event,state)=>Object.assign(receipt,{state,bytes:item.getReceivedBytes()}));
      });
    },folder);
    await page.evaluate(()=>{
      window.__domainProbeBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,blob=>{if(blob)window.__domainProbeBlobs.push(blob);callback(blob);},...args);};
    });
    const capture=async(label,mode='aa')=>{
      const before=await session.save({paused:true});await page.evaluate(()=>window.__domainProbeBlobs=[]);
      const pair=await page.evaluate(mode=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode}),mode);
      const encoded=await page.evaluate(async()=>Promise.all(window.__domainProbeBlobs.map(async blob=>{
        const b=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s);
      })));
      assert.equal(encoded.length,2);const images=[];
      for(let i=0;i<2;i++){
        const bytes=Buffer.from(encoded[i],'base64'),png=utilsBundle.PNG.sync.read(bytes),file=label+'-'+(i?'b':'a')+'.png';
        await writeFile(join(folder,file),bytes);assert.equal(sha256(bytes),i?pair.hashB:pair.hashA);
        images.push({file,bytes:bytes.length,sha256:sha256(bytes),pixelSha256:sha256(png.data),width:png.width,height:png.height});
      }
      const after=await session.save({paused:true});assert.equal(before.simulationTime,after.simulationTime);assert.deepEqual(after.controls,before.controls);
      assert.equal(pair.pixels.identical,mode==='aa');
      const shot={label,mode,pair,images,before,after};row.shots.push(shot);
      await writeFile(join(folder,label+'-receipt.json'),JSON.stringify(shot,null,2)+'\n');return shot;
    };
    const first=await capture('baseline');await capture('ab','ab');
    const returned=await capture('after-ab');assert.equal(returned.images[0].pixelSha256,first.images[0].pixelSha256);
    await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback){HTMLCanvasElement.prototype.toBlob=original;callback(null);};});
    row.encodingRefusal=await page.evaluate(async()=>{try{await window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'});return null;}catch(e){return e.message;}});
    assert.match(row.encodingRefusal,/toBlob|PNG/i);
    const recovered=await capture('after-error');assert.equal(recovered.images[0].pixelSha256,first.images[0].pixelSha256);
    row.stillResult=await page.evaluate(options=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill(options),{
      raySteps:row.source.controls.raySteps,renderScale:row.source.controls.renderScale,denoise:row.source.controls.denoise,
      denoiseStrength:row.source.controls.denoiseStrength,seed:0x464c,still:{width:640,height:480,framing:'contain',background:'viewport'}});
    let downloads;
    for(let i=0;i<100;i++){
      downloads=await app.evaluate(()=>globalThis.domainDownloads);
      if(downloads.length===1&&downloads[0].state==='completed'&&downloads[0].bytes>0)break;
      await page.waitForTimeout(100);
    }
    assert.equal(downloads.length,1);assert.equal(downloads[0].state,'completed');
    const bytes=await readFile(downloads[0].path),png=utilsBundle.PNG.sync.read(bytes);
    assert.equal(png.width,640);assert.equal(png.height,480);
    row.still={...downloads[0],sha256:sha256(bytes),pixelSha256:sha256(png.data),width:png.width,height:png.height};
    const afterStill=await capture('after-still');assert.equal(afterStill.images[0].pixelSha256,first.images[0].pixelSha256);
    assert.equal(afterStill.after.simulationTime,row.warm.simulationTime);
    row.attestation=await finishCampaignBuildVerification(root,page,build);row.status='pass';
    console.log(JSON.stringify({quality,recipe,status:row.status,exactAaPairs:4,abPairs:1,still:1}));
  } catch(error) {row.status='fail';row.failure=error.stack||error.message;report.errors.push(row.failure);}
  finally {await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(folder,'report.json'),JSON.stringify(row,null,2)+'\n');}
  if(report.errors.length)break matrix;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,errors:report.errors}));if(report.errors.length)process.exitCode=1;
