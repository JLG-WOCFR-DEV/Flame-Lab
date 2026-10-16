import assert from 'node:assert/strict';
import {clipDurationMs,startViewportClip,viewportClipMimeType} from '../src/viewport/viewportClip.ts';
assert.equal(clipDurationMs(undefined),5000);assert.equal(clipDurationMs(NaN),5000);
assert.equal(clipDurationMs(99999),10000);assert.equal(clipDurationMs(-1),250);
const original=globalThis.MediaRecorder;
class Track extends EventTarget {state='live';stops=0;stop(){this.state='ended';this.stops++;}}
let behavior='success',latest,tracks;
class Recorder {
 static isTypeSupported(type){return type==='video/webm;codecs=vp8';}
 state='inactive';mimeType='video/webm;codecs=vp8';
 constructor(){if(behavior==='constructor')throw Error('constructor failed');latest=this;}
 start(){if(behavior==='start')throw Error('start failed');this.state='recording';}
 stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable?.({data:new Blob(behavior==='empty'?[]:['frame'])});this.onstop?.();});}
}
const canvas={captureStream(fps){assert.equal(fps,30);tracks=[new Track(),new Track()];return {getTracks:()=>tracks};}};
try {
 delete globalThis.MediaRecorder;assert.equal(viewportClipMimeType(),null);
 await assert.rejects(startViewportClip({captureStream(){throw Error('must not allocate');}}).finished,/indisponible/);
 globalThis.MediaRecorder=Recorder;
 for(const failure of ['constructor','start']){behavior=failure;await assert.rejects(startViewportClip(canvas).finished,new RegExp(failure));assert(tracks.every(t=>t.stops===1));}
 behavior='success';let clip=startViewportClip(canvas);clip.stop();const result=await clip.finished;assert.equal(await result.blob.text(),'frame');assert(tracks.every(t=>t.stops===1));clip.cancel();clip.stop();assert(tracks.every(t=>t.stops===1));
 clip=startViewportClip(canvas);clip.cancel();await assert.rejects(clip.finished,{name:'AbortError'});assert(tracks.every(t=>t.stops===1));
 clip=startViewportClip(canvas);tracks[0].dispatchEvent(new Event('ended'));await assert.rejects(clip.finished,{name:'AbortError'});assert(tracks.every(t=>t.stops===1));
 clip=startViewportClip(canvas);latest.onerror();await assert.rejects(clip.finished,/pas pu/);assert(tracks.every(t=>t.stops===1));
 clip=startViewportClip(canvas);latest.ondataavailable({data:new Blob([new Uint8Array(21*1024*1024)])});await assert.rejects(clip.finished,/20 Mio/);assert(tracks.every(t=>t.stops===1));
 behavior='empty';clip=startViewportClip(canvas);clip.stop();await assert.rejects(clip.finished,/aucune image/);assert(tracks.every(t=>t.stops===1));
 behavior='success';clip=startViewportClip(canvas,250);await clip.finished;assert.equal(latest.state,'inactive');assert(tracks.every(t=>t.stops===1));
} finally {if(original===undefined)delete globalThis.MediaRecorder;else globalThis.MediaRecorder=original;}
console.log('[viewport-clip] PASS: explicit 30 fps stream, deadlines, constructor/start/error/cancel/empty/size failures release tracks once. Browser encoding remains native-only.');
