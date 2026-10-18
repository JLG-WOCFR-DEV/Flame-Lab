import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createStoredZip,createPngSequenceArchive,pngSequenceFrameName,MAX_PNG_SEQUENCE_BYTES} from '../src/volume/pngSequenceArchive.ts';
import {createDeterministicBakeSidecar,createDeterministicBakeFrames,sanitizeDeterministicBakeOptions,COVERAGE_PNG_ALPHA_METHOD} from '../src/volume/deterministicBake.ts';
const options=sanitizeDeterministicBakeOptions({frameCount:4,fps:24,startTime:.1,seed:42,output:'sequence'});
assert.equal(Object.hasOwn(options,'output'),false);
const sidecar=createDeterministicBakeSidecar({applicationVersion:'test',options,frameSize:[64,32],camera:{position:[1,2,3],quaternion:[0,0,0,1],fov:40},controlsFingerprint:'same',frames:createDeterministicBakeFrames(options,1/120),generatedAt:'2026-10-10T00:00:00Z'});
const frames=Array.from({length:4},(_,i)=>({fileName:pngSequenceFrameName(i),blob:new Blob(['frame-'+i])}));
const archive=await createPngSequenceArchive(sidecar,frames);
const coveredArchive=await createPngSequenceArchive({...sidecar,alphaMethod:COVERAGE_PNG_ALPHA_METHOD},frames);
assert.equal(coveredArchive.manifest.alphaMethod,COVERAGE_PNG_ALPHA_METHOD);
await assert.rejects(createPngSequenceArchive({...sidecar,alphaMethod:'unversioned'},frames),/alpha PNG inconnue/);
assert.equal(archive.manifest.method,'deterministic-png-alpha-sequence-zip-v1');assert.equal(archive.manifest.schemaVersion,1);
assert.deepEqual(archive.manifest.frames.map(f=>f.fileName),['frames/flame_0001.png','frames/flame_0002.png','frames/flame_0003.png','frames/flame_0004.png']);
assert.deepEqual(archive.manifest.frames.map(f=>f.simulationStep),[12,17,22,27]);assert.equal(archive.manifest.durationSeconds,4/24);
const dir=await mkdtemp(join(tmpdir(),'flame-png-sequence-unit-'));
try {
 const path=join(dir,'sequence.zip');await writeFile(path,new Uint8Array(await archive.blob.arrayBuffer()));
 const reader=spawnSync('python3',['-c',`import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 assert len(z.namelist())==6
 assert z.namelist()[0]=='sequence.json'
 m=json.loads(z.read('sequence.json'))
 assert m['schemaVersion']==1 and m['frameSize']==[64,32]
 for i,f in enumerate(m['frames']):
  assert z.read(f['fileName'])==('frame-'+str(i)).encode()
 assert all(i.compress_type==zipfile.ZIP_STORED for i in z.infolist())
 print('PASS independent Python zipfile reader')`,path],{encoding:'utf8'});
 assert.equal(reader.status,0,reader.stderr);console.log(reader.stdout.trim());
 const bytes=new Uint8Array(await archive.blob.arrayBuffer()),view=new DataView(bytes.buffer),nameLength=view.getUint16(26,true);bytes[30+nameLength]^=1;
 const corrupt=join(dir,'corrupt.zip');await writeFile(corrupt,bytes);
 const rejection=spawnSync('python3',['-c',`import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip()=='sequence.json'
 print('PASS corrupted CRC rejected')`,corrupt],{encoding:'utf8'});assert.equal(rejection.status,0,rejection.stderr);console.log(rejection.stdout.trim());
} finally {await rm(dir,{recursive:true,force:true});}
for(const fileName of ['../escape.png','/absolute.png','frames/../x.png','frames//x.png','C:/x.png','x'.repeat(241)])await assert.rejects(createStoredZip([{fileName,blob:new Blob(['x'])}]),/invalide/);
await assert.rejects(createStoredZip([frames[0],frames[0]]),/dupliqué/);
await assert.rejects(createStoredZip([{fileName:'oversize.png',blob:{size:MAX_PNG_SEQUENCE_BYTES}}]),/256 Mio/);
await assert.rejects(createPngSequenceArchive(sidecar,frames.slice(0,2)),/incomplète/);
assert.throws(()=>pngSequenceFrameName(256),/invalide/);
const controller=new AbortController();controller.abort();await assert.rejects(createStoredZip(frames,controller.signal),error=>error.name==='AbortError');
const during=new AbortController();const payload=new Blob([new Uint8Array(3*1024*1024)]);const pending=createStoredZip([{fileName:'large.png',blob:payload}],during.signal);setTimeout(()=>during.abort(),0);await assert.rejects(pending,error=>error.name==='AbortError');
console.log('[png-sequence] PASS: independent ZIP reader, CRC corruption, numbering/timing, byte/name/count bounds and cancellation; no GPU claim.');
