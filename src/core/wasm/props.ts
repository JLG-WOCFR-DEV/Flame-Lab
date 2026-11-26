/** Structural CPU snapshot. Three geometries/materials never reach a Three GPU renderer. */
import { DoubleSide, BackSide, type Object3D, type Mesh, type MeshStandardMaterial } from 'three/webgpu';
export interface PropMesh {
  name: string;
  positions: number[][];
  normals: number[][];
  colors: number[][];
  indices: number[];
  world: number[][];
  material: { color: number[]; roughness: number; metalness: number; emissive: number[]; doubleSided: boolean };
}
export function snapshotProps(objects: readonly Object3D[]): PropMesh[] {
  const props: PropMesh[] = [];
  let vertices = 0, indices = 0;
  for (const root of objects) {
    root.updateWorldMatrix(true, true);
    root.traverseVisible((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      if ('isInstancedMesh' in mesh || 'isSkinnedMesh' in mesh || 'isBatchedMesh' in mesh || mesh.morphTargetInfluences?.some((v) => v !== 0)) {
        throw new Error('Décor wasm : mesh statique requis.');
      }
      const g = mesh.geometry;
      const position = g.getAttribute('position');
      const normal = g.getAttribute('normal');
      if (!position || !normal || normal.count !== position.count) throw new Error('Décor wasm : positions et normales requises.');
      const count = g.index?.count ?? position.count;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const groups = Array.isArray(mesh.material) ? g.groups : [{ start: 0, count, materialIndex: 0 }];
      for (const group of groups) {
        const material = materials[group.materialIndex ?? 0] as MeshStandardMaterial | undefined;
        if (!material || !material.visible || (material.transparent && material.opacity === 0)) continue;
        if (!material.color || material.roughness === undefined || material.metalness === undefined
          || material.opacity !== 1 || material.alphaTest > 0
          || [material.map, material.normalMap, material.roughnessMap, material.metalnessMap, material.emissiveMap, material.alphaMap, material.aoMap, material.lightMap, material.bumpMap, material.displacementMap].some(Boolean)) {
          throw new Error('Décor wasm : matériau standard opaque sans texture requis.');
        }
        const start = Math.max(0, group.start, g.drawRange.start);
        const end = Math.min(count, group.start + group.count, g.drawRange.start + g.drawRange.count);
        if (end <= start) continue;
        if (start % 3 !== 0 || (end - start) % 3 !== 0) throw new Error('Décor wasm : triangles incomplets.');
        vertices += position.count; indices += end - start;
        if (props.length >= 1024 || vertices > 1_000_000 || indices > 3_000_000) throw new Error('Décor wasm hors budget.');
        const read = (a: typeof position, components: number) => Array.from({ length: a.count }, (_, i) =>
          [a.getX(i), a.getY(i), a.getZ(i), components === 4 ? (a.itemSize >= 4 ? a.getW(i) : 1) : 0].slice(0, components));
        const color = material.vertexColors ? g.getAttribute('color') : undefined;
        // C55: an authored prop's ember mask rides in colour alpha (emission weight, not opacity).
        const ember = color ? g.getAttribute('ember') : undefined;
        const triangles = Array.from({ length: end - start }, (_, i) => g.index?.getX(start + i) ?? start + i);
        if (material.side === BackSide) for (let i = 0; i < triangles.length; i += 3) [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2], triangles[i + 1]];
        const prop: PropMesh = {
          name: mesh.name, positions: read(position, 3), normals: read(normal, 3), colors: color ? read(color, 4).map((c, i) => ember ? [c[0], c[1], c[2], ember.getX(i)] : c) : [],
          indices: triangles, world: Array.from({ length: 4 }, (_, i) => mesh.matrixWorld.elements.slice(i * 4, i * 4 + 4)),
          material: { color: material.color.toArray(), roughness: material.roughness, metalness: material.metalness,
            emissive: material.emissive.toArray().map((v) => v * material.emissiveIntensity), doubleSided: material.side === DoubleSide },
        };
        // Reversing the winding makes the back face front-facing in C42's
        // shader; flip its normals too to retain Three's BackSide lighting.
        if (material.side === BackSide) prop.normals = prop.normals.map(normal => normal.map(value => -value));
        if ([...prop.positions.flat(), ...prop.normals.flat(), ...prop.colors.flat(), ...prop.world.flat(),
          ...prop.material.color, ...prop.material.emissive, material.roughness, material.metalness].some((v) => !Number.isFinite(v))) {
          throw new Error('Décor wasm : valeur non finie.');
        }
        props.push(prop);
      }
    });
  }
  return props;
}
