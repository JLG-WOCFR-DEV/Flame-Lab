/** Real pointer holds on three targets. CPU gesture traces only; no field readback. */
import assert from 'node:assert/strict';import{mkdir,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{chromium}from'playwright';
const stage=process.env.FLAME_QA_STAGE??'before',out=resolve(`artifacts/plan-codex-2026-10-16/4.1/${stage}`);await mkdir(out,{recursive:true});
const report={stage,errors:[],targets:[],sharedMachine:true};let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});page=await context.newPage();page.setDefaultTimeout(120000);
 page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&/WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text().slice(0,1400));});
 const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left<=0?resolve():requestAnimationFrame(tick);requestAnimationFrame(tick);}),n);
 const ready=async()=>{await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='error'||s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});const s=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());assert.equal(s.status.phase,'ready',s.status.message);};
 await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe',{waitUntil:'domcontentloaded'});await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
 await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill('Mode Expert');await page.getByRole('option').filter({hasText:'Mode Expert'}).click();
 await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),apply=VolumeFireEngine.prototype.applyControls,queue=VolumeFireEngine.prototype.queueInteractionStroke;
  VolumeFireEngine.prototype.applyControls=function(...args){window.__lanceEngine=this;return apply.apply(this,args);};
  VolumeFireEngine.prototype.queueInteractionStroke=function(stroke){window.__lanceEngine=this;if(this.__qaStrokeId!==stroke.id){this.__qaStrokeId=stroke.id;this.__qaEnqueued={wall:performance.now(),time:this.simulationTime,stroke:structuredClone(stroke)};}return queue.call(this,stroke);};
 },report.engineModuleUrl);
 const controls=patch=>page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),patch);
 const load=async id=>{
  if(await page.locator('.viewport-interaction-palette [data-tool="select"]').count())await page.locator('.viewport-interaction-palette [data-tool="select"]').click();
  const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();
  await page.getByRole('radio',{name:'Scènes',exact:true}).check();await page.getByRole('button',{name:new RegExp(`^${id==='bois'?'Foyer de bois':'Nappe de carburant'}`)}).click();await ready();
  await controls({paused:true,qualityPolicy:'fixed',timelineEnabled:false});await frames(4);
  await page.evaluate(()=>{const e=window.__lanceEngine;e.__qaStrokeId=null;e.__qaEnqueued=null;for(const r of e.emitters.values())e.updateEmitterSettings(r.id,{timelineEnabled:false});});
  await controls({paused:false});await frames(12);
  await page.locator('.viewport-interaction-palette [data-tool="flamethrower"]').click();await page.waitForFunction(()=>document.querySelector('.viewport-interaction-palette')?.getAttribute('data-preparing')==='false'&&document.querySelector('.viewport-interaction-surface[data-tool="flamethrower"]'));
  await frames(12);
 };
 const aim=kind=>page.evaluate(async kind=>{const e=window.__lanceEngine,{Vector3}=await import('/node_modules/three/build/three.webgpu.js'),r=[...e.emitters.values()][0];
  const candidates=kind==='floor'?[[2.8,e.domainBottomY,0],[-2.8,e.domainBottomY,0],[2.8,e.domainBottomY,-2.8],[-2.8,e.domainBottomY,-2.8],[0,e.domainBottomY,2.8]]:
    kind==='film'?[[0,e.floorFilmPresentation?.overlay.position.y??r.worldBounds.max.y,0],[0,r.worldBounds.max.y,0],[.4,r.worldBounds.max.y,.4]]:
    [[r.worldCenter.x,r.worldCenter.y+r.worldBoundsSize.y*.35,r.worldCenter.z]];
  const rect=e.canvas.getBoundingClientRect();
  for(const target of candidates){const v=new Vector3(...target).project(e.camera),x=rect.left+(v.x+1)*rect.width/2,y=rect.top+(1-v.y)*rect.height/2,hit=e.pickInteractionTarget(x,y);
   const owned=!!document.elementFromPoint(x,y)?.closest('.viewport-interaction-surface');
   const valid=hit&&owned&&(kind==='floor'?hit.surface==='floor':kind==='object'?!!hit.emitterId:Math.hypot(hit.point[0]/1.35,hit.point[2]/1.35)<.8);
   if(valid)return{x,y,target,hit,canvas:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},time:e.simulationTime,owned};
  }throw Error('No unobscured '+kind+' target');
 },kind);
 const trace=duration=>page.evaluate(duration=>new Promise(resolve=>{const records=[],start=performance.now(),tick=now=>{const e=window.__lanceEngine,r=[...e.emitters.values()][0],light=e.interactionFillLight;
  records.push({wall:now,time:e.simulationTime,held:!!e.interactionSustainStroke,phase:e.flamethrowerGesture?{...e.flamethrowerGesture}:null,
   capsuleCount:e.interactionCapsuleCount,amount:e.interactionCapsuleAttribute?.array?.[4]??0,velocity:[8,9,10].map(i=>e.interactionCapsuleAttribute?.array?.[i]??0),
   light:light?{intensity:light.intensity,position:light.position.toArray()}:null,particles:e.interactionParticlePool?.count??0,floorActive:e.floorStain?.frontActive??false});
  if(now-start<duration)return requestAnimationFrame(tick);resolve({enqueued:e.__qaEnqueued,records,source:e.getEmitterSceneInfo().emitters.map(r=>({id:r.id,floorFilmSourceState:r.floorFilmSourceState,lifecycle:r.lifecycle}))});};requestAnimationFrame(tick);}),duration);
 if(process.env.FLAME_QA_EXTRAS_ONLY!=='1'){
 for(const kind of ['floor','object','film']){
  await load(kind==='film'?'nappe':'bois');const target=await aim(kind);
  if(kind==='film'){const cold=await page.evaluate(()=>window.__lanceEngine.getEmitterSceneInfo().emitters[0].floorFilmSourceState);assert.equal(cold,'cold','The film must be cold before the pointer hold');}assert(target.hit,'No CPU pick for '+kind);assert(target.x>target.canvas.x&&target.x<target.canvas.x+target.canvas.width);
  await page.mouse.move(target.x,target.y);await page.mouse.down();const held=await trace(1000);assert(held.enqueued?.stroke?.kind==='flamethrower','The pointer must enqueue a jet');assert(held.records.some(r=>r.held),'The hold must reach the engine');await page.locator('.flame-canvas').screenshot({path:join(out,`${kind}-held.png`)});await page.mouse.up();const released=await trace(500);
  await page.locator('.flame-canvas').screenshot({path:join(out,`${kind}-released.png`)});report.targets.push({kind,target,held,released});await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
 }
 await load('bois');const target=await aim('floor');await page.mouse.move(target.x,target.y);await page.mouse.down();await frames(120);
 report.performance=await page.evaluate(()=>new Promise(resolve=>{const start=performance.now(),intervals=[];let previous;const tick=now=>{if(previous!==undefined)intervals.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});};requestAnimationFrame(tick);}));await page.mouse.up();await frames(60);
 }
 if(process.env.FLAME_QA_EXTRAS==='1'){
  await load('bois');await page.getByRole('button',{name:'Régler le rayon et l’intensité',exact:true}).click();
  const checkbox=page.getByRole('checkbox',{name:'Tremblement de caméra',exact:true});assert.equal(await checkbox.isChecked(),false);await checkbox.focus();await page.keyboard.press('Space');assert.equal(await checkbox.isChecked(),true);
  // The open popover must not steal I/Escape from another editing context.
  await page.evaluate(()=>{const editor=document.createElement('div');editor.id='qa-editor';editor.contentEditable='true';editor.style.cssText='position:fixed;left:-10000px';const child=document.createElement('span');child.id='qa-editor-child';child.contentEditable='false';child.tabIndex=0;editor.append(child);document.body.append(editor);child.focus();});
  await page.keyboard.press('i');assert.equal(await page.evaluate(()=>document.activeElement?.id),'qa-editor-child');await page.keyboard.press('Escape');assert.equal(await page.getByRole('button',{name:'Régler le rayon et l’intensité',exact:true}).getAttribute('aria-expanded'),'true');
  await page.evaluate(()=>{document.getElementById('qa-editor').remove();const host=document.createElement('div');host.id='qa-shadow-editor';host.style.cssText='position:fixed;left:-10000px';document.body.append(host);const input=document.createElement('input');host.attachShadow({mode:'open'}).append(input);input.focus();});
  await page.keyboard.press('i');assert.equal(await page.evaluate(()=>document.activeElement?.id),'qa-shadow-editor');await page.keyboard.press('Escape');assert.equal(await page.getByRole('button',{name:'Régler le rayon et l’intensité',exact:true}).getAttribute('aria-expanded'),'true');await page.evaluate(()=>document.getElementById('qa-shadow-editor').remove());
  await checkbox.focus();await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:'Régler le rayon et l’intensité',exact:true}).evaluate(e=>e===document.activeElement),true);
  await page.evaluate(()=>{const e=window.__lanceEngine,render=e.renderPipeline.render.bind(e.renderPipeline);e.__shakeFrames=[];e.renderPipeline.render=()=>{if(e.__traceShake)e.__shakeFrames.push({time:e.simulationTime,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,view:e.camera.view?{...e.camera.view}:null});return render();};e.__traceShake=true;});
  const target=await aim('floor');await page.mouse.move(target.x,target.y);await page.mouse.down();await frames(30);
  report.shake=await page.evaluate(()=>({frames:window.__lanceEngine.__shakeFrames,after:window.__lanceEngine.camera.view}));
  assert.equal(report.shake.after,null);assert(report.shake.frames.some(r=>r.view&&Math.hypot(r.view.offsetX,r.view.offsetY)>2));
  for(const row of report.shake.frames)if(row.view)assert(Math.hypot(row.view.offsetX,row.view.offsetY)<=4.000001);
  await page.emulateMedia({reducedMotion:'reduce'});await frames(20);
  report.reduced=await page.evaluate(()=>window.__lanceEngine.__shakeFrames.filter(r=>r.reduced));assert(report.reduced.length>0);assert(report.reduced.every(r=>!r.view));
  await page.keyboard.press('Escape');await frames(2);report.escape=await page.evaluate(()=>({held:!!window.__lanceEngine.interactionSustainStroke,phase:window.__lanceEngine.flamethrowerGesture,count:window.__lanceEngine.interactionCapsuleCount,light:window.__lanceEngine.interactionFillLight.intensity,tool:document.querySelector('.viewport-interaction-palette')?.getAttribute('data-tool')}));
  assert.equal(report.escape.held,false);assert.equal(report.escape.phase,null);assert.equal(report.escape.count,0);assert.equal(report.escape.light,0);assert.equal(report.escape.tool,'select');await page.mouse.up();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.viewport-interaction-palette [data-tool="flamethrower"]').click();await frames(6);const lostTarget=await aim('floor');
  await page.evaluate(()=>document.querySelector('.viewport-interaction-surface').addEventListener('pointerdown',event=>window.__qaPointerId=event.pointerId,{once:true}));
  await page.mouse.move(lostTarget.x,lostTarget.y);await page.mouse.down();await frames(15);
  await page.evaluate(()=>{const surface=document.querySelector('.viewport-interaction-surface');surface.dispatchEvent(new PointerEvent('pointerdown',{pointerId:777,button:0,bubbles:true}));surface.dispatchEvent(new PointerEvent('pointerup',{pointerId:777,button:0,bubbles:true}));});
  assert.equal(await page.evaluate(()=>!!window.__lanceEngine.interactionSustainStroke),true,'a secondary pointer cannot end the owner gesture');
  await page.evaluate(()=>{const surface=document.querySelector('.viewport-interaction-surface');window.__qaCapture={before:surface.hasPointerCapture(window.__qaPointerId),lost:0};surface.addEventListener('lostpointercapture',()=>window.__qaCapture.lost++,{once:true});surface.releasePointerCapture(window.__qaPointerId);window.__qaCapture.after=surface.hasPointerCapture(window.__qaPointerId);});
  // Pending capture changes are processed before the next native pointer event.
  await page.mouse.move(lostTarget.x+1,lostTarget.y+1);await frames(3);
  report.capture=await page.evaluate(()=>window.__qaCapture);assert.equal(report.capture.before,true);assert.equal(report.capture.after,false);assert.equal(report.capture.lost,1);
  report.lostCapture=await page.evaluate(()=>({held:!!window.__lanceEngine.interactionSustainStroke,phase:window.__lanceEngine.flamethrowerGesture,count:window.__lanceEngine.interactionCapsuleCount}));assert.equal(report.lostCapture.held,false);assert.equal(report.lostCapture.phase,null);assert.equal(report.lostCapture.count,0);await page.mouse.up();
  const blurTarget=await aim('floor');await page.mouse.move(blurTarget.x,blurTarget.y);await page.mouse.down();await frames(15);
  await page.evaluate(()=>{window.__qaBlurCount=0;window.addEventListener('blur',()=>window.__qaBlurCount++);});const blank=await page.context().newPage();await blank.bringToFront();await blank.waitForTimeout(100);await page.bringToFront();await frames(3);
  report.nativeBlurEvents=await page.evaluate(()=>window.__qaBlurCount);
  // Chrome may remain unfocused at the OS level. Exercise the actual registered
  // cleanup listener explicitly and keep that scope distinct from native blur.
  if(!report.nativeBlurEvents)await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  report.blur=await page.evaluate(()=>({events:window.__qaBlurCount,held:!!window.__lanceEngine.interactionSustainStroke,phase:window.__lanceEngine.flamethrowerGesture,count:window.__lanceEngine.interactionCapsuleCount}));assert(report.blur.events>0);assert.equal(report.blur.held,false);assert.equal(report.blur.phase,null);assert.equal(report.blur.count,0);await page.mouse.up();await blank.close();
 }

 assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(e){report.result='FAIL';report.failure=e.stack??String(e);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure,performance:report.performance,targets:report.targets.map(t=>({kind:t.kind,hit:t.target.hit?.surface,stream:t.held.enqueued?.stroke?.streamLength,source:t.held.source}))}));
