import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sourcePath = 'src/volume/render/FlameVolumetricLightingModel.ts';
const output = 'scripts/fixtures/AdaptiveRayLightingModel.ts';
const source = await readFile(sourcePath, 'utf8');
let code = source;
const replace = (from, to) => { assert.equal(code.split(from).length, 2, from); code = code.replace(from, to); };
replace("from './volumeRayBounds'", "from '/src/volume/render/volumeRayBounds.ts'");
replace("from './flameRadiativeTransfer'", "from '/src/volume/render/flameRadiativeTransfer.ts'");
code = code.replaceAll('FlameVolumetricLightingModel', 'AdaptiveRayLightingModel').replaceAll('FlameVolumeMaterial', 'AdaptiveRayVolumeMaterial');
replace('  float,\n', '  float,\n  floor,\n  mix,\n  vec2,\n');
replace("const scatteringDensity = property('vec3');", "const scatteringDensity = property('vec3');\nconst rayWork = property('vec3', 'qaAdaptiveRayWork');");
replace("    const transmittanceComposite = material.flameCompositeMode === 'transmittance';", `    const transmittanceComposite = material.flameCompositeMode === 'transmittance';
    if (!transmittanceComposite) throw new Error('QA refinement requires transmittance');
    const adaptive = material.flameRefinementEnabled === true;
    const debug = material.flameRefinementDebug === true;
    rayWork.assign(0);
    const refined = float(0).toVar();
    const coarseVolume = vec4(0).toVar();
    const coarseOptics = vec2(0).toVar();
    const segmentLength = length => adaptive ? mix(length, length.mul(0.5), refined) : length;`);
replace('    if (material.offsetNode) {', '    if (material.offsetNode && !adaptive) {');
replace('    Loop(marchSteps, () => {', `    if (adaptive) marchSteps.mulAssign(2);
    const jitter = material.offsetNode
      ? material.offsetNode.div(material.flameRefinementOffsetRange ?? 1).clamp(0, 1).sub(0.5).mul(material.flameRefinementJitterSpan ?? 0.1)
      : float(0);
    Loop(marchSteps, ({ i }) => {
      const macro = floor(float(i).mul(0.5));
      const side = float(i).sub(macro.mul(2));
      if (adaptive) {
        If(side.equal(0), () => {
          const centre = startPos.add(rayDir.mul(macro.add(0.5).add(jitter).mul(stepSize)));
          coarseVolume.assign(material.flameSampleNode({ positionRay: centre }));
          coarseOptics.assign(material.flameOpticalNode({ positionRay: centre }));
          const activity = coarseVolume.x.max(0).mul(0.25).add(coarseOptics.y.max(0)).add(coarseVolume.w.max(0));
          refined.assign(0);
          If(activity.greaterThan(material.flameRefinementThreshold ?? 0.00001), () => { refined.assign(1); });
          if (debug) { rayWork.x.addAssign(1); rayWork.z.addAssign(1); }
        });
        const site = mix(float(0.5), side.mul(0.5).add(0.25), refined);
        distTravelled.assign(macro.add(site).add(jitter).mul(stepSize));
      }
      const integrate = () => {`);
replace('        volumeSample = material.flameSampleNode({ positionRay }).toVar();', `        if (adaptive) {
          volumeSample = vec4(0).toVar();
          If(refined.greaterThan(0.5), () => {
            volumeSample.assign(material.flameSampleNode({ positionRay }));
            if (debug) rayWork.z.addAssign(1);
          }).Else(() => { volumeSample.assign(coarseVolume); });
        } else {
          volumeSample = material.flameSampleNode({ positionRay }).toVar();
          if (debug) rayWork.z.addAssign(1);
        }`);
replace('        flameOpticalSample = material.flameOpticalNode({ positionRay }).toVar();', `        if (adaptive) {
          flameOpticalSample = vec2(0).toVar();
          If(refined.greaterThan(0.5), () => { flameOpticalSample.assign(material.flameOpticalNode({ positionRay })); })
            .Else(() => { flameOpticalSample.assign(coarseOptics); });
        } else flameOpticalSample = material.flameOpticalNode({ positionRay }).toVar();`);
replace('      const stepLight = scatteringDensity.mul(0.01).toVar();', '      if (debug) rayWork.y.addAssign(1);\n      const stepLight = scatteringDensity.mul(0.01).toVar();');
replace('      const tau = sigma.mul(stepSize).toVar();', '      const tau = sigma.mul(segmentLength(stepSize)).toVar();');
replace('      const integralWeight = vec3(stepSize).toVar();', '      const integralWeight = vec3(segmentLength(stepSize)).toVar();');
replace('homogeneousSegmentWeight(sigma, stepSize)', 'homogeneousSegmentWeight(sigma, segmentLength(stepSize))');
replace('      distTravelled.addAssign(stepSize);\n    });', `      if (!adaptive) distTravelled.addAssign(stepSize);
      };
      if (adaptive) If(side.equal(0).or(refined.greaterThan(0.5)), integrate);
      else integrate();
    });`);
replace('    builder.context.outgoingLight.assign(outgoingRayLight);', `    if (builder.material.flameRefinementDebug) {
      builder.context.outgoingLight.assign(rayWork);
      diffuseColor.a.assign(1);
      return;
    }
    builder.context.outgoingLight.assign(outgoingRayLight);`);
code = '// QA-only derivative: midpoint activity gate, ordered half-segments in selected intervals.\n// Gate can miss a thin feature between centre samples; no empty-space conservatism claim.\n' + code;
await writeFile(output, code, { flag: 'wx' });
const hash = v => createHash('sha256').update(v).digest('hex');
const base = 'artifacts/adaptive-ray-refinement-2026-10-14/operations'; await mkdir(base, { recursive: true });
await writeFile(base + '/prototype-origin.json', JSON.stringify({ sourcePath, sourceSha256: hash(source), output,
  outputSha256: hash(code), method: 'midpoint-activity-selected-half-segments-v1', productionModified: false,
  derivedFromThreeMITFork: true, maxIntegratedSamplesMultiplier: 2, maxVolumeSamplerInvocationsMultiplier: 3 }, null, 2) + '\n');
console.log(JSON.stringify({ output, sourceSha256: hash(source), outputSha256: hash(code) }));
