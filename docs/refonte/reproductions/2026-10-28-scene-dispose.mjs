// Audit CPU du lifecycle réel, sans device ni allocation GPU.
// Sortie 1 avant le correctif du 28 octobre ; sortie 0 depuis que le renderer
// possède et libère sa passe de scène (assertion reprise dans test-core-render).
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { FlameVolumeRenderer } from '../../../src/core/render/FlameVolumeRenderer.ts';

const scenePasses = [];
const original = THREE.PassNode.prototype.getTextureNode;
THREE.PassNode.prototype.getTextureNode = function (...args) {
  if (args[0] === 'depth') scenePasses.push(this);
  return original.apply(this, args);
};
let sceneDisposed = 0;
let volumeDisposed = 0;
const cleanups = [];
try {
  for (let i = 0; i < 3; i++) {
    const solver = {
      grid: { dims: [16, 32, 16], cellSize: 0.1 },
      bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
      scalars: new THREE.Storage3DTexture(16, 32, 16),
      solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    };
    const volume = new FlameVolumeRenderer({ renderer: {}, solver,
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
    const scenePass = scenePasses.at(-1);
    scenePass.renderTarget.addEventListener('dispose', () => sceneDisposed++);
    volume.volumePass.renderTarget.addEventListener('dispose', () => volumeDisposed++);
    cleanups.push(() => {
      scenePass.dispose();
      solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
    });
    volume.dispose();
    volume.dispose();
  }
  console.log(JSON.stringify({ iterations: 3, sceneTargetsCreated: scenePasses.length,
    sceneTargetsDisposed: sceneDisposed, volumeTargetsDisposed: volumeDisposed,
    scope: 'CPU lifecycle seulement, mémoire GPU non mesurée' }, null, 2));
  assert.equal(volumeDisposed, 3, 'Les trois passes de volume sont libérées une seule fois.');
  assert.equal(sceneDisposed, 3, 'Les trois passes de scène doivent aussi être libérées.');
} finally {
  THREE.PassNode.prototype.getTextureNode = original;
  for (const cleanup of cleanups) cleanup();
}
