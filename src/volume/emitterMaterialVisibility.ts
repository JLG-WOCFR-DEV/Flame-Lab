import type { Material } from 'three/webgpu';

// Runtime-only author baseline. Weak keys do not extend material lifetimes;
// hiding an emitter never changes its imported opacity or its collision mesh.
const authored = new WeakMap<Material, Pick<Material, 'transparent' | 'opacity' | 'depthWrite' | 'colorWrite'>>();

/** A presentation clone can be created while its original is hidden. */
export function inheritEmitterMaterialVisibility(original: Material, clone: Material): void {
  const baseline = authored.get(original);
  if (baseline) authored.set(clone, { ...baseline });
}

export function isEmitterMaterialAuthoredInvisible(material: Material): boolean {
  const baseline = authored.get(material) ?? material;
  return baseline.transparent && baseline.opacity === 0;
}

export function setEmitterMaterialVisible(material: Material, visible: boolean): void {
  let baseline = authored.get(material);
  if (!baseline) {
    baseline = { transparent: material.transparent, opacity: material.opacity,
      depthWrite: material.depthWrite, colorWrite: material.colorWrite };
    authored.set(material, baseline);
  }
  const next = visible ? baseline : { transparent: true, opacity: 0, depthWrite: false, colorWrite: false };
  const changed = material.transparent !== next.transparent || material.opacity !== next.opacity
    || material.depthWrite !== next.depthWrite || material.colorWrite !== next.colorWrite;
  Object.assign(material, next);
  if (changed) material.needsUpdate = true;
}
