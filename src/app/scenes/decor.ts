import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type BufferGeometry, type Material, type Object3D, type Texture } from 'three';
import type { StudioScene } from './catalogue.ts';
import { addChimney, openChimneyCeiling } from './chimney.ts';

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

function box(root: Group, name: string, size: [number, number, number], position: [number, number, number], color: number): void {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.9 }));
  mesh.name = name;
  mesh.position.set(...position);
  root.add(mesh);
}

export function assembleDecor(model: Group, scene: StudioScene): { root: Group; meshes: Mesh[] } {
  const root = new Group();
  root.name = `studio-scene/${scene.id}`;
  model.scale.set(...scene.scale);
  model.position.set(...scene.position);
  root.add(model);
  root.updateMatrixWorld(true);
  // Open the authored facade cutaway while keeping the actual ceiling visible
  // from this camera below it. All meshes still participate in the mask.
  model.traverse((object) => {
    if (!(object as Mesh).isMesh) return;
    const material = (object as Mesh).material;
    const materials = Array.isArray(material) ? material : [material];
    if (scene.id === 'piece' && object.name === 'Plafond_coupe') {
      openChimneyCeiling(object as Mesh);
      for (const entry of materials) { entry.opacity = 1; entry.transparent = false; entry.needsUpdate = true; }
    } else if (materials.every((entry) => entry.transparent && entry.opacity === 0)) object.visible = false;
  });
  if (scene.id === 'piece') {
    box(root, 'Cheminee/jambage-gauche', [0.1, 0.55, 0.9], [-0.43, 0.275, -0.02], 0x696258);
    box(root, 'Cheminee/jambage-droit', [0.1, 0.55, 0.9], [0.43, 0.275, -0.02], 0x696258);
    addChimney(root);
    box(root, 'Cheminee/atre', [1, 0.04, 0.75], [0, -0.02, -0.02], 0x3b3631);
  } else {
    box(root, 'Table/plateau', [0.32, 0.012, 0.26], [0, -0.006, 0], 0x5b3927);
    for (const x of [-0.13, 0.13]) for (const z of [-0.1, 0.1]) box(root, 'Table/pied', [0.014, 0.17, 0.014], [x, -0.097, z], 0x3d291e);
  }
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse((object) => { if ((object as Mesh).isMesh) meshes.push(object as Mesh); });
  return { root, meshes };
}
