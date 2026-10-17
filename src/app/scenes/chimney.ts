import { BoxGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3, type Group } from 'three';

// Metres, floor-centred like Bois. Even tier S leaves an 18-cell-wide flue.
// Four closed walls per section: never voxelise a capped outer frustum.
type Ring = readonly [left: number, right: number, back: number, front: number];
const MOUTH: Ring = [-0.38, 0.38, -0.40, 0.36];
const MOUTH_OUTER: Ring = [-0.49, 0.49, -0.47, 0.43];
const FLUE: Ring = [-0.17, 0.17, -0.20, 0.14];
const FLUE_OUTER: Ring = [-0.24, 0.24, -0.27, 0.21];

function wall(root: Group, name: string, y0: number, y1: number, bottom: Ring, top: Ring, color: number): void {
  const geometry = new BoxGeometry(1, 1, 1);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const upper = position.getY(i) > 0;
    const ring = upper ? top : bottom;
    position.setXYZ(i, ring[position.getX(i) > 0 ? 1 : 0], upper ? y1 : y0, ring[position.getZ(i) > 0 ? 3 : 2]);
  }
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.9 }));
  mesh.name = name;
  root.add(mesh);
}

function section(root: Group, name: string, y0: number, y1: number, outer0: Ring, inner0: Ring, outer1: Ring, inner1: Ring, color: number): void {
  const walls = (outer: Ring, inner: Ring): Ring[] => [
    [outer[0], inner[0], outer[2], outer[3]], [inner[1], outer[1], outer[2], outer[3]],
    [inner[0], inner[1], outer[2], inner[2]], [inner[0], inner[1], inner[3], outer[3]],
  ];
  const low = walls(outer0, inner0), high = walls(outer1, inner1);
  ['gauche', 'droit', 'fond', 'avant'].forEach((side, i) => wall(root, `${name}/${side}`, y0, y1, low[i], high[i], color));
}

/** Replace only the authored ceiling geometry, keeping its material/transform.
 * Its four closed panels have the same through-opening as the flue interior.
 * Keep each panel as a separate closed mesh: merging touching boxes makes
 * their common edges non-manifold, selecting the voxeliser's shell fallback.
 */
export function openChimneyCeiling(ceiling: Mesh): void {
  ceiling.updateWorldMatrix(true, false);
  const previous = ceiling.geometry;
  previous.computeBoundingBox();
  const { min, max } = previous.boundingBox!;
  const holeMin = ceiling.worldToLocal(new Vector3(FLUE[0], 1.35, FLUE[2]));
  const holeMax = ceiling.worldToLocal(new Vector3(FLUE[1], 1.422, FLUE[3]));
  const panels: Ring[] = [
    [min.x, holeMin.x, min.z, max.z], [holeMax.x, max.x, min.z, max.z],
    [holeMin.x, holeMax.x, min.z, holeMin.z], [holeMin.x, holeMax.x, holeMax.z, max.z],
  ];
  const parts = panels.map(([x0, x1, z0, z1]) => new BoxGeometry(x1 - x0, max.y - min.y, z1 - z0)
    .translate((x0 + x1) / 2, (min.y + max.y) / 2, (z0 + z1) / 2));
  // The authored ceiling uses vertex colour; preserve its uniform tint.
  const color = previous.getAttribute('color');
  for (const [index, geometry] of parts.entries()) {
    if (color) {
      const values = new Float32Array(geometry.getAttribute('position').count * 3);
      for (let i = 0; i < values.length; i += 3) values.set([color.getX(0), color.getY(0), color.getZ(0)], i);
      geometry.setAttribute('color', new Float32BufferAttribute(values, 3));
    }
    if (index === 0) ceiling.geometry = geometry;
    else {
      const panel = new Mesh(geometry, ceiling.material);
      panel.name = `Plafond/panneau-${index}`;
      ceiling.add(panel);
    }
  }
  previous.dispose();
}

export function addChimney(root: Group): void {
  section(root, 'Cheminee/linteau', 0.55, 0.64, MOUTH_OUTER, MOUTH, MOUTH_OUTER, MOUTH, 0x82796b);
  section(root, 'Cheminee/hotte', 0.64, 1.02, MOUTH_OUTER, MOUTH, FLUE_OUTER, FLUE, 0x82796b);
  // Extend past the 1.8 m domain: no cap or smoke outlet inside the room.
  section(root, 'Cheminee/conduit', 1.02, 1.90, FLUE_OUTER, FLUE, FLUE_OUTER, FLUE, 0x696258);
}
