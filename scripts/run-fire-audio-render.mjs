import assert from 'node:assert/strict';import{mkdir,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{chromium}from'playwright';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/4.7/render');await mkdir(out,{recursive:true});const report={method:'real-offline-audio-context-v1',errors:[],cases:[]};let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});const page=await browser.newPage();page.on('pageerror',e=>report.errors.push(e.message));await page.goto('http://127.0.0.1:5199/scripts/fixtures/fire-audio.html');
 for(const [name,activity]of[['silence',{fire:0,jet:0}],['small-fire',{fire:1,jet:0}],['large-fire',{fire:8,jet:0}],['jet',{fire:0,jet:1}],['mixed',{fire:8,jet:1}]]){
  const result=await page.evaluate(async activity=>{
   const {FireAudioPlayer}=await import('/src/audio/fireAudio.ts'),ctx=new OfflineAudioContext(1,96000,48000);let state=32,starts=0,peakPops=0;
   const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
   const facade=new Proxy(ctx,{get(target,key){if(key==='state')return'running';if(key==='resume'||key==='close')return()=>Promise.resolve();const value=target[key];if(key==='createBufferSource')return()=>{const node=value.call(target),start=node.start.bind(node);node.start=(...args)=>{starts++;start(...args);};return node;};return typeof value==='function'?value.bind(target):value;}});
   const player=new FireAudioPlayer(()=>{},()=>facade,random);player.setAllowed(true);await player.activate();player.update(activity);
   const stops=[];for(let i=1;i<20;i++)stops.push(ctx.suspend(i/10));const rendering=ctx.startRendering();for(const stop of stops){await stop;player.update(activity);peakPops=Math.max(peakPops,player.pops.size);await ctx.resume();}
   const buffer=await rendering,data=buffer.getChannelData(0);let peak=0,square=0,finite=true;for(const value of data){peak=Math.max(peak,Math.abs(value));square+=value*value;finite&&=Number.isFinite(value);}
   const wav=new ArrayBuffer(44+data.length*2),v=new DataView(wav),str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};str(0,'RIFF');v.setUint32(4,wav.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,48000,true);v.setUint32(28,96000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,data.length*2,true);for(let i=0;i<data.length;i++)v.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,data[i]))*32767),true);
   let binary='';for(const byte of new Uint8Array(wav))binary+=String.fromCharCode(byte);player.dispose();return{peak,rms:Math.sqrt(square/data.length),finite,frames:data.length,sampleRate:buffer.sampleRate,starts,peakPops,wav:btoa(binary)};
  },activity);
  const bytes=Buffer.from(result.wav,'base64');delete result.wav;await writeFile(join(out,name+'.wav'),bytes);assert(result.finite&&result.peak<.95&&result.peakPops<=8);assert.equal(result.frames,96000);if(name==='silence')assert.equal(result.peak,0);else assert(result.rms>1e-4);report.cases.push({name,activity,...result,file:name+'.wav',bytes:bytes.length});
 }
 const low=report.cases[1],high=report.cases[2];assert(high.rms>low.rms*1.2);assert(high.starts>low.starts*2,'Crackle density must track total envelope activity');assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;}finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify({result:report.result,cases:report.cases,failure:report.failure}));
