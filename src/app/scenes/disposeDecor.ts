import type { BufferGeometry, Material, Mesh, Object3D, Texture } from 'three';

/** All resources, including the GLTFLoader result, belong to this caller. */
export function disposeDecor(root: Object3D): void {
  root.removeFromParent();
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((object) => {
    if (!(object as Mesh).isMesh) return;
    const mesh = object as Mesh;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value && typeof value === 'object' && 'isTexture' in value && value.isTexture) textures.add(value as Texture);
    material.dispose();
  }
  const images = new Set<unknown>();
  for (const texture of textures) { images.add(texture.source.data); texture.dispose(); }
  for (const image of images) if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
  for (const geometry of geometries) geometry.dispose();
  root.clear();
}

