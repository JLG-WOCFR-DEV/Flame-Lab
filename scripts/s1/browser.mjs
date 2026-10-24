import {instrument} from './instrument.mjs';
const canvas=document.querySelector('canvas'), status=document.querySelector('#status');
window.__S1_ERRORS__=[];
addEventListener('error',e=>window.__S1_ERRORS__.push(String(e.error??e.message)));
addEventListener('unhandledrejection',e=>window.__S1_ERRORS__.push(String(e.reason)));
const engine=new URLSearchParams(location.search).get('engine')??'wasm';
const nonceText=new URLSearchParams(location.search).get('nonce');
const trace=instrument(nonceText===null?null:Number(nonceText));
const loaded=performance.now();
try {
  let bench;
  if(engine==='tsl'){const start=performance.now(),mod=await import('./tsl.mjs');trace.mark('import',start);bench=await mod.create(canvas);}
  else {
    const moduleUrl='/artifacts/refonte/C38/target/wasm-pkg/flame_wasm.js';let start=performance.now();const mod=await import(/* @vite-ignore */ moduleUrl);trace.mark('import',start);start=performance.now();await mod.default();trace.mark('wasmInstantiation',start);
    const wasm=await mod.create(canvas);
    bench={startupMs:wasm.startup_ms(),info:{wgpu:'30.0.1'},frame:(...a)=>wasm.frame(...a),reset:()=>wasm.reset(),finish:()=>wasm.finish(),timestamps:async n=>JSON.parse(await wasm.timestamps(n)),restore:(b,n)=>wasm.restore_scalars(b,n),dispose:()=>wasm.dispose()};
  }
  const readyMs=performance.now()-loaded;trace.complete();
  const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  window.__S1__={
    engine,startupMs:bench.startupMs,readyMs,info:bench.info,instrumentation:()=>trace.snapshot(),
    async campaign(warmup=120,frames=600){
      bench.reset();let hidden=0;const intervals=[];let last;
      for(let i=0;i<warmup+frames;i++){
        const t=await raf();if(document.hidden)hidden++;if(i>=warmup && last!==undefined)intervals.push(t-last);last=t;
        bench.frame(i<warmup?-1:i-warmup,true,false);
      }
      const data=await bench.timestamps(frames);return {schema:1,engine,warmup,frames,hidden,intervals,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,startupMs:bench.startupMs,readyMs,info:bench.info,...data};
    },
    async image(seconds=8){bench.reset();for(let i=0;i<Math.round(seconds*60);i++){await raf();bench.frame(-1,true,false);}bench.frame(-1,false,true);await bench.finish();status.hidden=true;return canvas.toDataURL('image/png');},
    async advance(from,to){if(from===0)bench.reset();for(let i=Math.round(from*60);i<Math.round(to*60);i++){await raf();bench.frame(-1,true,false);}bench.frame(-1,false,true);await bench.finish();status.hidden=true;return canvas.toDataURL('image/png');},
    async field(){const bytes=await bench.field();let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(binary);},
    async restore(base64,seconds=8){const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));bench.restore(bytes,Math.round(seconds*60));bench.frame(-1,false,true);await bench.finish();status.hidden=true;return canvas.toDataURL('image/png');},
    dispose(){bench.dispose();bench.dispose();},
  };
  status.textContent=`S1 ${engine} · Bois M · prêt`;
}catch(e){status.textContent=String(e);window.__S1_ERRORS__.push(String(e.stack??e));}
