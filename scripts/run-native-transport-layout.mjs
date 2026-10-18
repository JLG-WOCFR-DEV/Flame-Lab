import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=resolve('artifacts/native-option-motion-2026-10-13/transport-layout-r2');
await mkdir(out);const protocol=await Promise.all(['scripts/run-native-transport-layout.mjs','scripts/lib/native-source-session.mjs'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const r={method:'native-stable-transport-label-layout-v1',buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,cases:[],errors:[],performanceBaseline:false};
for(const quality of ['safe','balanced']){
 const userData=await mkdtemp(join(tmpdir(),'flame-transport-layout-'));let app;const c={quality,widths:[]};r.cases.push(c);
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.on('pageerror',e=>r.errors.push(e.message));
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));
  const s=await prepareNativeSourceSession(page,quality,'torche');await verifyRendererForCampaign(page,build);c.source=s.source;
  for(const width of [840,960,1280,1600]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,900),width);
   const w={width,states:[]};c.widths.push(w);
   for(const [label,patch] of [['paused-on',{paused:true,emissionEnabled:true}],['playing-on',{paused:false,emissionEnabled:true}],['playing-off',{paused:false,emissionEnabled:false}],['paused-off',{paused:true,emissionEnabled:false}]]){
    await s.patch(patch);await page.waitForTimeout(650);
    const state=await page.evaluate(()=>{
     const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}};
     const canvas=document.querySelector('canvas.flame-canvas'),header=document.querySelector('.workbench-app-bar');
     const play=header.querySelector('.workbench-app-bar__action[aria-keyshortcuts="Space"]'),emission=header.querySelector('.workbench-app-bar__action[data-tone]:not([aria-keyshortcuts="Space"])');
     return{window:[innerWidth,innerHeight],canvas:[canvas.width,canvas.height,canvas.clientWidth,canvas.clientHeight],viewport:rect(canvas),header:rect(header),
      buttons:{playback:{text:play.textContent,rect:rect(play)},emission:{text:emission.textContent,rect:rect(emission)}}};
    });
    const file=quality+'-'+width+'-'+label+'.png';const data=await page.screenshot({path:join(out,file)});
    w.states.push({label,patch,...state,image:{file,bytes:data.length,sha256:sha256(data)}});
    assert.deepEqual(state.window,[width,900]);
    if(w.states.length>1){const a=w.states[0];for(const key of ['canvas','viewport','header'])assert.deepEqual(state[key],a[key],quality+' '+width+' '+label+' '+key);
     for(const key of ['playback','emission'])assert.deepEqual(state.buttons[key].rect,a.buttons[key].rect,quality+' '+width+' '+label+' '+key);}
   }
   console.log('[native-transport-layout]',quality,width,w.states[0].canvas,'PASS');
  }
  c.attestation=await finishCampaignBuildVerification(root,page,build);c.status='pass';
 }catch(e){c.status='fail';c.failure=e.stack||e.message;r.errors.push(c.failure)}finally{await app?.close();await rm(userData,{recursive:true,force:true})}
 if(r.errors.length)break;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
r.status=r.errors.length?'fail':'pass-scoped';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');console.log('[native-transport-layout]',r.status,r.errors);if(r.errors.length)process.exitCode=1;
