import { DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, Object3D } from 'three/webgpu';
import type { FlameBrush } from '../sim/emitters.ts';

const count = 72;
export function fillWaterSpray(vertices: Float32Array, brush: FlameBrush, height: number, time: number) {
  const [x, y, z] = brush.a;
  const [dx, dy, dz] = brush.direction;
  for (let i = 0; i < count; i++) {
    const t = (i * 0.618034 + time * 2.4) % 1;
    const angle = i * 2.39996;
    const radius = height * (0.009 + 0.052 * t) * (0.35 + (i % 9) / 12);
    const reach = height * (t * 0.62 - 0.37);
    const lateral = height * 0.12 * (1 - t);
    const horizontal = Math.max(0.01, Math.hypot(dx, dz));
    const offset = i * 6;
    vertices[offset] = x + dx * reach - dz / horizontal * lateral + radius * Math.cos(angle);
    vertices[offset + 1] = y + dy * reach + height * (0.10 * (1-t) - 0.025 * t*t) + radius * Math.sin(angle);
    vertices[offset + 2] = z + dz * reach + dx / horizontal * lateral + radius * Math.sin(angle * 1.7);
    vertices[offset + 3] = vertices[offset] + dx * height * 0.018;
    vertices[offset + 4] = vertices[offset + 1] + (dy - 0.35) * height * 0.018;
    vertices[offset + 5] = vertices[offset + 2] + dz * height * 0.018;
  }
}
export const waterSprayVertices = () => new Float32Array(count * 6);

export function createWaterSpray() {
  const mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial({ color: 0x9bdfff }), count);
  mesh.name = 'Jet d’eau';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const positions = waterSprayVertices();
  const drop = new Object3D();
  return { mesh, update(brush: FlameBrush, height: number, time: number) {
    fillWaterSpray(positions, brush, height, time);
    for (let i = 0; i < count; i++) {
      const offset = i * 6;
      drop.position.fromArray(positions, offset);
      drop.lookAt(positions[offset + 3], positions[offset + 4], positions[offset + 5]);
      const radius = height * (0.0022 + 0.00032 * (i % 7));
      drop.scale.set(radius, radius, 3 * radius);
      drop.updateMatrix();
      mesh.setMatrixAt(i, drop.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }};
}
