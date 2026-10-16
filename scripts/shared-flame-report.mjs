import assert from 'node:assert/strict';
const hash=/^[a-f0-9]{64}$/;
const kinds=['torch','jet','nappe','bois','piece'],qualities=['low','safe','balanced','high','reference'];
export function validateSharedFlameReport(report,{fullMatrix=true}={}){
 assert.equal(report.method,'shared-renderer-configuration-integration-campaign-v1');assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert(hash.test(report.sourceBefore.value));assert.equal(report.sourceBefore.value,report.sourceAfter.value);assert.equal(report.sourceBefore.runtime.value,report.sourceAfter.runtime.value);
 const keys=new Set();for(const c of report.cases){assert(kinds.includes(c.kind)&&qualities.includes(c.quality));const key=c.kind+':'+c.quality;assert(!keys.has(key));keys.add(key);assert.deepEqual(c.before,c.after);assert.equal(c.environment.adapterIsFallback,false);
  for(const cold of [c.cold,c.restarted]){assert.equal(cold.time,0);assert(cold.dyeZero&&cold.velocityZero&&!cold.flameReady&&cold.renderer&&cold.device);assert.equal(Object.keys(cold.transients).length,5);for(const t of Object.values(cold.transients)){assert(t.zero&&hash.test(t.sha256)&&t.bytes>0);}}
  assert(Math.abs(c.fields.time-2)<1e-10);assert(!c.fields.dyeZero);assert(hash.test(c.fields.dye)&&hash.test(c.fields.velocity));assert.equal(c.fields.dye,c.replayFields.dye);assert.equal(c.fields.velocity,c.replayFields.velocity);assert.deepEqual(c.fields.transients,c.replayFields.transients);assert.equal(c.lifetime.texturesLive,0);assert.deepEqual(c.lifetime.doubleDestroy,[]);
  for(const receipt of [c.png,c.hostPng,c.bundle]){assert(hash.test(receipt.sha256)&&receipt.bytes>0);assert(!receipt.file.includes('/')&&!receipt.file.includes('..'));}
  const configuration=JSON.parse(c.configuration);assert.equal(configuration.schemaVersion,1);assert.equal(configuration.bundle.sha256,c.bundle.sha256);assert.equal(configuration.bundle.bytes,c.bundle.bytes);
 }
 if(fullMatrix){assert.equal(keys.size,25);for(const q of qualities)for(const k of kinds)assert(keys.has(k+':'+q));}
 for(const name of ['pre-aborted','unsupported schema','bundle SHA corruption','abort validated','abort initialized','abort restored','synchronous renderer lease','host animation loop survives'])assert(report.guards.some(g=>g.name===name));
 for(const g of report.guards.filter(g=>['pre-aborted','unsupported schema','bundle SHA corruption','abort validated'].includes(g.name)))assert.equal(g.noAllocation,true);
 const loop=report.guards.find(g=>g.name==='host animation loop survives');assert(loop.frames>0);assert.equal(loop.loopCalls,0);assert.equal(loop.rootRemovedBeforeFence,true);const r=report.lifecycle.rounds;assert.equal(r.length,3);for(const x of r){assert.equal(x.texturesLive,0);assert.deepEqual(x.doubleDestroy,[]);}assert.equal(r[1].buffersLive,r[2].buffersLive);assert.equal(report.lifecycle.stableAfterWarmup,true);assert.equal(report.lifecycle.driverMemoryMeasured,false);
 return {caseCount:keys.size,replayCount:keys.size,guardCount:report.guards.length,lifecycleRounds:r.length,driverMemoryMeasured:false};
}
