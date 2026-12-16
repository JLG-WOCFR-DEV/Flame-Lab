/**
 * C170.3: a small bounding-volume tree over the triangles of one geometry, in its
 * own frame, for the many short rays of the water arc. Built once per geometry
 * (the C55 log model is shared by every log). Front faces only, like
 * Three.js with a single-sided material. CPU only.
 */
const LEAF = 8;

export interface TreeHit {
  /** Ray parameter: point = origin + t · direction (direction as given, not normalised). */
  readonly t: number;
  /** Unnormalised face normal (b − a) × (c − a) in the geometry frame. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

export class TriangleTree {
  private readonly vertices: Float32Array;
  /** Triangle corners, three vertex indices per triangle, reordered by the build. */
  private readonly triangles: Uint32Array;
  /** Per node: min xyz, max xyz. */
  private readonly bounds: Float32Array;
  /** Per node: first triangle and count for a leaf (count > 0), or the right child (count = 0; left is node + 1). */
  private readonly start: Uint32Array;
  private readonly count: Uint32Array;
  private nodes = 0;
  private readonly stack = new Uint32Array(64);

  constructor(positions: ArrayLike<number>, index: ArrayLike<number> | null) {
    this.vertices = Float32Array.from(positions);
    const triangleCount = Math.floor((index ? index.length : positions.length / 3) / 3);
    this.triangles = new Uint32Array(triangleCount * 3);
    for (let i = 0; i < triangleCount * 3; i += 1) this.triangles[i] = index ? index[i] : i;
    const capacity = Math.max(1, 2 * Math.ceil(triangleCount / LEAF) * 2);
    this.bounds = new Float32Array(capacity * 6);
    this.start = new Uint32Array(capacity);
    this.count = new Uint32Array(capacity);
    const centroids = new Float32Array(triangleCount * 3);
    const order = new Uint32Array(triangleCount);
    for (let t = 0; t < triangleCount; t += 1) {
      order[t] = t;
      for (let axis = 0; axis < 3; axis += 1) {
        centroids[t * 3 + axis] = (this.corner(t, 0, axis) + this.corner(t, 1, axis) + this.corner(t, 2, axis)) / 3;
      }
    }
    if (triangleCount) this.build(order, centroids, 0, triangleCount);
    // Store the triangles in leaf order so a leaf reads a contiguous range.
    const sorted = new Uint32Array(this.triangles.length);
    for (let i = 0; i < triangleCount; i += 1) sorted.set(this.triangles.subarray(order[i] * 3, order[i] * 3 + 3), i * 3);
    this.triangles.set(sorted);
  }

  private corner(triangle: number, corner: number, axis: number): number {
    return this.vertices[this.triangles[triangle * 3 + corner] * 3 + axis];
  }

  private build(order: Uint32Array, centroids: Float32Array, first: number, end: number): number {
    const node = this.nodes++;
    const b = node * 6;
    this.bounds.fill(Infinity, b, b + 3); this.bounds.fill(-Infinity, b + 3, b + 6);
    for (let i = first; i < end; i += 1) for (let corner = 0; corner < 3; corner += 1) for (let axis = 0; axis < 3; axis += 1) {
      const value = this.corner(order[i], corner, axis);
      if (value < this.bounds[b + axis]) this.bounds[b + axis] = value;
      if (value > this.bounds[b + 3 + axis]) this.bounds[b + 3 + axis] = value;
    }
    if (end - first <= LEAF) { this.start[node] = first; this.count[node] = end - first; return node; }
    // Split at the median centroid along the longest axis of the node.
    let axis = 0;
    for (let k = 1; k < 3; k += 1) if (this.bounds[b + 3 + k] - this.bounds[b + k] > this.bounds[b + 3 + axis] - this.bounds[b + axis]) axis = k;
    const slice = Array.from(order.subarray(first, end)).sort((p, q) => centroids[p * 3 + axis] - centroids[q * 3 + axis]);
    order.set(slice, first);
    const middle = (first + end) >> 1;
    this.count[node] = 0;
    this.build(order, centroids, first, middle);
    this.start[node] = this.build(order, centroids, middle, end);
    return node;
  }

  /** Nearest front-facing triangle hit with 0 ≤ t ≤ tMax, or null. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number): TreeHit | null {
    if (!this.nodes) return null;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let best = tMax, hit: TreeHit | null = null;
    const stack = this.stack;
    let top = 0;
    stack[top++] = 0;
    while (top) {
      const node = stack[--top];
      const b = node * 6;
      let t0 = 0, t1 = best;
      let near = (this.bounds[b] - ox) * ix, far = (this.bounds[b + 3] - ox) * ix;
      if (near > far) { const s = near; near = far; far = s; }
      t0 = near > t0 ? near : t0; t1 = far < t1 ? far : t1;
      near = (this.bounds[b + 1] - oy) * iy; far = (this.bounds[b + 4] - oy) * iy;
      if (near > far) { const s = near; near = far; far = s; }
      t0 = near > t0 ? near : t0; t1 = far < t1 ? far : t1;
      near = (this.bounds[b + 2] - oz) * iz; far = (this.bounds[b + 5] - oz) * iz;
      if (near > far) { const s = near; near = far; far = s; }
      t0 = near > t0 ? near : t0; t1 = far < t1 ? far : t1;
      if (!(t0 <= t1)) continue;
      const count = this.count[node];
      if (count === 0) {
        if (top + 2 > stack.length) throw new Error('TriangleTree: pile trop profonde');
        stack[top++] = this.start[node];
        stack[top++] = node + 1;
        continue;
      }
      const v = this.vertices, tri = this.triangles;
      for (let i = this.start[node], last = i + count; i < last; i += 1) {
        const a = tri[i * 3] * 3, bb = tri[i * 3 + 1] * 3, c = tri[i * 3 + 2] * 3;
        const e1x = v[bb] - v[a], e1y = v[bb + 1] - v[a + 1], e1z = v[bb + 2] - v[a + 2];
        const e2x = v[c] - v[a], e2y = v[c + 1] - v[a + 1], e2z = v[c + 2] - v[a + 2];
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const det = -(dx * nx + dy * ny + dz * nz);
        // Front faces only: the ray goes against the counter-clockwise normal.
        if (det <= 1e-20) continue;
        const sx = ox - v[a], sy = oy - v[a + 1], sz = oz - v[a + 2];
        const t = (sx * nx + sy * ny + sz * nz) / det;
        if (t < 0 || t > best) continue;
        // Cramer on o + t d = a + u e1 + w e2, with q = s × d: u = q·e2 / det, w = −q·e1 / det.
        const qx = sy * dz - sz * dy, qy = sz * dx - sx * dz, qz = sx * dy - sy * dx;
        const u = (qx * e2x + qy * e2y + qz * e2z) / det;
        if (u < 0 || u > 1) continue;
        const w = -(qx * e1x + qy * e1y + qz * e1z) / det;
        if (w < 0 || u + w > 1) continue;
        best = t; hit = { t, nx, ny, nz };
      }
    }
    return hit;
  }
}
