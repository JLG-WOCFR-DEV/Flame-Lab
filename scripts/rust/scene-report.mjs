/** Offline RGB error; the image-diff utility does not create a GPU device. */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { sceneTarget } from './paths.mjs';
const root='artifacts/refonte/C42';
let run=spawnSync(process.execPath,['scripts/rust/scene-cargo.mjs','build','-p','flame-bench','--bin','image-diff','--release','--locked'],{stdio:'inherit'});if(run.status!==0)process.exit(run.status??1);
const rows=[];
for(const name of ['bougie','bois','torche','brasier','lance','fumee','piece-gltf','bougie-gltf']) {
  run=spawnSync(`${sceneTarget}/release/image-diff`,[`${root}/ts/${name}/scene.png`,`${root}/native/${name}/scene.png`,`${root}/native/${name}/diff.json`],{encoding:'utf8'});
  if(run.status!==0)throw Error(run.stderr||run.stdout);
  const d=JSON.parse(run.stdout),m=JSON.parse(readFileSync(`${root}/native/${name}/measurements.json`));
  rows.push({name,meanAbsoluteRgb255:d.meanAbsoluteRgb255,rmseRgb255:d.rootMeanSquareRgb255,maxChannel:d.maximumChannelDifference,gpuMedianMs:m.medianMs,gpuP95Ms:m.p95Ms});
}
writeFileSync(`${root}/comparison.json`,JSON.stringify({schema:1,description:'Scene only, ACES + sRGB, no volume; full image RGB error on 0..255',rows},null,2)+'\n');
console.table(rows);
