import * as THREE from 'three/webgpu';
import { float, uniform, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { flameGammaGainNode, flameBlueMaskNode, flameDarkConeGainNode, flameSootMaskNode, flameSootAlbedoNode } from '/src/volume/flameColorNodes.ts';
import { flameColorGains, FLAME_SOOT_ABSORPTION } from '/src/volume/flameColorModel.ts';

/** Explicit tiny draw of the production TSL functions, never installed in the app loop. */
export async function probeFlameColor(c) {
  const renderer = c.engine.renderer;
  const driver = new FrozenRendererFrames(renderer, () => c.engine.disposed || c.engine.gpuDeviceLost);
  const previousTarget = renderer.getRenderTarget();
  const output = new THREE.RenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const input = uniform(new THREE.Vector4()), soot = uniform(0);
  const t = input.x, age = input.y, gamma = input.z, blue = input.w;
  const materials = [new THREE.NodeMaterial({ toneMapped: false }), new THREE.NodeMaterial({ toneMapped: false })];
  materials[0].fragmentNode = vec4(flameGammaGainNode(t, gamma), flameBlueMaskNode(t, age, blue),
    flameDarkConeGainNode(t, age, blue), float(1).add(flameSootMaskNode(t, age).mul(soot).mul(FLAME_SOOT_ABSORPTION)));
  materials[1].fragmentNode = vec4(flameSootAlbedoNode(t, age, soot), flameSootMaskNode(t, age));
  const quads = materials.map(material => new THREE.QuadMesh(material));
  const records = []; let maxError = 0;
  await driver.freeze();
  try {
    for (const values of [[0,0,1,0,0],[1,0,1,0,0],[.7,.1,2.4,.3,.5],[.4,0,2.6,1,.1],
      [.7,.35,4,1,1],[.25,.8,2,0,1],[.1,2.2,2.4,0,1],[0,4,4,1,1],[1,4,4,1,1]]) {
      input.value.set(...values.slice(0,4)); soot.value = values[4];
      const oracle = flameColorGains(values[0], values[1], { emissionGamma: values[2], flameBlueStrength: values[3], sootStrength: values[4] });
      const expected = [[oracle.gammaGain, oracle.blueMask, oracle.darkGain, oracle.extinctionGain], [...oracle.albedo, oracle.sootMask]];
      const actual = [];
      for (let index=0; index<quads.length; index++) {
        await driver.render(() => { renderer.setRenderTarget(output); quads[index].render(renderer); });
        const rgba = Array.from(await renderer.readRenderTargetPixelsAsync(output, 0, 0, 1, 1));
        if (rgba.length !== 4 || !rgba.every(Number.isFinite)) throw Error('Invalid colour probe');
        rgba.forEach((value, channel) => { maxError = Math.max(maxError, Math.abs(value - expected[index][channel])); });
        actual.push(rgba);
      }
      records.push({ input: values, expected, actual });
    }
    if (maxError > 2e-6) throw Error(`Colour gains mismatch: ${maxError}`);
    return { method: 'production-colour-gains-rgba32float-v1', maxError, records,
      scope: '18 explicit 1×1 draws, no normal-frame readback or physical certification' };
  } finally {
    renderer.setRenderTarget(previousTarget); materials.forEach(material => material.dispose()); output.dispose();
    await driver.release();
  }
}
