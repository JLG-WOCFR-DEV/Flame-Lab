import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const base='artifacts/bounded-warp-engine-loop-2026-10-14', json=async p=>JSON.parse(await readFile(p)), receipts=[];
const reports={motion:await json(join(base,'motion-matrix-r1/report.json')),cost:await json(join(base,'cost-matrix-r1/report.json'))};
for(const [folder,reader] of [['motion-matrix-r1','scripts/review-bounded-warp-engine-loop.mjs'],['cost-matrix-r1','scripts/review-bounded-warp-engine-loop.mjs'],['video-matrix-r1','scripts/review-lifetime-warp-loop-videos.mjs']]){
 const path=join(base,folder,'review.json'), bytes=await readFile(path), r=JSON.parse(bytes);
 assert.equal(r.readerSha256,sha256(await readFile(reader)));
 if(folder.startsWith('video')){assert.equal(r.status,'pass-derived-video-receipts');assert.equal(r.motionReportSha256,sha256(await readFile(join(base,'motion-matrix-r1/report.json'))));assert.equal(r.videoIndexSha256,sha256(await readFile(join(base,folder,'index.json'))));assert.equal(r.imageReviewSha256,sha256(await readFile(join(base,folder,'image-review.json'))));}
 else{assert.equal(r.status,'pass-scoped-engine-loop-receipts');assert.equal(r.pilot,false);assert.equal(r.reportSha256,sha256(await readFile(join(base,folder,'report.json'))));}
 receipts.push({path,sha256:sha256(bytes),review:r});
}
const source=(await fingerprintRuntimeSource(process.cwd())).value;assert.equal(source,'633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');
for(const r of Object.values(reports)){assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);}
assert.deepEqual(receipts[0].review.counts,{cases:32,completedPhases:64,traceRows:30961,exactIntervals:0,pngCount:192,aaPairs:96,returnPairs:32,fieldPairs:224});
assert.equal(receipts[1].review.counts.cases,96);assert.equal(receipts[1].review.counts.fieldPairs,672);assert.equal(receipts[1].review.counts.completedPhases,96);
assert.deepEqual(receipts[2].review.counts,{videos:32,segments:32,markerSamples:3964,imageCount:256});
const boardPath=join(base,'video-matrix-r1/cohort-boards.json'),boardBytes=await readFile(boardPath),boards=JSON.parse(boardBytes);
assert.equal(boards.continuousMotionQualified,false);assert.equal(boards.exactDecodedFramePtsClaimed,false);assert.equal(boards.boards.length,16);
const visualsPath=join(base,'operations/visual-observations.json'),visualBytes=await readFile(visualsPath),visuals=JSON.parse(visualBytes);
assert.equal(visuals.boardsReviewed.length,16);assert.deepEqual(visuals.boardsReviewed.map(x=>x.file),boards.boards);assert.equal(visuals.lookApproved,false);assert.equal(visuals.continuousMotionQualified,false);
const boardReceipts=[];for(const file of boards.boards){assert.equal(file,join(file));assert(!file.includes('/'));const path=join(base,'video-matrix-r1',file);boardReceipts.push({path,sha256:sha256(await readFile(path))});}
const range=values=>values.length?[Math.min(...values),Math.max(...values)]:null;
const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const cells=[];
for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true]){
 const select=c=>c.quality===quality&&c.recipe===recipe&&c.scheme===scheme&&c.f1===f1;
 const m=reports.motion.cases.filter(select),windows=receipts[1].review.cases.filter(select);
 assert.deepEqual(m.map(c=>c.bounded),[false,true]);assert.equal(windows.length,6);
 const targets=m[0].source.before.targets;for(const c of m)assert.deepEqual(c.source.before.targets,targets);
 const contrasts=receipts[1].review.contrasts.filter(select);assert.equal(contrasts.length,2);
 const candidate=windows.filter(c=>c.variant==='bounded');
 const raw=reports.cost.cases.filter(c=>select(c)&&c.variant==='bounded');assert.equal(raw.length,2);
 for(const c of raw)assert.deepEqual(c.window.before.targets,targets);
 const hud=raw.flatMap(c=>c.window.hud),metric=k=>hud.map(p=>p[k]).filter(Number.isFinite);
 const gpuStatusCounts={};for(const p of hud)gpuStatusCounts[p.gpuTimingStatus]=(gpuStatusCounts[p.gpuTimingStatus]??0)+1;
 cells.push({quality,recipe,scheme,f1,targets,volumePixels:targets.volume[0]*targets.volume[1],scenePixels:targets.scene[0]*targets.scene[1],windows:windows.length,
  meanIntervalPercentRange:range(contrasts.flatMap(c=>c.meanIntervalPercentRange)),candidateP95Range:range(candidate.map(c=>c.intervals.p95)),
  candidateSimulatedPerWallSecondRange:range(candidate.map(c=>c.progress.simulatedPerWallSecond)),candidateDroppedSimulationSecondsRange:range(candidate.map(c=>c.progress.droppedSimulationAdvance)),
  gpuTimestampObservations:{sampleCount:hud.length,statusCounts:gpuStatusCounts,computeMsMean:mean(metric('gpuComputeMs')),renderMsMean:mean(metric('gpuRenderMs'))},
  estimatedMemoryMiB:{textureRange:range(metric('estimatedTextureMiB')),workingSetRange:range(metric('estimatedWorkingSetMiB')),driverMemoryClaimed:false}});
}
const summary={method:'received-four-cell-render-warp-production-loop-suite-v1',status:'pass-scoped-qa-engine-loop-matrix',sourceSha256:source,readerSha256:sha256(await readFile(import.meta.filename)),
 receipts:receipts.map(({path,sha256})=>({path,sha256})),boardIndex:{path:boardPath,sha256:sha256(boardBytes)},visualObservations:{path:visualsPath,sha256:sha256(visualBytes)},boardReceipts,
 counts:{motion:receipts[0].review.counts,cost:receipts[1].review.counts,video:receipts[2].review.counts,cohortBoardsReviewed:16},cells,
 scope:{nativeUi:false,qaHostUsesProductionEngineLoop:true,actualTargetsObserved:true,samplerIdentityObserved:true,opticsAndEmissionNodesPreserved:true,
 normalSpeedVisualApproval:false,continuousMotionQualified:false,lookApproved:false,performanceQualified:false,exclusiveMachineWorkload:false,pureGpuKernelCost:false,
 perFrameVolumeReadback:false,runtimeModified:false,defaultPromotion:false,physicalQualification:false,windowsNvidia:false}};
await writeFile(join(base,'suite-review.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({status:summary.status,counts:summary.counts,cells}));
