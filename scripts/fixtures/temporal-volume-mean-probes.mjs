import * as THREE from 'three/webgpu';
import { texture, uniform, vec4 } from 'three/tsl';
import { VolumeTemporalMeanNode } from '/src/volume/render/VolumeTemporalMeanNode.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';

/** Explicit small RGBA32F test of the production node before native integration. */
export async function probeTemporalVolumeMean(c) {
  const renderer = c.engine.renderer;
  const driver = new FrozenRendererFrames(renderer, () => c.engine.disposed || c.engine.gpuDeviceLost);
  const previousTarget = renderer.getRenderTarget();
  const input = new THREE.RenderTarget(4, 3, { type: THREE.FloatType, depthBuffer: false,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const output = new THREE.RenderTarget(4, 3, { type: THREE.FloatType, depthBuffer: false,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const value = uniform(new THREE.Vector4());
  const inputMaterial = new THREE.NodeMaterial({ toneMapped: false, depthTest: false, depthWrite: false });
  inputMaterial.fragmentNode = value;
  const inputQuad = new THREE.QuadMesh(inputMaterial);
  const node = new VolumeTemporalMeanNode(texture(input.texture), .84);
  const blur = bilateralBlur(texture(input.texture), uniform(1), 1, .1);
  const blurredMean = new VolumeTemporalMeanNode(blur);
  if (blurredMean.textureNode !== blur.getTextureNode()) throw Error('Blur input must not allocate an intermediate full-viewport RTT');
  blurredMean.dispose(); blur.dispose();
  // RGBA32F cannot use a filtering sampler without float32-filterable.
  // The app volume is RGBA16F; this restriction belongs to this numeric fixture.
  node._compRT.texture.minFilter = node._compRT.texture.magFilter = THREE.NearestFilter;
  node._oldRT.texture.minFilter = node._oldRT.texture.magFilter = THREE.NearestFilter;
  const outputMaterial = new THREE.NodeMaterial({ toneMapped: false, depthTest: false, depthWrite: false });
  outputMaterial.fragmentNode = vec4(node);
  const outputQuad = new THREE.QuadMesh(outputMaterial);
  const records = [];
  await driver.freeze();
  try {
    const values = [8, 8, 0, 2, 0, 8, 1, 1]; let expected;
    for (let index = 0; index < values.length; index++) {
      const reset = index === 0 || index === 6;
      if (index === 6) node.resetHistory();
      value.value.set(values[index], values[index] / 2, values[index] / 4, .5);
      await driver.render(() => {
        node.prepareFrame(c.engine.camera, 1280, 900, .65, .84);
        renderer.setRenderTarget(input); inputQuad.render(renderer);
        renderer.setRenderTarget(output); outputQuad.render(renderer);
      });
      expected = reset ? values[index] : expected * .84 + values[index] * .16;
      const rgba = await renderer.readRenderTargetPixelsAsync(output, 1, 1, 1, 1);
      if (!(rgba instanceof Float32Array) || rgba.length !== 4 || !rgba.every(Number.isFinite)) throw Error('Temporal mean output invalid');
      if (Math.abs(rgba[0] - expected) > 2e-6 || Math.abs(rgba[3] - .5) > 1e-6) throw Error(`Mean mismatch at ${index}: ${rgba[0]} vs ${expected}`);
      if (node._oldRT.width !== 4 || node._oldRT.height !== 3) throw Error('Temporal history must follow volume input size');
      records.push({ index, expected, actual: Array.from(rgba), historySize: [node._oldRT.width, node._oldRT.height] });
    }
    return { method: 'production-volume-temporal-mean-rgba32float-v1', records,
      scope: 'explicit 4×3 GPU target; no normal-frame readback, no physical or half-float certification' };
  } finally {
    renderer.setRenderTarget(previousTarget);
    node.dispose(); outputMaterial.dispose(); inputMaterial.dispose(); input.dispose(); output.dispose();
    await driver.release();
  }
}
