/** Owned, linearly filtered R8 detail texture. No renderer or device allocation. */
import * as THREE from 'three/webgpu';
import { FLAME_DETAIL_NOISE_SIZE, generateFlameDetailNoise } from './flameDetailModel.ts';

export function createFlameDetailNoiseTexture(): THREE.Data3DTexture {
  const n = FLAME_DETAIL_NOISE_SIZE;
  const texture = new THREE.Data3DTexture(generateFlameDetailNoise(), n, n, n);
  texture.name = 'FlameLabVisualDetail32';
  texture.format = THREE.RedFormat; texture.type = THREE.UnsignedByteType;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false; texture.unpackAlignment = 1;
  texture.colorSpace = THREE.NoColorSpace; texture.needsUpdate = true;
  return texture;
}
