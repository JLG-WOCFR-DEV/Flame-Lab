import * as THREE from 'three/webgpu';
import { uniform, texture } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';

// Explicit QA phases only. This tests framebuffer conversion without history.
export async function temporalMeanNumeric(c) {
  const renderer = c.engine.renderer;
  const driver = new FrozenRendererFrames(renderer, () => c.engine.disposed || c.engine.gpuDeviceLost);
  const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  const target = renderer.getRenderTarget();
  const value = uniform(new THREE.Vector4());
  const inputMaterial = new THREE.NodeMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  inputMaterial.fragmentNode = value;
  const inputQuad = new THREE.QuadMesh(inputMaterial);
  const values = [0, 1, 2, 8, .1, .84, .95, .16, 1 / 3, .05, .15, .2,
    1.0001, 1.0004, 1.00048828125, 1.0006, 1.00146484375,
    .5002, .5003, .0002, .0003, 2 ** -13 + 2 ** -24];
  const records = [];
  const cleanup = { inputTargetsDisposed: 0, outputTargetsDisposed: 0, outputMaterialsDisposed: 0, inputMaterialDisposed: 0 };
  await driver.freeze();
  try {
    renderer.setPixelRatio(1); renderer.setSize(9, 9, false);
    for (const format of ['float32', 'float16']) {
      const type = format === 'float32' ? THREE.FloatType : THREE.HalfFloatType;
      const input = new THREE.RenderTarget(9, 9, { type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      const output = new THREE.RenderTarget(9, 9, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      input.texture.colorSpace = output.texture.colorSpace = THREE.LinearSRGBColorSpace;
      const material = new THREE.NodeMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
      material.fragmentNode = texture(input.texture);
      const quad = new THREE.QuadMesh(material);
      try {
        for (const x of values) {
          const shots = [];
          for (let repeat = 0; repeat < 2; repeat++) {
            const supplied = [x, -x, x * .5, 1].map(Math.fround);
            value.value.fromArray(supplied);
            await driver.render(() => {
              renderer.setRenderTarget(input); inputQuad.render(renderer);
              renderer.setRenderTarget(output); quad.render(renderer);
            });
            await c.runtime.device.queue.onSubmittedWorkDone();
            const rgba = await renderer.readRenderTargetPixelsAsync(output, 4, 4, 1, 1);
            if (!(rgba instanceof Float32Array) || rgba.length !== 4 || !rgba.every(Number.isFinite)) throw Error('Invalid storage receipt');
            shots.push(Array.from(rgba));
          }
          records.push({ format, supplied: [x, -x, x * .5, 1].map(Math.fround), shots });
        }
      } finally {
        input.dispose(); output.dispose(); material.dispose();
        cleanup.inputTargetsDisposed++; cleanup.outputTargetsDisposed++; cleanup.outputMaterialsDisposed++;
      }
    }
  } finally {
    renderer.setRenderTarget(target); renderer.setPixelRatio(ratio); renderer.setSize(size.x, size.y, false);
    inputMaterial.dispose(); cleanup.inputMaterialDisposed++; await driver.release();
  }
  return { method: 'independent-half-framebuffer-storage-no-history-v1', records, cleanup,
    scope: { normalAppImport: false, historyOperation: false, signedValues: true, normalFiniteValues: true, perFrameVolumeReadback: false } };
}
