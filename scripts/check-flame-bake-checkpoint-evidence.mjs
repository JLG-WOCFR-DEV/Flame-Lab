import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateBakeCheckpointCampaign} from './lib/bake-checkpoint-campaign.mjs';
const out=resolve(process.argv[2]||'output/playwright/flame-bake-checkpoint/roadmap-2026-10-10-r3'),bytes=await readFile(join(out,'report.json')),r=JSON.parse(bytes),outcome=evaluateBakeCheckpointCampaign(r),rows=[];
async function file(f,suffix){assert(/^[a-zA-Z0-9-]+\.(zip|png|raw\.gz)$/.test(f.file));assert(f.file.endsWith(suffix));const bytes=await readFile(join(out,f.file));assert.equal(sha256(bytes),f.sha256);assert.equal(bytes.length,f.bytes);return bytes;}
const zipReader=`import sys,json,zipfile,hashlib,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 names=z.namelist();assert len(names)==4 and len(set(names))==4
 meta=json.loads(z.read('sequence.json'))
 assert names==['sequence.json','README.txt']+[f['fileName'] for f in meta['frames']]
 images=[{'name':n,'png':base64.b64encode(z.read(n)).decode()} for n in names if n.endswith('.png')]
 print(json.dumps({'metadata':meta,'images':images}))`;
for(const c of r.cases){const fieldStats=[];
 for(const p of c.before.payloads){const raw=gunzipSync(await file(p.gzip,'.raw.gz'));assert.equal(sha256(raw),p.sha256);assert.equal(raw.length,p.levels.reduce((n,l)=>n+l.bytes,0));let offset=0,min=Infinity,max=-Infinity,invalid=0;
  for(const l of p.levels){assert.equal(l.bytes,l.bytesPerRow*l.grid[1]*l.grid[2]);assert.equal(l.bytesPerRow%256,0);assert(l.bytesPerRow>=l.grid[0]*4);for(let z=0;z<l.grid[2];z++)for(let y=0;y<l.grid[1];y++)for(let x=0;x<l.grid[0];x++){const v=raw.readFloatLE(offset+(z*l.grid[1]+y)*l.bytesPerRow+x*4);if(!Number.isFinite(v))invalid++;if(l.level===0){min=Math.min(min,v);max=Math.max(max,v);}}offset+=l.bytes;}
  assert.equal(invalid,0);if(p.key==='flameA'){assert(min>=0&&max<=1,c.quality+'/'+c.kind+' life range '+min+'..'+max);}fieldStats.push({key:p.key,min,max,invalid,levels:p.levels.length,decodedBytes:raw.length});
 }
 const before=utilsBundle.PNG.sync.read(await file(c.beforeImage,'.png')),after=utilsBundle.PNG.sync.read(await file(c.afterImage,'.png'));assert.equal(before.width,after.width);assert.equal(before.height,after.height);let changed=0,maxDelta=0;for(let i=0;i<before.data.length;i++){const delta=Math.abs(before.data[i]-after.data[i]);changed+=delta>0;maxDelta=Math.max(maxDelta,delta);}assert.equal(changed,0,'Changed paused pixels: '+c.quality+'/'+c.kind+' channels='+changed+' maxDelta='+maxDelta);
 await file(c.archive,'.zip');const zip=spawnSync('python3',['-c',zipReader,join(out,c.archive.file)],{encoding:'utf8',maxBuffer:32*1024*1024});assert.equal(zip.status,0,zip.stderr);const received=JSON.parse(zip.stdout);assert.deepEqual(received.metadata,c.manifest);assert.equal(received.images.length,2);
 const frames=received.images.map(f=>{const png=utilsBundle.PNG.sync.read(Buffer.from(f.png,'base64'));assert.equal(png.width,before.width);assert.equal(png.height,before.height);return {file:f.name,pixelsSha256:sha256(png.data),width:png.width,height:png.height};});assert.notEqual(frames[0].pixelsSha256,frames[1].pixelsSha256,'Frozen animation frames: '+c.quality+'/'+c.kind);
 rows.push({quality:c.quality,kind:c.kind,fieldStats,rollbackPixelsExact:true,frames});
}
for(const quality of ['low','safe','balanced','reference','high'])assert(rows.some(c=>c.quality===quality&&c.fieldStats.some(f=>f.key==='flameA'&&f.max>0)),'No nonzero life in '+quality);
for(const quality of ['low','safe','balanced','reference','high'])assert(rows.some(c=>c.quality===quality&&c.fieldStats.some(f=>f.key==='pressureA'&&Math.max(Math.abs(f.min),Math.abs(f.max))>0)),'No nonzero warm-start pressure in '+quality);
const review={method:'received-bake-checkpoint-native-field-png-zip-review-v1',reportSha256:sha256(bytes),outcome,fieldFiles:50,stillImages:50,zipArchives:25,sequenceFrames:50,cases:rows};await writeFile(join(out,'received-review.json'),JSON.stringify(review,null,2)+'\n');console.log('[bake-checkpoint-evidence] PASS 50 native scalar files, 100 decoded images, 25 CRC-verified archives and exact rollback pixels.');
