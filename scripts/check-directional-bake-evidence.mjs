import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateDirectionalBakeCampaign} from './lib/directional-bake-campaign.mjs';
const out=resolve(process.argv[2]),scope=process.argv[3]??'full',bytes=await readFile(join(out,'report.json')),r=JSON.parse(bytes),outcome=evaluateDirectionalBakeCampaign(r,scope),rows=[];
async function file(f,suffix){assert(/^[a-zA-Z0-9-]+\.(zip|png|raw\.gz)$/.test(f.file));assert(f.file.endsWith(suffix));const data=await readFile(join(out,f.file));assert.equal(sha256(data),f.sha256);assert.equal(data.length,f.bytes);return data;}
const zipReader=`import sys,json,zipfile,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 meta=json.loads(z.read('sequence.json'));names=z.namelist()
 assert names==['sequence.json','README.txt']+[f['fileName'] for f in meta['frames']]
 assert len(set(names))==len(names)
 print(json.dumps({'metadata':meta,'images':[{'name':n,'png':base64.b64encode(z.read(n)).decode()} for n in names if n.endswith('.png')]}))`;
for(const c of r.cases){const fieldStats=[];
 for(const p of c.before.payloads){const raw=gunzipSync(await file(p.gzip,'.raw.gz'));assert.equal(sha256(raw),p.sha256);assert.equal(raw.length,p.levels.reduce((n,l)=>n+l.bytes,0));let offset=0,min=Infinity,max=-Infinity,invalid=0;
  for(const l of p.levels){assert.equal(l.bytes,l.bytesPerRow*l.grid[1]*l.grid[2]);assert.equal(l.bytesPerRow%256,0);for(let z=0;z<l.grid[2];z++)for(let y=0;y<l.grid[1];y++)for(let x=0;x<l.grid[0];x++){const v=raw.readFloatLE(offset+(z*l.grid[1]+y)*l.bytesPerRow+x*4);if(!Number.isFinite(v))invalid++;if(l.level===0){min=Math.min(min,v);max=Math.max(max,v)}}offset+=l.bytes;}
  assert.equal(invalid,0);if(p.key==='flameA'){assert(min>=0&&max<=1);if(c.kind==='blown-smoke')assert.equal(max,0);else assert(max>0,'Hot source has no transported life')}else assert(Math.max(Math.abs(min),Math.abs(max))>0,'Pressure checkpoint is vacuous');fieldStats.push({key:p.key,min,max,invalid,levels:p.levels.length,decodedBytes:raw.length});
 }
 const before=utilsBundle.PNG.sync.read(await file(c.beforeImage,'.png')),after=utilsBundle.PNG.sync.read(await file(c.afterImage,'.png'));assert.deepEqual([before.width,before.height],[after.width,after.height]);assert.deepEqual(before.data,after.data,'Paused pixels changed for '+c.quality+'/'+c.kind);
 await file(c.archive,'.zip');const zip=spawnSync('python3',['-c',zipReader,join(out,c.archive.file)],{encoding:'utf8',maxBuffer:64*1024*1024});assert.equal(zip.status,0,zip.stderr);const received=JSON.parse(zip.stdout);assert.deepEqual(received.metadata,c.manifest);
 const frames=received.images.map(f=>{const png=utilsBundle.PNG.sync.read(Buffer.from(f.png,'base64'));assert.deepEqual([png.width,png.height],c.manifest.frameSize);let partial=0,transparent=0,nonzero=0;for(let i=3;i<png.data.length;i+=4){if(png.data[i]===0)transparent++;else{nonzero++;if(png.data[i]<255)partial++;}}assert(nonzero>0&&partial>0&&transparent>0,'Missing straight alpha');return {file:f.name,pixelsSha256:sha256(png.data),width:png.width,height:png.height,partial,transparent,nonzero};});assert(new Set(frames.map(f=>f.pixelsSha256)).size>1,'Frozen frames');rows.push({quality:c.quality,recipe:c.kind,fieldStats,rollbackPixelsExact:true,frames});
}
// Guard the verdict separately from the received byte/CRC checks above.
const corruptions=[v=>v.errors.push('device lost'),v=>v.sourceAfter.value='0'.repeat(64),v=>v.cases.pop(),v=>v.cases[0].futureAfterBake.fields.velocityA='0'.repeat(64),v=>v.cases[0].sourceProvenance.document.simulationTime=.2,v=>v.cases[0].sourceProvenance.document.emitters[0].settings.directionalSource.method='future',v=>v.cases[0].actualCaptureTimes[0]+=.01,v=>v.cases[0].simulationReadCallsDuringBake=1,v=>v.cases[0].cases[0].receipt.released=false,v=>v.cleanup[0].checkpointReleased=false];
for(const corrupt of corruptions){const bad=structuredClone(r);corrupt(bad);assert.throws(()=>evaluateDirectionalBakeCampaign(bad,scope));}
const review={method:'received-directional-source-checkpoint-field-png-zip-review-v1',reportSha256:sha256(bytes),outcome,corruptionGuards:corruptions.length,cases:rows};await writeFile(join(out,'received-review.json'),JSON.stringify(review,null,2)+'\n');console.log('[directional-bake-evidence] PASS',JSON.stringify(outcome));
