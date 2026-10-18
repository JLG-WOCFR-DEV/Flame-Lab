import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sourcePath='src/volume/engine/volumeRenderOps.ts',output='scripts/fixtures/BoundedWarpSampler.ts';
const source=await readFile(sourcePath,'utf8');
const extract=(start,end)=>{assert.equal(source.split(start).length,2,start);const a=source.indexOf(start),b=source.indexOf(end,a);assert(b>a,end);return source.slice(a,b);};
const floorGain=extract('function buoyantSmokeFloorGain(', '/** r185 `Fn` overloads');
let sampling=extract('    const cheapVolumeSampling = host.profile.cheapVolumeSampling;', '    // Planck blackbody chromaticity LUT');
const needle='            const warped = uvw.add(distortion).clamp(0, 1);';assert.equal(sampling.split(needle).length,2);
sampling=sampling.replace(needle,`            let effectiveDistortion = distortion;
            if (limitCells !== null) {
              const inCells = distortion.mul(vec3(...grid)).abs();
              const largest = inCells.x.max(inCells.y).max(inCells.z);
              const factor = float(limitCells).div(largest.max(0.00000001)).min(1);
              effectiveDistortion = distortion.mul(factor);
            }
            const warped = uvw.add(effectiveDistortion).clamp(0, 1);`);
let sample=extract('    material.flameSampleNode = tslFn(', '    material.flameOpticalActiveNode');
sample=sample.replace('    material.flameSampleNode = tslFn(', '    const sample = tslFn(');
const names=[...new Set(floorGain.match(/\b(?:FIRE|SMOKE)_[A-Z_]+\b/g))].sort();
const code=`// QA-only generated sampler from the local volumeRenderOps implementation.
// One changed intention: bound the velocity displacement in grid-cell coordinates.
import { Fn, If, float, max, min, mix, smoothstep, texture3D, vec3, vec4 } from 'three/tsl';
import { snoise } from 'three/addons/tsl/math/curlNoise.js';
import { ${names.join(', ')} } from '/src/volume/fireEmissionTransfer.ts';
import type { TslNode, VolumeRenderHost } from '/src/volume/engine/volumeEngineHost.ts';
const tslFn = Fn as unknown as (impl: (...args: TslNode[]) => TslNode) => TslNode;
${floorGain}
export function createBoundedWarpSampler(host: VolumeRenderHost, grid: readonly [number, number, number], limitCells: number | null) {
  if (limitCells !== null && (!Number.isFinite(limitCells) || limitCells < 0)) throw new Error('Invalid cell limit');
${sampling}${sample}
  const coordinates = tslFn(({ positionRay }: { positionRay: TslNode }) => getVolumeSample({ positionRay }).distortedUVW);
  return { sample, coordinates };
}
`;
await writeFile(output,code,{flag:'wx'});const hash=b=>createHash('sha256').update(b).digest('hex');
const base='artifacts/bounded-warp-sampler-2026-10-14/operations';await mkdir(base,{recursive:true});
await writeFile(base+'/sampler-origin.json',JSON.stringify({method:'source-derived-largest-cell-component-warp-limit-v1',sourcePath,sourceSha256:hash(source),output,outputSha256:hash(code),productionModified:false,
 unchangedBlocks:['buoyantSmokeFloorGain','coarse gate','base sample','detail gate','channel sampling','procedural detail','edge taper','fuel film','smoke gain'],cellNorm:'L-infinity',unlimited:null,bypass:0},null,2)+'\n');
console.log(JSON.stringify({output,sourceSha256:hash(source),outputSha256:hash(code)}));
