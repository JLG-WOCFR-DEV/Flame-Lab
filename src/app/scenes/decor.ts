import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { StudioScene } from './catalogue.ts';
import { addChimney, openChimneyCeiling } from './chimney.ts';
import { addStillLife } from './stillLife.ts';
import { createShowcaseController } from '../../core/render/showcaseLook.ts';

export { disposeDecor } from './disposeDecor.ts';

function box(root: Group, name: string, size: [number, number, number], position: [number, number, number], color: number): void {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.9 }));
  mesh.name = name;
  mesh.position.set(...position);
  root.add(mesh);
}

/** `modelCandle`: keep the candle of the model and its small bare table, for the native catalogue whose engine draws neither (C202, C208). */
export function assembleDecor(model: Group, scene: StudioScene, modelCandle = false): { root: Group; meshes: Mesh[] } {
  const root = new Group();
  root.name = `studio-scene/${scene.id}`;
  model.scale.set(...scene.scale);
  model.position.set(...scene.position);
  root.add(model);
  root.updateMatrixWorld(true);
  if (scene.hd) {
    // C239: HD showcase GLB — foliage, twigs, mullions & exposed rafters are visual-only;
    // only closed solid structural meshes enter the SAT obstacle mask.
    const solidNames = new Set(scene.id === 'arbre' ? ['Arbre_tronc'] : ['Ruine_pierre', 'Ruine_bois']);
    const solids: Mesh[] = [];
    model.traverse((object) => {
      if (!(object as Mesh).isMesh) return;
      const mesh = object as Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (solidNames.has(mesh.name)) solids.push(mesh);
    });
    const showcase = createShowcaseController(root);
    root.userData.showcase = showcase;
    root.userData.bindSolver = (binding: Parameters<typeof showcase.bindSolver>[0]) => showcase.bindSolver(binding);
    root.userData.decorLight = scene.decorLight;
    root.userData.shadowOriginY = scene.shadowOriginY;
    root.userData.ambience = scene.ambience;
    root.userData.sceneBrushes = scene.brushes;
    root.userData.hdState = 'fallback';
    root.updateMatrixWorld(true);
    return { root, meshes: solids };
  }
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
  } else if (!modelCandle) {
    // C202: the recipe draws its own candle and holds its own solid. C208: it stands among a few things, lit by its flame.
    model.traverse((object) => { object.visible = false; });
    const { solids } = addStillLife(root);
    root.updateMatrixWorld(true);
    return { root, meshes: solids };
  } else {
    box(root, 'Table/plateau', [0.32, 0.012, 0.26], [0, -0.006, 0], 0x5b3927);
    for (const x of [-0.13, 0.13]) for (const z of [-0.1, 0.1]) box(root, 'Table/pied', [0.014, 0.17, 0.014], [x, -0.097, z], 0x3d291e);
  }
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh) meshes.push(object as Mesh);
  });
  return { root, meshes };
}
