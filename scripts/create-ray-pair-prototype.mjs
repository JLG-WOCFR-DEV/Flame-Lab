import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sourcePath = 'src/volume/render/FlameVolumetricLightingModel.ts';
const output = 'scripts/fixtures/RayPairLightingModel.ts';
const source = await readFile(sourcePath, 'utf8');
let code = source;
const replace = (from, to) => { assert.equal(code.split(from).length, 2, from); code = code.replace(from, to); };
replace("from './volumeRayBounds'", "from '/src/volume/render/volumeRayBounds.ts'");
replace("from './flameRadiativeTransfer'", "from '/src/volume/render/flameRadiativeTransfer.ts'");
code = code.replaceAll('FlameVolumetricLightingModel', 'RayPairLightingModel').replaceAll('FlameVolumeMaterial', 'RayPairVolumeMaterial');
replace('  float,\n', '  float,\n  floor,\n  mix,\n');
replace("    const transmittanceComposite = material.flameCompositeMode === 'transmittance';", "    const transmittanceComposite = material.flameCompositeMode === 'transmittance';\n    if (!transmittanceComposite) throw new Error('QA pair requires transmittance');\n    const pairSites = material.flamePairSites;\n    const integrationLength = length => pairSites ? length.mul(0.5) : length;");
replace('    if (material.offsetNode) {', '    if (material.offsetNode && !pairSites) {');
replace('    Loop(marchSteps, () => {', `    if (pairSites) marchSteps.mulAssign(2);
    const pairJitter = material.offsetNode
      ? material.offsetNode.div(material.flamePairOffsetRange ?? 1).clamp(0, 1).sub(0.5).mul(material.flamePairJitterSpan ?? 0.1)
      : float(0);
    Loop(marchSteps, ({ i }) => {
      if (pairSites) {
        const macro = floor(float(i).mul(0.5));
        const second = float(i).sub(macro.mul(2));
        const site = mix(float(pairSites[0]), float(pairSites[1]), second);
        distTravelled.assign(macro.add(site).add(pairJitter).mul(stepSize));
      }`);
replace('      const tau = sigma.mul(stepSize).toVar();', '      const tau = sigma.mul(integrationLength(stepSize)).toVar();');
replace('      const integralWeight = vec3(stepSize).toVar();', '      const integralWeight = vec3(integrationLength(stepSize)).toVar();');
replace('homogeneousSegmentWeight(sigma, stepSize)', 'homogeneousSegmentWeight(sigma, integrationLength(stepSize))');
replace('      distTravelled.addAssign(stepSize);', '      if (!pairSites) distTravelled.addAssign(stepSize);');
code = '// QA-only derivative: two sites per macro interval, sequential homogeneous half segments.\n// Not exact Gauss quadrature of variable radiative transfer. No production import.\n' + code;
await writeFile(output, code, { flag: 'wx' });
const hash = value => createHash('sha256').update(value).digest('hex');
const base = 'artifacts/ray-pair-quadrature-2026-10-14/operations'; await mkdir(base, { recursive: true });
await writeFile(base + '/prototype-origin.json', JSON.stringify({ sourcePath, sourceSha256: hash(source), output,
  outputSha256: hash(code), method: 'two-sites-sequential-homogeneous-half-segments-v1', productionModified: false,
  derivedFromThreeMITFork: true, loopMaxMultiplier: 2 }, null, 2) + '\n');
console.log(JSON.stringify({ output, sourceSha256: hash(source), outputSha256: hash(code) }));
