/**
 * C125 — light of the fire on its decor, computed on the GPU from the emission
 * of the simulated fields and never read back. Five small compute dispatches, run
 * once per rendered frame while the model is in use:
 *
 *   core/decor-emission    1 storage texture   mean emission and solid cover per block of s³ fine cells
 *   core/decor-clusters    2 storage textures  mean emission and luminance centre per block of 4³ emission cells
 *   core/decor-lights      1 storage texture   the brightest clusters, ranked (one invocation per cluster)
 *   core/decor-visibility  1 storage texture   visibility of each listed light from each receiver (one invocation per pair)
 *   core/decor-irradiance  2 storage textures  fluence, mean direction and mean distance per emission cell
 *
 * Wide and shallow on purpose: on the Apple GPU of the measurements a kernel is
 * bound by the serial work of one invocation, not by the number of invocations
 * (a first list kernel, one invocation scanning the clusters 25 times, took
 * 0.5 ms; a gather that marched toward every light in one invocation, as much).
 *
 * The decor reads the last two textures through FireFieldLight (one trilinear
 * read each per fragment). CPU mirror: decorLight.ts. Owned by the volume
 * renderer of one recipe build; dispose() is idempotent.
 */
import * as THREE from 'three/webgpu';
import {
  Break, Fn, If, Loop, abs, dot, exp, float, floor, instanceIndex, int, ivec3, length, max, min, mix, pow, select, sign, step as stepFunction,
  texture, texture3D, textureStore, vec2, vec3, vec4,
} from 'three/tsl';
import { BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K } from '../../shared/blackbody.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import {
  DECOR_LIGHT_BOUNCE, DECOR_LIGHT_BOUNCE_REACH, DECOR_LIGHT_CLUSTER, DECOR_LIGHT_CLUSTER_FLOOR, DECOR_LIGHT_LIST, DECOR_LIGHT_LUMA, DECOR_LIGHT_MAX, DECOR_LIGHT_MIN_DISTANCE, DECOR_LIGHT_NORMAL_BIAS,
  DECOR_LIGHT_NEVER, DECOR_LIGHT_OPAQUE, DECOR_LIGHT_PARALLEL, DECOR_LIGHT_SHARE, decorClusterDims, decorLightBlock, decorLightDims,
} from './decorLight.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Uniforms of the raymarch emission, shared with the volume renderer (same values, same frame). */
export interface DecorLightUniforms {
  exposure: Node; heatFloor: Node; emissionGamma: Node; sootExtinction: Node; smokeAlbedo: Node; gasGlow: Node;
  kelvinBase: Node; kelvinPerHeat: Node;
}

export interface DecorLightFieldOptions {
  solver: Pick<FlameSolver, 'grid' | 'bounds' | 'scalars' | 'solidMask'>;
  uniforms: DecorLightUniforms;
  /** Blackbody chromaticity LUT of the volume renderer (borrowed, not disposed here). */
  blackbodyLut: THREE.Texture;
}

/** What a surface receives from the field (nodes, fragment stage). */
export interface DecorSurfaceNodes {
  /** Fluence × k: irradiance of the directional part at normal incidence. */
  direct: Node;
  /** Unit world direction from the surface to the light. */
  toLight: Node;
  /** Fluence × (1 − k) / 4: irradiance of the isotropic part. */
  ambient: Node;
}

export class DecorLightField {
  /** Edge of an emission cell in fine cells, and in metres. */
  readonly block: number;
  readonly blockWorld: number;
  readonly cellDims: [number, number, number];
  readonly clusterDims: [number, number, number];
  /** Compute passes in dependency order (warm-up and frame). */
  readonly passes: readonly Node[];
  private readonly passList: Node[];

  private readonly emission: THREE.Storage3DTexture;
  private readonly clusterPower: THREE.Storage3DTexture;
  private readonly clusterCentre: THREE.Storage3DTexture;
  /** Texel 0: (count, brightest luminance); texels 1 … count: linear index of a listed cluster. */
  private readonly lightList: THREE.Storage3DTexture;
  /** R: visibility of light `slot` from receiver (x, y, z), at (x, y, z + slot · depth). */
  private readonly visibility: THREE.Storage3DTexture;
  private readonly irradiance: THREE.Storage3DTexture;
  private readonly direction: THREE.Storage3DTexture;
  private readonly boxMin: THREE.Vector3;
  private readonly options: DecorLightFieldOptions;
  private disposed = false;

  constructor(options: DecorLightFieldOptions) {
    this.options = options;
    const { grid, bounds } = options.solver;
    this.block = decorLightBlock(grid.dims);
    this.blockWorld = this.block * grid.cellSize;
    this.cellDims = decorLightDims(grid.dims, this.block);
    this.clusterDims = decorClusterDims(this.cellDims);
    this.boxMin = bounds.min.clone();
    const field = (name: string, dims: readonly [number, number, number], filter: THREE.MagnificationTextureFilter) => {
      const created = new THREE.Storage3DTexture(dims[0], dims[1], dims[2]);
      created.name = name;
      created.format = THREE.RGBAFormat;
      created.type = THREE.HalfFloatType;
      created.minFilter = created.magFilter = filter;
      created.wrapS = created.wrapT = created.wrapR = THREE.ClampToEdgeWrapping;
      return created;
    };
    this.emission = field('core/decor-emission', this.cellDims, THREE.NearestFilter);
    this.clusterPower = field('core/decor-cluster-power', this.clusterDims, THREE.NearestFilter);
    this.clusterCentre = field('core/decor-cluster-centre', this.clusterDims, THREE.NearestFilter);
    this.lightList = field('core/decor-light-list', [DECOR_LIGHT_LIST + 1, 1, 1], THREE.NearestFilter);
    this.visibility = field('core/decor-visibility', [this.cellDims[0], this.cellDims[1], this.cellDims[2] * DECOR_LIGHT_LIST], THREE.NearestFilter);
    this.irradiance = field('core/decor-irradiance', this.cellDims, THREE.LinearFilter);
    this.direction = field('core/decor-direction', this.cellDims, THREE.LinearFilter);
    this.passes = [this.buildEmissionPass(), this.buildClusterPass(), this.buildListPass(), this.buildVisibilityPass(), this.buildGatherPass()];
    this.passList = [...this.passes];
  }

  /**
   * Refresh the field from the current simulated fields: five dispatches in ONE
   * compute pass, like the solver's steps. Each dispatch reads what the previous
   * ones wrote.
   */
  compute(renderer: THREE.WebGPURenderer): void {
    if (this.disposed) return;
    renderer.compute(this.passList);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const pass of this.passes) pass.dispose?.();
    this.emission.dispose();
    this.clusterPower.dispose();
    this.clusterCentre.dispose();
    this.lightList.dispose();
    this.visibility.dispose();
    this.irradiance.dispose();
    this.direction.dispose();
  }

  /**
   * Light received at a world position with a world normal (mirror:
   * decorFieldRead then decorSurfaceLight). Inside the box: one trilinear read
   * of each field texture. Outside: the nearest receiver places a virtual
   * source, and the field is read again where the segment to it enters the box.
   * Must be called while a node stack is open (a light node's setup).
   */
  surfaceLight(positionWorld: Node, normalWorld: Node): DecorSurfaceNodes {
    const cell = this.blockWorld;
    const dims = vec3(this.cellDims[0], this.cellDims[1], this.cellDims[2]);
    const boxMin = vec3(this.boxMin.x, this.boxMin.y, this.boxMin.z);
    const low = vec3(0.5), high: Node = dims.sub(0.5);
    const position = positionWorld.add(normalWorld.mul(DECOR_LIGHT_NORMAL_BIAS * cell));
    // Everything below is in emission cells, until the world distances at the end.
    const coordinate: Node = position.sub(boxMin).div(cell);
    const at: Node = max(low, min(coordinate, high)).toVar();
    const a: Node = texture3D(this.irradiance, at.div(dims), 0).toVar();
    const m: Node = texture3D(this.direction, at.div(dims), 0).xyz.toVar();
    const outside = dot(abs(coordinate.sub(at)) as Node, vec3(1)).greaterThan(0);
    If(outside.and(a.a.greaterThan(0)).and(length(m).greaterThan(1e-4)), () => {
      const toSource: Node = at.add(m.div(length(m)).mul(a.a.div(cell))).sub(coordinate);
      // Per axis, without select() on a vector condition (see buildVisibilityPass): a component under
      // 1e-6 is replaced by 1e-6, so a segment parallel to a face never divides by zero.
      const tiny: Node = float(1).sub(stepFunction(vec3(1e-6), abs(toSource)));
      const step: Node = mix(toSource, vec3(1e-6), tiny);
      const t0: Node = low.sub(coordinate).div(step), t1: Node = high.sub(coordinate).div(step);
      const near: Node = min(t0, t1), far: Node = max(t0, t1);
      const enter = max(near.x, max(near.y, near.z)), exit = min(far.x, min(far.y, far.z));
      If(enter.lessThanEqual(exit).and(enter.greaterThanEqual(0)).and(enter.lessThanEqual(1)), () => {
        at.assign(max(low, min(coordinate.add(toSource.mul(enter)), high)));
        a.assign(texture3D(this.irradiance, at.div(dims), 0));
        m.assign(texture3D(this.direction, at.div(dims), 0).xyz);
      });
    });
    const mLength = length(m);
    const k = mLength.clamp(0, 1);
    const unit = select(mLength.greaterThan(1e-4), m.div(max(mLength, 1e-4)), vec3(0, 1, 0));
    const toSource = at.sub(coordinate).mul(cell).add(unit.mul(a.a));
    const r2 = max(dot(toSource, toSource), 1e-8);
    const falloff = select(outside, min(float(1), a.a.mul(a.a).div(r2)), float(1));
    const fluence = a.rgb.mul(falloff);
    return {
      direct: fluence.mul(k),
      toLight: select(outside, toSource.div(r2.sqrt()), unit),
      ambient: fluence.mul(float(1).sub(k).mul(0.25)),
    };
  }

  // ---------------------------------------------------------------------------

  private cellOf(index: Node, dims: readonly [number, number, number]): Node {
    return ivec3(int(index.mod(dims[0])), int(index.div(dims[0]).mod(dims[1])), int(index.div(dims[0] * dims[1])));
  }

  /** Mirror: decorEmissionCell. Sampled inputs, one storage output. */
  private buildEmissionPass(): Node {
    const { solver, uniforms: u, blackbodyLut } = this.options;
    const d = this.cellDims, fine = solver.grid.dims, s = this.block;
    const kelvinRange = BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K;
    return Fn(() => {
      const c: Node = this.cellOf(instanceIndex, d);
      const emission = float(0).toVar(), weighted = float(0).toVar(), sigma = float(0).toVar();
      const solidSum = float(0).toVar(), count = float(0).toVar();
      Loop({ start: int(0), end: int(s * s * s), type: 'int', condition: '<' }, ({ i: tap }: { i: Node }) => {
        const coord: Node = c.mul(s).add(ivec3(tap.mod(s), tap.div(s).mod(s), tap.div(s * s)));
        // The last block of an axis may be partial: only the cells of the grid count.
        If(coord.x.lessThan(fine[0]).and(coord.y.lessThan(fine[1])).and(coord.z.lessThan(fine[2])), () => {
          const fields: Node = texture3D(solver.scalars).load(coord).level(float(0));
          const solid = texture3D(solver.solidMask).load(coord).level(float(0)).r.clamp(0, 1);
          const sootSigma = u.sootExtinction.mul(fields.z.max(0));
          count.addAssign(1);
          solidSum.addAssign(solid);
          sigma.addAssign(sootSigma);
          If(fields.y.greaterThan(u.heatFloor), () => {
            const e = u.exposure.mul(pow(fields.y.sub(u.heatFloor), u.emissionGamma))
              .mul(sootSigma.mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow)).mul(float(1).sub(solid));
            const lut = u.kelvinBase.add(fields.y.max(0).mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(kelvinRange).clamp(0, 1);
            emission.addAssign(e);
            weighted.addAssign(e.mul(lut));
          });
        });
      });
      const rgb = vec3(0).toVar();
      If(emission.greaterThan(0), () => {
        const chroma = texture(blackbodyLut, vec2(weighted.div(emission), 0.5), 0).rgb;
        const tau = sigma.div(count).mul(this.blockWorld);
        const escape = select(tau.greaterThan(1e-3), float(1).sub(exp(tau.negate())).div(max(tau, 1e-3)), float(1).sub(tau.mul(0.5)));
        rgb.assign(min(chroma.mul(emission.div(count).mul(escape)), vec3(DECOR_LIGHT_MAX)));
      });
      textureStore(this.emission, c, vec4(rgb, solidSum.div(count))).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/decor-emission');
  }

  /** Mirror: decorCluster. One sampled input, two storage outputs. */
  private buildClusterPass(): Node {
    const d = this.clusterDims, cells = this.cellDims, n = DECOR_LIGHT_CLUSTER;
    return Fn(() => {
      const c: Node = this.cellOf(instanceIndex, d);
      const sum = vec3(0).toVar(), centre = vec3(0).toVar(), luma = float(0).toVar();
      Loop({ start: int(0), end: int(n * n * n), type: 'int', condition: '<' }, ({ i: tap }: { i: Node }) => {
        const offset: Node = ivec3(tap.mod(n), tap.div(n).mod(n), tap.div(n * n));
        const coord: Node = c.mul(n).add(offset);
        If(coord.x.lessThan(cells[0]).and(coord.y.lessThan(cells[1])).and(coord.z.lessThan(cells[2])), () => {
          const rgb = texture3D(this.emission).load(coord).level(float(0)).rgb;
          const l = dot(rgb, vec3(...DECOR_LIGHT_LUMA));
          sum.addAssign(rgb);
          luma.addAssign(l);
          centre.addAssign(vec3(offset).add(0.5).div(n).mul(l));
        });
      });
      const count = n ** 3;
      textureStore(this.clusterPower, c, vec4(sum.div(count), luma.div(count))).toWriteOnly();
      textureStore(this.clusterCentre, c, vec4(select(luma.greaterThan(0), centre.div(max(luma, 1e-20)), vec3(0.5)), 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/decor-clusters');
  }

  /**
   * Mirror: decorLightList. One invocation per cluster: it ranks itself among
   * the clusters above the floor (brighter first, ties: lowest index) and, when
   * listed, writes its own index in its slot; cluster 0 writes the count. Two
   * scans of the clusters per invocation. One sampled input, one storage
   * output. Indices are exact in half floats (at most 512 clusters).
   */
  private buildListPass(): Node {
    const clusters = this.clusterDims, count = clusters[0] * clusters[1] * clusters[2];
    const lumaAt = (index: Node): Node => texture3D(this.clusterPower).load(this.cellOf(index, clusters)).level(float(0)).a;
    return Fn(() => {
      const self: Node = int(instanceIndex);
      const own = lumaAt(self);
      const brightest = float(0).toVar();
      Loop({ start: int(0), end: int(count), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        brightest.assign(max(brightest, lumaAt(i)));
      });
      const floorLuma = max(brightest.mul(DECOR_LIGHT_SHARE), DECOR_LIGHT_CLUSTER_FLOOR);
      const rank = int(0).toVar(), total = int(0).toVar();
      Loop({ start: int(0), end: int(count), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        const l = lumaAt(i);
        If(l.greaterThan(floorLuma), () => {
          total.addAssign(1);
          If(l.greaterThan(own).or(l.equal(own).and(i.lessThan(self))), () => { rank.addAssign(1); });
        });
      });
      If(own.greaterThan(floorLuma).and(rank.lessThan(DECOR_LIGHT_LIST)), () => {
        textureStore(this.lightList, ivec3(rank.add(1), 0, 0), vec4(float(self), 0, 0, 0)).toWriteOnly();
      });
      If(self.equal(0), () => {
        textureStore(this.lightList, ivec3(0, 0, 0), vec4(float((total as Node).min(DECOR_LIGHT_LIST)), brightest, 0, 0)).toWriteOnly();
      });
    })().compute(count).setName('core/decor-lights');
  }

  /**
   * C208: the flame as one ball of light, summed over its `count` brightest clusters: centre in the
   * world (w: vertical deviation), power (irradiance = power / r²; w: sideways deviation). Mirror:
   * decorFlame. Constant over a mesh: to be evaluated per vertex, never per pixel.
   */
  flame(count: number): { at: Node; power: Node } {
    const run = (wanted: 'at' | 'power') => (Fn(() => {
      const listed: Node = (int(texture3D(this.lightList).load(ivec3(0, 0, 0)).level(float(0)).r) as Node).min(count).toVar();
      const power: Node = vec3(0).toVar(), centre: Node = vec3(0).toVar(), square: Node = vec3(0).toVar(), luma: Node = float(0).toVar();
      Loop({ start: int(0), end: listed, type: 'int', condition: '<' }, ({ i: slot }: { i: Node }) => {
        const { cluster, to } = this.lightAt(slot);
        const rgb: Node = texture3D(this.clusterPower).load(cluster).level(float(0)).rgb.toVar(), l: Node = dot(rgb, vec3(...DECOR_LIGHT_LUMA)).toVar();
        power.addAssign(rgb); luma.addAssign(l); centre.addAssign(to.mul(l)); square.addAssign(to.mul(to).mul(l));
      });
      const mean: Node = centre.div(max(luma, 1e-20)).toVar(), size = this.blockWorld;
      // One emission cell of its own, or a flame in a single cluster would be a point.
      const spread: Node = max(square.div(max(luma, 1e-20)).sub(mean.mul(mean)), vec3(0)).add(1 / 3).sqrt().mul(size).toVar();
      return wanted === 'at'
        ? vec4(mean.mul(size).add(vec3(this.boxMin.x, this.boxMin.y, this.boxMin.z)), spread.y)
        : vec4(power.mul((DECOR_LIGHT_CLUSTER * size) ** 3), spread.x.add(spread.z).mul(0.5));
    }) as Node)().toVarying(`v_flame_${wanted}`);
    return { at: run('at'), power: run('power') };
  }

  /** Centre of a listed cluster, in emission cells (mirror: the `to` of decorGather). */
  private lightAt(slot: Node): { cluster: Node; to: Node } {
    const clusters = this.clusterDims;
    const index: Node = int(texture3D(this.lightList).load(ivec3(slot.add(1), 0, 0)).level(float(0)).r);
    const cluster: Node = ivec3(index.mod(clusters[0]), index.div(clusters[0]).mod(clusters[1]), index.div(clusters[0] * clusters[1]));
    const centre = texture3D(this.clusterCentre).load(cluster).level(float(0)).xyz;
    return { cluster, to: vec3(cluster).add(centre).mul(DECOR_LIGHT_CLUSTER) };
  }

  /**
   * Mirror: decorVisibility. One invocation per (receiver, listed light): a
   * walk through every cell the segment crosses (grid traversal), at most the
   * sum of the cell offsets on the three axes plus two steps. Three sampled
   * inputs, one storage output. Slots beyond the list are left as they are
   * (never read).
   */
  private buildVisibilityPass(): Node {
    const d = this.cellDims, s = this.block, receivers = d[0] * d[1] * d[2];
    const last = ivec3(d[0] - 1, d[1] - 1, d[2] - 1);
    const axes: Node[] = [ivec3(1, 0, 0), ivec3(0, 1, 0), ivec3(0, 0, 1)];
    return Fn(() => {
      const c: Node = this.cellOf(instanceIndex.mod(receivers), d);
      const slot: Node = int(instanceIndex.div(receivers));
      const listed = int(texture3D(this.lightList).load(ivec3(0, 0, 0)).level(float(0)).r);
      If(slot.lessThan(listed), () => {
        const from = vec3(c).add(0.5);
        const { to } = this.lightAt(slot);
        const delta: Node = to.sub(from);
        // Everything the walk reuses is held in a variable BEFORE the loop. An expression first used
        // inside one branch of the loop is only evaluated in that branch: the other branches then read
        // it unset (first version of this walk: the cell stopped advancing, 41 000 of 196 000 pairs of
        // the wood fire saw through logs; found by comparing this texture with the mirror).
        const source: Node = (ivec3(floor(to) as Node) as Node).clamp(ivec3(0), last).toVar();
        const cell: Node = (ivec3(c) as Node).toVar();
        // Per-axis choices are written with step() and mix(), never select(): with a vector condition
        // this TSL emits `if (all(condition))`, one choice for the three axes (second version of this
        // walk: every segment whose components did not share a sign started from the wrong faces).
        const moving: Node = stepFunction(vec3(DECOR_LIGHT_PARALLEL), abs(delta)); // 1 where the segment moves along the axis
        const safe: Node = mix(vec3(1), delta, moving);
        const step: Node = (ivec3(sign(delta) as Node) as Node).toVar();
        // Parameter at which the segment leaves the current cell along each axis, and its increment per cell.
        const ahead: Node = max(sign(delta) as Node, vec3(0)); // 1 toward +, 0 toward −
        const next: Node = mix(vec3(DECOR_LIGHT_NEVER), vec3(c).add(ahead).sub(from).div(safe), moving).toVar();
        const span: Node = mix(vec3(DECOR_LIGHT_NEVER), vec3(1).div(abs(safe)), moving).toVar();
        const reach: Node = abs(source.sub(c));
        const limit: Node = (int(reach.x.add(reach.y).add(reach.z).add(2)) as Node).toVar();
        const visibility = float(1).toVar();
        Loop({ start: int(0), end: limit, type: 'int', condition: '<' }, () => {
          // The cell that holds the light does not hide it: the walk ends there.
          If(dot(abs(vec3(cell.sub(source))), vec3(1)).lessThan(0.5), () => { Break(); });
          const cover = texture3D(this.emission).load(cell).level(float(0)).a;
          visibility.mulAssign(float(1).sub(cover.mul(s).clamp(0, 1)));
          If(visibility.lessThan(DECOR_LIGHT_OPAQUE), () => {
            visibility.assign(0);
            Break();
          });
          // Enter the next cell through the nearest face (ties: x, then y, then z).
          const advance = (axis: number, parameter: Node) => {
            If(parameter.greaterThan(1), () => { Break(); }); // the segment ends inside this cell
            cell.addAssign(step.mul(axes[axis]));
            next.addAssign(span.mul(vec3(axes[axis])));
          };
          If(next.x.lessThanEqual(next.y).and(next.x.lessThanEqual(next.z)), () => { advance(0, next.x); })
            .ElseIf(next.y.lessThanEqual(next.z), () => { advance(1, next.y); })
            .Else(() => { advance(2, next.z); });
        });
        textureStore(this.visibility, ivec3(c.x, c.y, c.z.add(slot.mul(d[2]))), vec4(visibility, 0, 0, 0)).toWriteOnly();
      });
    })().compute(receivers * DECOR_LIGHT_LIST).setName('core/decor-visibility');
  }

  /** Mirror: decorGather. One invocation per receiver, one read of each listed light. Four sampled inputs, two storage outputs. */
  private buildGatherPass(): Node {
    const d = this.cellDims, n = DECOR_LIGHT_CLUSTER;
    const luminance = vec3(...DECOR_LIGHT_LUMA);
    return Fn(() => {
      const c: Node = this.cellOf(instanceIndex, d);
      const fluence = vec3(0).toVar(), direction = vec3(0).toVar(), luma = float(0).toVar(), distance = float(0).toVar();
      // Every receiver is computed, solid ones too: a surface that reads into a solid cell gets
      // the bounced share (its own cell hides the direct light), never a black hole.
      {
        const from = vec3(c).add(0.5);
        const listed = int(texture3D(this.lightList).load(ivec3(0, 0, 0)).level(float(0)).r);
        Loop({ start: int(0), end: listed, type: 'int', condition: '<' }, ({ i: slot }: { i: Node }) => {
          const { cluster, to } = this.lightAt(slot);
          const power = texture3D(this.clusterPower).load(cluster).level(float(0));
          {
            const delta = to.sub(from);
            const span = length(delta);
            const reach = max(span, DECOR_LIGHT_MIN_DISTANCE);
            const visibility = texture3D(this.visibility).load(ivec3(c.x, c.y, c.z.add(slot.mul(d[2])))).level(float(0)).r;
            // ε̄ · V / r² with V = n³ · blockWorld³ and r = reach · blockWorld. The hidden part arrives
            // by bounces only (DECOR_LIGHT_BOUNCE) and has no direction.
            const geometry = float(n ** 3 * this.blockWorld).div(reach.mul(reach));
            const far = max(reach, DECOR_LIGHT_BOUNCE_REACH);
            const bounced = float(n ** 3 * this.blockWorld * DECOR_LIGHT_BOUNCE).div(far.mul(far)).mul(float(1).sub(visibility));
            const weight = power.rgb.mul(geometry.mul(visibility).add(bounced));
            const l = dot(weight, luminance);
            fluence.addAssign(weight);
            luma.addAssign(l);
            distance.addAssign(l.mul(reach).mul(this.blockWorld));
            const seen = dot(power.rgb, luminance).mul(geometry).mul(visibility);
            direction.addAssign(select(span.greaterThan(1e-6), delta.div(max(span, 1e-6)).mul(seen), vec3(0)));
          }
        });
      }
      const inverse = select(luma.greaterThan(0), float(1).div(max(luma, 1e-20)), float(0));
      textureStore(this.irradiance, c, vec4(min(fluence, vec3(DECOR_LIGHT_MAX)), distance.mul(inverse))).toWriteOnly();
      textureStore(this.direction, c, vec4(direction.mul(inverse), 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/decor-irradiance');
  }
}
