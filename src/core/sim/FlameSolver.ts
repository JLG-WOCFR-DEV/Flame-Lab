import { airEffect, AIR_OXYGEN, ORDINARY_AIR, OXYGEN_LIMIT, windMixing } from './fireLaws.ts';
import { stepWindFeed, windFeedGain } from './windFeed.ts';
import { windAtTime, type WindGust } from './windGust.ts';
/**
 * Flame Core v2 GPU solver (Three.js r185 TSL compute).
 *
 * One `step(dt)` encodes, in order:
 *   curl(velA)                      → curl
 *   advectScalars(scalA, velA)      → scalB            (RK2 semi-Lagrangian)
 *   [maccormack(scalA, scalB)]      → scalC            (bounded, optional)
 *   react(scalB|C)                  → scalA            (sources, combustion, cooling)
 *   advectVelocity(velA, curl, scalA) → velB           (buoyancy, confinement, turbulence, brushes)
 *   divergence(velB, scalA)         → rhs₀             (minus expansion source)
 *   V-cycle(s) on pressure          → q₀ in pA₀        (warm-started)
 *   project(velB, pA₀)              → velA
 * Every field ends a step where it started; no ping-pong bookkeeping on CPU.
 * C81, only while combustion.oxygenDemand > 0 (a TypeScript choice, no shader
 * branch): the same passes in their oxygen variant (combustion.ts). The
 * deficit D rides in velocity.w: advectScalars writes the transported Dₐ to
 * scalB.w (maccormack copies it to scalC.w), react burns within 1 − Dₐ,
 * advectVelocity writes clamp(Dₐ + q·dt·R) to velB.w and project copies it.
 * Rule for D across switches: the historic graphs leave velocity.w at 0
 * (fresh air), so turning the model on starts from fresh air, and turning it
 * off zeroes D at the next projection; reset() also clears it. The oxygen
 * graphs are built once, on first use; the dispatch count is unchanged.
 * C52, recipes with combustible solids only (solidFuel.ts), first in the step:
 *   pyrolysis(woodA, scalA)          → woodB            (heating, wood release, char)
 *   woodCopy(woodB)                  → woodA
 * and the reaction then injects the released wood as fuel. Without wood the
 * graph and the dispatch count are those of the six parity recipes.
 * C53, recipes with collapse groups only (collapse.ts), once per erosion tick
 * of simulated time, before the wood passes:
 *   supportSum(woodA, groups)        → partials         (per z slice and group)
 *   collapse(partials, stateB)       → stateA           (monotone fall flags)
 *   stateCopy(stateA)                → stateB
 *   solidEffective(occupancy, woodA, stateA) → solidMask, then the solid hierarchy
 *
 * Mirrors: combustion.ts (react), multigrid.ts (smooth/residual/restrict/
 * prolong/boundaries). Keep them in lockstep.
 *
 * Invariants: no GPU→CPU readback, no allocation per step, explicit
 * dispose(), all toggles are uniforms or CPU dispatch choices.
 */
import { BED_SIZE, type WetFuel } from './emitters.ts';
import { JetStreamNodes } from './jetStreamNodes.ts';
import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  cross,
  exp,
  float,
  floor,
  instanceIndex,
  int,
  uvec3,
  ivec3,
  length,
  max,
  min,
  mix,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  texture3D,
  textureStore,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  DEFAULT_COMBUSTION, FUEL_MAX, HEAT_MAX, OXYGEN_MIX_CURL_REF, OXYGEN_MIX_FACE_CAP, OXYGEN_Q_EPSILON, SOOT_MAX,
  SOOT_OXIDATION_GATE_WIDTH, oxygenModelActive, type CombustionParams,
} from './combustion.ts';
import {
  PLUME_BREATH_WAVES, PLUME_BROAD_GAIN, PLUME_BROAD_OFFSET, PLUME_BROAD_RISE, PLUME_BROAD_SCALE, PLUME_BROAD_WEIGHT,
  PLUME_BUOYANCY_BREATH, PLUME_EDDY_SURGE, PLUME_FINE_GAIN, PLUME_FINE_OFFSET, PLUME_FINE_RISE, PLUME_FINE_SCALE,
  PLUME_FINE_WEIGHT, PLUME_FUEL_BOUNDS, PLUME_FUEL_BREATH, PLUME_FUEL_POCKET, PLUME_HEIGHT_FLOOR, PLUME_HEIGHT_FULL,
  PLUME_BASE_SHARE, PLUME_POCKET_OFFSET, PLUME_POCKET_RISE, PLUME_POCKET_SCALE, PLUME_SOOT_FULL, PLUME_SOOT_MIN,
  PLUME_SOOT_SHARE, TSL_ONLY_FLOW_KEYS, frozenFlowParams, plumeFreedomActive, type TslOnlyFlowKey,
} from './plumeFreedom.ts';
export { TSL_ONLY_FLOW_KEYS, frozenFlowParams, plumeFreedomActive, type TslOnlyFlowKey };
import { BRUSH_VEC4_COUNT, MAX_BRUSHES, FUEL_NOISE_SCALE, fuelEdgeAmplitude, fuelFalloffAmount, packBrushes, type FlameBrush } from './emitters.ts';
import { DEFAULT_VCYCLE, SOLID_CELL, coarseSweepsFor, planMultigridLevels, validateSchedule, type BoundaryFlags, type MultigridLevel, type VCycleSchedule } from './multigrid.ts';
import type { GridSpec } from './gridSpec.ts';
import { MovingObstacleNodes } from './movingObstacleNodes.ts';
import type { MovingObstacle } from './movingObstacle.ts';
import { NOISE_SIZE, createNoiseVolumeData } from '../noise.ts';
import { SPONGE_TOP_SCALE, VISCOSITY_DIFFUSION_CAP } from './stabilizers.ts';
import { CONDUCTION_DIFFUSION_CAP, DEFAULT_SOLID_FUEL, VAPOUR_MIN_SHARE, VENTS, vapourBox, vapourWeights, type SolidFuelParams, type WoodBox } from './solidFuel.ts';
import type { WoodWetness } from './woodWetness.ts';
import { wetNearest } from '../render/woodWetnessNode.ts';
import { MAX_COLLAPSE_GROUPS, PUFF, type CollapseGroup, type CollapseLayout, type CollapsePuff } from './collapse.ts';
import { TALLY_BURNING } from './woodTally.ts';

/** TSL nodes are dynamically typed in r185; keep `any` confined to this alias. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
const loop = Loop as (...args: Node[]) => Node;

export interface FlowParams {
  /** Upward acceleration per unit heat (m/s²). */
  buoyancy: number;
  /** Downward acceleration per unit soot (m/s²). */
  sootWeight: number;
  /** Vorticity confinement ε (dimensionless, scaled by h). */
  vorticity: number;
  /** Extra confinement factor inside hot gas. */
  vorticityFlameBoost: number;
  /** Turbulence acceleration (m/s²) inside hot gas. */
  turbulence: number;
  /** Turbulence noise frequency (1/m). */
  turbulenceScale: number;
  /** Upward scroll of the turbulence pattern (m/s). */
  turbulenceRise: number;
  /** Velocity drag (1/s). */
  drag: number;
  /** C48 stabilizers (stabilizers.ts): confinement heat band, inactive when max ≤ min. */
  confinementHeatMin: number;
  confinementHeatMax: number;
  /** Confinement cut near fuel sources, 0–1. */
  confinementSourceCut: number;
  /** Confinement ramp height above the domain floor (m); 0 = off. */
  confinementFloor: number;
  /** Hot-gas viscosity (m²/s) and its growth per unit heat; 0 = off. */
  viscosity: number;
  viscosityHeat: number;
  /** Side (horizontal velocity) and top (soot) sponge rates (1/s); 0 = off. */
  spongeSide: number;
  spongeTop: number;
  /** Side sponge width in cells (the top sponge is twice as deep). */
  spongeCells: number;
  /** C221: dual-scale billowing eddy multiplier (0 = off, TSL only). */
  plumeEddy: number;
  /** C221: slow lull/surge breathing modulation (0 = off, TSL only). */
  plumePulse: number;
  /** C243: share of the gas of still brushes that leaves by vents (solidFuel.ts ventShare), 0–1; the total stays the same (0 = off, TSL only). */
  sourceVents: number;
  /** C243: cycles of the vent pattern per metre. */
  ventScale: number;
  /** C248: how much a wind stokes the wood and the coals (windFeed.ts); gas ×(1 + windFeed × level) (0 = off, TSL only). */
  windFeed: number;
  /** C249: how much a wind mixes the air into the flame, which then burns faster (fireLaws.ts windMixing) (0 = off, TSL only). */
  windMix: number;
  /** C249: oxygen of the air, in percent of the volume (21 = ordinary air), and pressure against sea level (1). TSL only. */
  oxygen: number;
  pressure: number;
  /** C249: oxygen below which this fuel goes out (%). TSL only. */
  oxygenLimit: number;
  /** C249: gas and soot given by another fuel, against that of the recipe (1). TSL only. */
  gasFlow: number;
  gasSoot: number;
  /** Constant wind acceleration (m/s²). */
  wind: [number, number, number];
}

export const DEFAULT_FLOW: FlowParams = {
  buoyancy: 5.5,
  sootWeight: 0.6,
  vorticity: 0.35,
  vorticityFlameBoost: 1.5,
  turbulence: 5,
  turbulenceScale: 3,
  turbulenceRise: 0.8,
  drag: 0.15,
  confinementHeatMin: 0,
  confinementHeatMax: 0,
  confinementSourceCut: 0,
  confinementFloor: 0,
  viscosity: 0,
  viscosityHeat: 0,
  spongeSide: 0,
  spongeTop: 0,
  spongeCells: 5,
  plumeEddy: 0,
  plumePulse: 0,
  sourceVents: 0,
  ventScale: VENTS.scale,
  windFeed: 0,
  windMix: 0,
  oxygen: AIR_OXYGEN,
  pressure: 1,
  oxygenLimit: OXYGEN_LIMIT,
  gasFlow: 1,
  gasSoot: 1,
  wind: [0, 0, 0],
};

const COMBUSTION_KEYS = Object.keys(DEFAULT_COMBUSTION) as (keyof CombustionParams)[];
const FLOW_SCALAR_KEYS = Object.keys(DEFAULT_FLOW).filter((key) => key !== 'wind') as Exclude<keyof FlowParams, 'wind'>[];

export interface FlameSolverOptions {
  /** C250: a burning stream feeds the grid (jetStream.ts); false or absent: the historic graphs. */
  stream?: boolean;
  /** C74 experimental analytic wall. False preserves the original shader graphs. */
  movingObstacle?: boolean;
  emptyPressureDomain?: boolean;
  renderer: THREE.WebGPURenderer;
  grid: GridSpec;
  /** World position of the domain floor centre. */
  floorCenter?: [number, number, number];
  boundary?: BoundaryFlags;
  schedule?: VCycleSchedule;
  /** V-cycles per step (1 interactive, 2 for stills). */
  pressureCycles?: number;
  /** Bounded MacCormack on scalars (sharper fronts, +1 pass). */
  maccormack?: boolean;
  /** C52: combustible bounding box (solidFuel.ts woodBoxOf). Null or absent: no wood passes. */
  woodBox?: WoodBox | null;
  /** C188: spread (m) of the gas released by the wood (solidFuel.ts vapourSpread); 0 or absent: the historic graph. */
  woodVapour?: number;
  /** C203: the wood keeps the water it receives (solidFuel.ts soakWood); false or absent: the historic graph. */
  wallWater?: boolean;
  /** C53: erosion and collapse groups (its box replaces `woodBox`). */
  collapse?: { layout: CollapseLayout; groups: readonly CollapseGroup[]; puffs?: readonly CollapsePuff[] } | null;
  /** C171.3: wetness of the logs (woodWetness.ts) and its texture, read by the pyrolysis. */
  wetness?: { readonly map: THREE.DataTexture; readonly wetness: WoodWetness } | null;
}

/** C53 views for the log material: fall flags/times per group and the erosion threshold. */
/** Support wood no group ever has (C209). */
const RELEASED_LIMIT = 1e9;

export interface CollapseView {
  /** RGBA32F, MAX_COLLAPSE_GROUPS × 1 × 1: [fallen, fall time, support sum, 0]. */
  readonly state: THREE.Storage3DTexture;
  readonly erosionThreshold: Node;
  readonly time: Node;
}

/** C52 wood field: RGBA32F [w, θ, e, c] over the combustible bounding box. */
export interface WoodField {
  readonly texture: THREE.Storage3DTexture;
  readonly offset: readonly [number, number, number];
  readonly dims: readonly [number, number, number];
  /** R8 wood occupancy of the box cells (> 0.5: wood). */
  readonly init: THREE.Data3DTexture;
}

interface LevelTextures {
  level: MultigridLevel;
  /** Level dims as a uniform (Vector3) so every level shares one WGSL program. */
  dims: Node;
  /** h² of the level as a uniform. */
  h2: Node;
  a: THREE.Storage3DTexture;
  b: THREE.Storage3DTexture;
  rhs: THREE.Storage3DTexture;
  solid: THREE.Storage3DTexture;
}

type ConstDims = readonly [number, number, number];
/** Constant dims (fine grid) or a Vector3 uniform node (multigrid level). */
type Dims = ConstDims | Node;
const isConstDims = (dims: Dims): dims is ConstDims => Array.isArray(dims);

interface BrushSlot {
  v: Node[];
}

export class FlameSolver {
  gust?: WindGust;
  get effectiveWind() { return windAtTime(this.flow.wind, this.gust, this.simulationTime); }
  /** C248: multiplier of the gas and of the sparks; 1 in still air. */
  get windFeed(): number { return windFeedGain(this.feedLevel, this.flow.windFeed); }
  /** C249: gas given by this fuel in this air, against the recipe in ordinary air. */
  get gasGiven(): number { return airEffect(this.flow).gas * this.flow.gasFlow; }
  readonly grid: GridSpec;
  readonly levels: readonly MultigridLevel[];

  /** Final fields of the last step, sampled by the renderer. */
  readonly velocity: THREE.Storage3DTexture;
  readonly scalars: THREE.Storage3DTexture;
  /**
   * Obstacle occupancy (1 = solid), linear-filtered for the renderer. R8 data
   * uploaded by setSolidMask; with C53 collapses, the RGBA16F effective solid
   * written on the GPU from that occupancy.
   */
  readonly solidMask: THREE.Texture;
  readonly noise: THREE.Data3DTexture;
  /** C52 wood reserve, sampled by the cabin's log material; null without combustible solids. */
  readonly woodField: WoodField | null;
  /** Vorticity (xyz) and its magnitude (w), sampled by the field views only. */
  get curlField(): THREE.Storage3DTexture { return this.curl; }
  /** Fine-level pressure of the last projection (r32float: texel loads only), for the field views. */
  get pressureField(): THREE.Storage3DTexture { return this.pressure[0].a; }

  readonly uniforms: {
    time: Node; dt: Node; /** C177: speed of the wood against the gas, and its inverse (1, 1: together). */ woodRate: Node; h: Node; origin: Node; worldSize: Node;
    topOpen: Node; sidesOpen: Node;
  };

  combustion: CombustionParams = { ...DEFAULT_COMBUSTION };
  solidFuel: SolidFuelParams = { ...DEFAULT_SOLID_FUEL };
  flow: FlowParams = { ...DEFAULT_FLOW, wind: [...DEFAULT_FLOW.wind] };
  pressureCycles: number;
  maccormack: boolean;
  simulationTime = 0;
  /** C248: stoking of the coals by the wind, 0…1, behind the wind. */
  private feedLevel = 0;

  private readonly renderer: THREE.WebGPURenderer;
  private readonly moving: MovingObstacleNodes | null;
  /** C250: the stream of the recipe, set once per step; null without one. */
  readonly stream: JetStreamNodes | null;
  private readonly schedule: VCycleSchedule;
  private readonly owned: { dispose(): void }[] = [];
  private readonly velB: THREE.Storage3DTexture;
  private readonly scalB: THREE.Storage3DTexture;
  private readonly scalC: THREE.Storage3DTexture;
  private readonly curl: THREE.Storage3DTexture;
  private readonly pressure: LevelTextures[];
  private readonly combustionUniforms: Record<keyof CombustionParams, Node>;
  private readonly flowUniforms: Record<Exclude<keyof FlowParams, 'wind'>, Node> & { wind: Node };
  private readonly brushSlots: BrushSlot[];
  private readonly solidFuelUniforms: Record<keyof SolidFuelParams, Node>;
  /** C176.3: local wood bellows jet (xyz = center, w = radius) and (x = softness, y = intensity). */
  private readonly bellowsPosRadius = uniform(new THREE.Vector4(0, 0, 0, 0));
  private readonly bellowsState = uniform(new THREE.Vector4(0, 0, 0, 0));
  private readonly woodNext: THREE.Storage3DTexture | null = null;
  /** C203: water 0…1 in the wood cells (R32F, over the wood box); null: the wood keeps none. */
  readonly wallWater: THREE.Storage3DTexture | null = null;
  private readonly wallWaterNext: THREE.Storage3DTexture | null = null;
  private readonly woodInit: THREE.Data3DTexture | null = null;
  /** C188: gas spread around the wood, (Σe, share of fluid) over its own box; null: the historic injection. */
  private readonly vapour: { readonly a: THREE.Storage3DTexture; readonly b: THREE.Storage3DTexture; readonly offset: [number, number, number]; readonly dims: [number, number, number]; readonly weights: number[] } | null = null;
  private readonly vapourPasses: Node[] = [];
  /** C176.2: cells of the logs that may be added, their place selector and their pass; null without a reserve. */
  private readonly woodReserve: { readonly map: THREE.Data3DTexture; readonly base: Uint8Array; readonly slot: Node; readonly wetLogs: Node } | null = null;
  private woodAddPass: Node = null;
  private woodAddPending = -1;
  private readonly wetness: { readonly map: THREE.DataTexture; readonly wetness: WoodWetness } | null;
  /** CPU occupancy uploaded by setSolidMask (the solid mask itself without collapses). */
  private readonly solidSource: THREE.Data3DTexture;
  private readonly collapseData: {
    groups: THREE.Data3DTexture;
    partials: THREE.Storage3DTexture;
    stateA: THREE.Storage3DTexture;
    stateB: THREE.Storage3DTexture;
    limits: [Node, Node];
    limitValues: number[];
  } | null = null;
  /** C209: where and when the fallen groups land (none: no puff of ash). */
  private readonly puffs: readonly CollapsePuff[] = [];
  /** C209: groups whose supports no longer hold, whatever wood they have left (until the reset). */
  private readonly released: boolean[] = Array<boolean>(MAX_COLLAPSE_GROUPS).fill(false);
  private collapsePasses: { reset: Node; tick: Node[] } | null = null;
  /** C203: count of the standing wood, encoded only when asked for (readTally). */
  private readonly tally: { readonly row: THREE.Storage3DTexture; readonly pass: Node; pending: boolean } | null = null;
  private nextTick = 0;
  private readonly packedBrushes = new Float32Array(MAX_BRUSHES * BRUSH_VEC4_COUNT * 4);
  /** r185 compute() encodes/submits synchronously after renderer initialization. */
  private readonly stepBatch: Node[] = [];
  private readonly dryBed = new THREE.DataTexture(new Uint8Array(BED_SIZE ** 2).fill(255), BED_SIZE, BED_SIZE, THREE.RedFormat);
  private bedRevision = 0;
  setWetBed(wet?: WetFuel) {
    const revision = wet?.revision ?? 0;
    if (revision === this.bedRevision) return;
    this.bedRevision = revision;
    if (wet) this.dryBed.image.data!.set(wet.bed);
    else this.dryBed.image.data!.fill(255);
    this.dryBed.needsUpdate = true;
  }
  private readonly fuelProfiles = Array.from({ length: MAX_BRUSHES }, () => uniform(new THREE.Vector3(0, 0, 1)));
  private profileActive = false;
  private readonly profileGraphs: { reactFromB: Node; reactFromC: Node }[] = [];
  private brushes: readonly FlameBrush[] = [];
  private readonly emptyPressureDomain: Node | null;
  private maskIsEmpty = true;
  private useEmptyPressure = false;
  private solidDirty = true;
  private clearPending = true;
  private disposed = false;

  private readonly passes: {
    clear: Node[];
    solid: Node[];
    curl: Node;
    advectScalars: Node;
    maccormack: Node;
    reactFromB: Node;
    reactFromC: Node;
    advectVelocity: Node;
    divergence: Node;
    vCycle: Node[];
    project: Node;
  };
  /** C81 oxygen variants of the per-step passes, built on first use (never per step). */
  private oxygenPasses: Pick<FlameSolver['passes'], 'advectScalars' | 'maccormack' | 'reactFromB' | 'reactFromC' | 'advectVelocity' | 'project'> | null = null;
  /** C221 free-plume variants indexed by `(oxygen ? 2 : 0) + (profile ? 1 : 0)`, built on first use. */
  private readonly plumePasses: ({ reactFromB: Node; reactFromC: Node; advectVelocity: Node } | undefined)[] = [];
  /** C52 wood passes (the reset pass also joins `passes.clear`); null without wood. */
  private readonly woodPasses: { pyrolysis: Node; copy: Node } | null;

  constructor(options: FlameSolverOptions) {
    this.dryBed.minFilter = this.dryBed.magFilter = THREE.LinearFilter;
    this.dryBed.needsUpdate = true;
    this.owned.push(this.dryBed);
    if (options.movingObstacle && (options.woodBox || options.collapse)) throw new Error('Palette et bois combustible ne sont pas combinables dans ce prototype.');
    this.moving = options.movingObstacle ? new MovingObstacleNodes() : null;
    this.stream = options.stream ? new JetStreamNodes() : null;
    this.emptyPressureDomain = options.emptyPressureDomain && !options.movingObstacle && !options.collapse ? uniform(0) : null;
    this.renderer = options.renderer;
    this.grid = options.grid;
    this.schedule = options.schedule ?? DEFAULT_VCYCLE;
    validateSchedule(this.schedule);
    this.pressureCycles = Math.max(1, Math.round(options.pressureCycles ?? 1));
    this.maccormack = options.maccormack ?? true;
    this.levels = planMultigridLevels(this.grid.dims);

    const [nx, ny, nz] = this.grid.dims;
    this.velocity = this.storage('core/velocity-a', this.grid.dims, 'vector');
    this.velB = this.storage('core/velocity-b', this.grid.dims, 'vector');
    this.scalars = this.storage('core/scalars-a', this.grid.dims, 'vector');
    this.scalB = this.storage('core/scalars-b', this.grid.dims, 'vector');
    this.scalC = this.storage('core/scalars-c', this.grid.dims, 'vector');
    this.curl = this.storage('core/curl', this.grid.dims, 'vector');
    this.pressure = this.levels.map((level, index) => ({
      level,
      a: this.storage(`core/pressure-a-${index}`, level.dims, 'scalar'),
      b: this.storage(`core/pressure-b-${index}`, level.dims, 'scalar'),
      rhs: this.storage(`core/rhs-${index}`, level.dims, 'scalar'),
      solid: this.storage(`core/solid-${index}`, level.dims, 'scalar'),
      dims: uniform(new THREE.Vector3(...level.dims)),
      h2: uniform((this.grid.cellSize * level.spacingScale) ** 2),
    }));

    this.solidSource = new THREE.Data3DTexture(new Uint8Array(nx * ny * nz), nx, ny, nz);
    this.solidSource.name = 'core/solid-mask';
    this.solidSource.format = THREE.RedFormat;
    this.solidSource.type = THREE.UnsignedByteType;
    this.solidSource.minFilter = THREE.LinearFilter;
    this.solidSource.magFilter = THREE.LinearFilter;
    this.solidSource.unpackAlignment = 1;
    this.solidSource.needsUpdate = true;
    this.owned.push(this.solidSource);
    // C53: the effective solid is GPU-written; every consumer samples it unchanged.
    this.solidMask = options.collapse ? this.storage('core/solid-effective', this.grid.dims, 'vector') : this.solidSource;

    this.noise = new THREE.Data3DTexture(createNoiseVolumeData(), NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
    this.noise.name = 'core/noise';
    this.noise.format = THREE.RGBAFormat;
    this.noise.type = THREE.UnsignedByteType;
    this.noise.minFilter = THREE.LinearFilter;
    this.noise.magFilter = THREE.LinearFilter;
    this.noise.wrapS = THREE.RepeatWrapping;
    this.noise.wrapT = THREE.RepeatWrapping;
    this.noise.wrapR = THREE.RepeatWrapping;
    this.noise.needsUpdate = true;
    this.owned.push(this.noise);

    const floor = options.floorCenter ?? [0, 0, 0];
    const boundary = options.boundary ?? { topOpen: 1, sidesOpen: 1 };
    this.uniforms = {
      time: uniform(0),
      dt: uniform(1 / 60),
      woodRate: uniform(new THREE.Vector2(1, 1)),
      h: uniform(this.grid.cellSize),
      origin: uniform(new THREE.Vector3(
        floor[0] - this.grid.worldSize[0] / 2,
        floor[1],
        floor[2] - this.grid.worldSize[2] / 2,
      )),
      worldSize: uniform(new THREE.Vector3(...this.grid.worldSize)),
      topOpen: uniform(boundary.topOpen),
      sidesOpen: uniform(boundary.sidesOpen),
    };
    this.combustionUniforms = Object.fromEntries(
      Object.entries(this.combustion).map(([key, value]) => [key, uniform(value)]),
    ) as Record<keyof CombustionParams, Node>;
    const { wind, ...scalarFlow } = this.flow;
    this.flowUniforms = {
      ...(Object.fromEntries(Object.entries(scalarFlow).map(([key, value]) => [key, uniform(value)])) as Record<Exclude<keyof FlowParams, 'wind'>, Node>),
      wind: uniform(new THREE.Vector3(...wind)),
    };
    this.brushSlots = Array.from({ length: MAX_BRUSHES }, () => ({
      v: Array.from({ length: BRUSH_VEC4_COUNT }, () => uniform(new THREE.Vector4())),
    }));
    this.solidFuelUniforms = Object.fromEntries(
      Object.entries(this.solidFuel).map(([key, value]) => [key, uniform(value)]),
    ) as Record<keyof SolidFuelParams, Node>;

    this.wetness = options.wetness ?? null;
    const box = options.collapse?.layout.box ?? options.woodBox ?? null;
    if (box) {
      const [bx, by, bz] = box.dims;
      if (box.occupancy.length !== bx * by * bz) throw new RangeError('Boîte de bois incohérente.');
      if (box.offset.some((o, axis) => o < 0 || o + box.dims[axis] > this.grid.dims[axis])) throw new RangeError('Boîte de bois hors de la grille.');
      this.woodInit = new THREE.Data3DTexture(box.occupancy.slice(), bx, by, bz);
      this.woodField = { texture: this.storage('core/wood-a', box.dims, 'wood'), offset: [...box.offset], dims: [...box.dims], init: this.woodInit };
      this.woodNext = this.storage('core/wood-b', box.dims, 'wood');
      this.woodInit.name = 'core/wood-init';
      this.woodInit.format = THREE.RedFormat;
      this.woodInit.type = THREE.UnsignedByteType;
      this.woodInit.minFilter = THREE.NearestFilter;
      this.woodInit.magFilter = THREE.NearestFilter;
      this.woodInit.unpackAlignment = 1;
      this.woodInit.needsUpdate = true;
      this.owned.push(this.woodInit);
      if (options.wallWater) {
        this.wallWater = this.storage('core/wall-water-a', box.dims, 'scalar');
        this.wallWaterNext = this.storage('core/wall-water-b', box.dims, 'scalar');
      }
      if ((options.woodVapour ?? 0) > 0) {
        const { offset, dims } = vapourBox(box, this.grid.dims);
        this.vapour = { a: this.storage('core/vapour-a', dims, 'vector'), b: this.storage('core/vapour-b', dims, 'vector'), offset, dims, weights: vapourWeights(options.woodVapour!, this.grid.cellSize) };
      }
      if (box.reserve) {
        if (box.reserve.length !== bx * by * bz * 4) throw new RangeError('Réserve de bûches incohérente.');
        const map = new THREE.Data3DTexture(box.reserve.slice(), bx, by, bz);
        map.name = 'core/wood-reserve';
        map.format = THREE.RGBAFormat;
        map.type = THREE.UnsignedByteType;
        map.minFilter = map.magFilter = THREE.NearestFilter;
        map.unpackAlignment = 1;
        map.needsUpdate = true;
        this.owned.push(map);
        this.woodReserve = { map, base: box.occupancy.slice(), slot: uniform(new THREE.Vector4()), wetLogs: uniform(0) };
      }
    } else this.woodField = null;

    if (options.collapse && box) {
      const { layout, groups } = options.collapse;
      this.puffs = options.collapse.puffs ?? [];
      const [bx, by, bz] = box.dims;
      const data = new THREE.Data3DTexture(layout.groups.slice(), bx, by, bz);
      data.name = 'core/collapse-groups';
      data.format = THREE.RGBAFormat;
      data.type = THREE.UnsignedByteType;
      data.minFilter = THREE.NearestFilter;
      data.magFilter = THREE.NearestFilter;
      data.unpackAlignment = 1;
      data.needsUpdate = true;
      this.owned.push(data);
      const limitValues = Array.from({ length: MAX_COLLAPSE_GROUPS }, (_, g) => (groups[g] ? groups[g].threshold * layout.initialSupport[g] : 0));
      this.collapseData = {
        groups: data,
        partials: this.storage('core/collapse-partials', [bz, MAX_COLLAPSE_GROUPS, 1], 'scalar'),
        stateA: this.storage('core/collapse-state-a', [MAX_COLLAPSE_GROUPS, 1, 1], 'wood'),
        stateB: this.storage('core/collapse-state-b', [MAX_COLLAPSE_GROUPS, 1, 1], 'wood'),
        limits: [uniform(new THREE.Vector4(...limitValues.slice(0, 4))), uniform(new THREE.Vector4(...limitValues.slice(4, 8)))],
        limitValues,
      };
    }

    if (this.woodReserve) this.woodAddPass = this.woodReservePass();
    this.woodPasses = this.woodField ? { pyrolysis: this.pyrolysisPass(), copy: this.woodCopyPass() } : null;
    if (this.vapour) this.vapourPasses.push(this.vapourSourcePass(), this.vapourBlurPass(0), this.vapourBlurPass(1), this.vapourBlurPass(2));
    this.passes = this.buildPasses();
    if (this.collapseData) {
      this.collapsePasses = {
        reset: this.collapseResetPass(),
        tick: [this.supportSumPass(), this.collapseDecisionPass(), this.stateCopyPass(), ...this.passes.solid],
      };
      this.passes.clear.push(this.collapsePasses.reset);
      const row = this.storage('core/wood-tally', [this.woodField!.dims[2] + MAX_COLLAPSE_GROUPS, 1, 1], 'wood');
      this.tally = { row, pass: this.tallyPass(row), pending: false };
    }
  }

  /** C53 views for the log material; null without collapse groups. */
  get collapseView(): CollapseView | null {
    if (!this.collapseData) return null;
    return { state: this.collapseData.stateA, erosionThreshold: this.solidFuelUniforms.erosionThreshold, time: this.uniforms.time };
  }
  /** C171.4: initial wood of a full cell (uniform), for the ash of the log material. */
  get woodLoadNode(): Node {
    return this.solidFuelUniforms.woodLoad;
  }


  /** Extra dispatches of one erosion/collapse tick (0 without collapse groups). */
  get dispatchesPerTick(): number {
    return this.collapsePasses?.tick.length ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** World-space box of the simulation (min corner, size). */
  get bounds(): { min: THREE.Vector3; size: THREE.Vector3 } {
    return { min: this.uniforms.origin.value.clone(), size: this.uniforms.worldSize.value.clone() };
  }

  setMovingObstacle(body: MovingObstacle | null): void {
    if (this.disposed) throw new Error('FlameSolver détruit.');
    if (!this.moving) throw new Error('Option movingObstacle absente.');
    this.moving.set(body, this.grid.cellSize);
  }

  /** Share the analytic occupancy with the optional ember pass. */
  get movingObstacleCoverage(): Pick<MovingObstacleNodes, 'coverage'> | undefined { return this.moving ?? undefined; }

  setBrushes(brushes: readonly FlameBrush[]): void {
    if (brushes.length > MAX_BRUSHES) throw new RangeError(`Au plus ${MAX_BRUSHES} brosses.`);
    this.brushes = brushes;
    this.profileActive = false;
    for (let i = 0; i < MAX_BRUSHES; i += 1) {
      const brush = brushes[i];
      const active = brush?.enabled && brush.kind === 'fuel';
      const edge = active ? fuelEdgeAmplitude(brush) : 0;
      const falloff = active ? fuelFalloffAmount(brush) : 0;
      const gain = 1 + falloff * (brush?.fuelFalloffCompensation ?? 0);
      this.fuelProfiles[i].value.set(edge, falloff, gain);
      if (edge > 0 || falloff > 0) this.profileActive = true;
    }
    this.prepareProfileGraphs();
  }

  setCombustion(patch: Partial<CombustionParams>): void {
    this.combustion = { ...this.combustion, ...patch };
    this.prepareProfileGraphs();
  }

  setSolidFuel(patch: Partial<SolidFuelParams>): void {
    this.solidFuel = { ...this.solidFuel, ...patch };
  }

  setFlow(patch: Partial<FlowParams>): void {
    this.flow = { ...this.flow, ...patch, wind: [...(patch.wind ?? this.flow.wind)] as [number, number, number] };
  }

  setBoundary(flags: BoundaryFlags): void {
    this.uniforms.topOpen.value = flags.topOpen;
    this.uniforms.sidesOpen.value = flags.sidesOpen;
  }

  /** Switch the pressure stencil on a hot profile change without rebuilding the grid. */
  setEmptyPressureEnabled(enabled: boolean): void {
    this.useEmptyPressure = enabled;
    if (this.emptyPressureDomain) this.emptyPressureDomain.value = Number(enabled && this.maskIsEmpty);
  }

  /**
   * Replace the obstacle occupancy (x-fastest, 0…255). The multigrid solid
   * hierarchy is rebuilt on the next step, never per frame otherwise.
   */
  setSolidMask(data: Uint8Array): void {
    if (data.length !== this.grid.cellCount) {
      throw new RangeError(`Masque solide : ${data.length} valeurs pour ${this.grid.cellCount} cellules.`);
    }
    (this.solidSource.image.data as Uint8Array).set(data);
    this.solidSource.needsUpdate = true;
    if (this.emptyPressureDomain) {
      this.maskIsEmpty = !data.some(value => value !== 0);
      this.setEmptyPressureEnabled(this.useEmptyPressure);
    }
    this.solidDirty = true;
  }

  /** C177: how fast the wood heats, burns and cools against the gas; what it gives to the flames is a rate and stays the same. */
  setWoodRate(rate: number): void {
    const k = Number.isFinite(rate) ? Math.min(20, Math.max(0.05, rate)) : 1;
    this.uniforms.woodRate.value.set(k, 1 / k);
  }
  get woodRate(): number { return this.uniforms.woodRate.value.x; }

  /** C176.3: drive local bellows stoking on the wood pyrolysis pass (zero storage textures added). */
  setWoodBellows(center: readonly [number, number, number] | null, radius = 0, softness = 0, intensity = 0): void {
    if (!center || intensity <= 0 || radius <= 0) {
      this.bellowsPosRadius.value.set(0, 0, 0, 0);
      this.bellowsState.value.set(0, 0, 0, 0);
      return;
    }
    this.bellowsPosRadius.value.set(center[0], center[1], center[2], Math.max(0, radius));
    this.bellowsState.value.set(Math.max(0, softness), Math.min(1, Math.max(0, intensity)), 0, 0);
  }

  /**
   * C176.2: the log of place `slot` lands: its cells become fresh cold wood on
   * the next step, every other cell keeps its wood, heat and char. `mask` is the
   * new occupancy of the grid, `logs` the number of logs a water trace may wet.
   */
  addLog(slot: number, mask: Uint8Array, logs: number): void {
    const reserve = this.woodReserve;
    if (!reserve) throw new Error('Aucune place préparée pour une bûche.');
    const occupancy = this.woodInit!.image.data as Uint8Array, places = reserve.map.image.data as Uint8Array;
    for (let i = 0; i < occupancy.length; i += 1) if (places[i * 4 + slot] > 127) occupancy[i] = places[i * 4 + slot];
    this.woodInit!.needsUpdate = true;
    reserve.slot.value.set(Number(slot === 0), Number(slot === 1), Number(slot === 2), Number(slot === 3));
    reserve.wetLogs.value = logs;
    this.woodAddPending = slot;
    this.setSolidMask(mask);
  }

  /** C176.2: forget the added logs (scene reset); `mask` is the occupancy of the recipe alone. */
  removeAddedLogs(mask: Uint8Array, logs: number): void {
    const reserve = this.woodReserve;
    if (!reserve) return;
    (this.woodInit!.image.data as Uint8Array).set(reserve.base);
    this.woodInit!.needsUpdate = true;
    reserve.wetLogs.value = logs;
    this.woodAddPending = -1;
    this.setSolidMask(mask);
  }

  /**
   * C203: counts the standing wood now and gives the row (woodTally.ts readTallyRow), or null when there is
   * nothing to count or a count is already on its way. Never called by a frame, never awaited by one.
   */
  async readTally(): Promise<Float32Array | null> {
    const tally = this.tally;
    if (!tally || tally.pending || this.disposed || this.clearPending) return null;
    tally.pending = true;
    try {
      this.renderer.compute(tally.pass);
      const backend = this.renderer.backend as unknown as { copyTextureToBuffer(texture: THREE.Texture, x: number, y: number, width: number, height: number, layer: number): Promise<Float32Array> };
      return await backend.copyTextureToBuffer(tally.row, 0, 0, this.woodField!.dims[2] + MAX_COLLAPSE_GROUPS, 1, 0);
    } finally { tally.pending = false; }
  }

  /** C209: group `index` falls at the next tick, whatever its supports have left. */
  releaseGroup(index: number): void { if (index >= 0 && index < MAX_COLLAPSE_GROUPS) this.released[index] = true; }

  /** Zero every field on the next step (scene reset). */
  reset(): void {
    this.clearPending = true;
    this.simulationTime = 0;
    this.feedLevel = 0;
    this.setWoodBellows(null);
    // C53: the effective solid follows the reset wood and fall flags.
    if (this.collapsePasses) { this.solidDirty = true; this.nextTick = 0; }
    this.released.fill(false);
  }

  /** Clear fields and pressure now, without stepping or changing simulated time. */
  clearNow(): void {
    if (this.disposed) throw new Error('FlameSolver détruit.');
    this.renderer.compute(this.collapsePasses ? [...this.passes.clear, ...this.passes.solid] : this.passes.clear);
    this.clearPending = false;
    if (this.collapsePasses) { this.solidDirty = false; this.nextTick = this.solidFuel.erosionInterval; }
  }

  /**
   * Every compute pass the solver may encode, with uniforms synced for `dt`,
   * so a host can compile all pipelines up front (computeAsync). Running
   * them leaves scratch values: call reset() afterwards.
   */
  warmupPasses(dt: number): Node[] {
    this.syncUniforms(dt);
    const p = this.passes;
    // C81: the oxygen variants join only when the model is on at warmup time.
    const o = oxygenModelActive(this.combustion) ? this.oxygenGraphs() : null;
    const plume = plumeFreedomActive(this.flow) ? this.plumeGraphs(o !== null, this.profileActive) : null;
    const profile = this.profileActive ? this.profileGraphs[Number(o !== null)] : null;
    return [
      ...p.clear, ...p.solid, ...(this.collapsePasses?.tick.slice(0, 3) ?? []), ...(this.tally ? [this.tally.pass] : []),
      ...(this.woodAddPass ? [this.woodAddPass] : []),
      ...(this.woodPasses ? [this.woodPasses.pyrolysis, this.woodPasses.copy] : []), ...this.vapourPasses, p.curl, p.advectScalars, p.maccormack,
      p.reactFromB, p.reactFromC, p.advectVelocity, p.divergence, ...p.vCycle, p.project,
      ...(o ? [o.advectScalars, o.maccormack, o.reactFromB, o.reactFromC, o.advectVelocity, o.project] : []),
      ...(profile ? [profile.reactFromB, profile.reactFromC] : []),
      ...(plume ? [plume.reactFromB, plume.reactFromC, plume.advectVelocity] : []),
    ];
  }

  /** C221 free-plume variants, built once on first use (preserves bit-identical baseline graphs when off). */
  private plumeGraphs(oxygen: boolean, profile: boolean): { reactFromB: Node; reactFromC: Node; advectVelocity: Node } {
    const index = (oxygen ? 2 : 0) + (profile ? 1 : 0);
    const tag = `${oxygen ? '-o2' : ''}${profile ? '-profile' : ''}-plume`;
    return (this.plumePasses[index] ??= {
      reactFromB: this.reactPass(this.scalB, `core/react-b${tag}`, oxygen, profile, true),
      reactFromC: this.reactPass(this.scalC, `core/react-c${tag}`, oxygen, profile, true),
      advectVelocity: this.advectVelocityPass(oxygen, true),
    });
  }

  /** C81 oxygen variants, built once on first use. */
  private oxygenGraphs(): NonNullable<FlameSolver['oxygenPasses']> {
    this.oxygenPasses ??= {
      advectScalars: this.advectScalarsPass(true),
      maccormack: this.maccormackPass(true),
      reactFromB: this.reactPass(this.scalB, 'core/react-b-o2', true),
      reactFromC: this.reactPass(this.scalC, 'core/react-c-o2', true),
      advectVelocity: this.advectVelocityPass(true),
      project: this.projectPass(this.pressure[0].a, true),
    };
    return this.oxygenPasses;
  }

  private prepareProfileGraphs(): void {
    if (!this.profileActive) return;
    const oxygen = oxygenModelActive(this.combustion);
    const index = Number(oxygen);
    if (this.profileGraphs[index]) return;
    const suffix = oxygen ? 'profil-o2' : 'profil';
    const reactFromB = this.reactPass(this.scalB, `core/react-b-${suffix}`, oxygen, true);
    const reactFromC = this.reactPass(this.scalC, `core/react-c-${suffix}`, oxygen, true);
    this.profileGraphs[index] = { reactFromB, reactFromC };
    this.owned.push(reactFromB, reactFromC);
  }

  /** Number of compute dispatches one step encodes with current options. */
  get dispatchesPerStep(): number {
    return 6 + (this.maccormack ? 1 : 0) + (this.woodPasses ? 2 : 0) + this.vapourPasses.length + this.pressureCycles * this.passes.vCycle.length;
  }

  /** Encode one fixed simulation step. */
  step(dt: number): void {
    if (this.disposed) throw new Error('FlameSolver détruit.');
    this.syncUniforms(dt);
    const batch = this.stepBatch;
    let count = 0;
    if (this.clearPending) {
      for (let i = 0; i < this.passes.clear.length; i += 1) batch[count++] = this.passes.clear[i];
      this.clearPending = false;
    }
    if (this.solidDirty) {
      for (let i = 0; i < this.passes.solid.length; i += 1) batch[count++] = this.passes.solid[i];
      this.solidDirty = false;
      if (this.collapsePasses) this.nextTick = this.simulationTime + this.solidFuel.erosionInterval;
    } else if (this.collapsePasses && this.simulationTime + 1e-9 >= this.nextTick) {
      // C53 tick, scheduled from simulated time only (no readback).
      const tick = this.collapsePasses.tick;
      for (let i = 0; i < tick.length; i += 1) batch[count++] = tick[i];
      this.nextTick += Math.max(this.solidFuel.erosionInterval, 1e-3);
    }
    if (this.woodPasses) {
      if (this.woodAddPending >= 0) {
        batch[count++] = this.woodAddPass;
        batch[count++] = this.woodPasses.copy;
        this.woodAddPending = -1;
      }
      batch[count++] = this.woodPasses.pyrolysis;
      batch[count++] = this.woodPasses.copy;
      for (let i = 0; i < this.vapourPasses.length; i += 1) batch[count++] = this.vapourPasses[i];
    }
    // C81: oxygen variants while oxygenDemand > 0, the historic passes otherwise.
    const oxygen = oxygenModelActive(this.combustion);
    const p = oxygen ? this.oxygenGraphs() : this.passes;
    const plume = plumeFreedomActive(this.flow) ? this.plumeGraphs(oxygen, this.profileActive) : null;
    const reaction = plume ?? (this.profileActive ? this.profileGraphs[Number(oxygen)] : p);
    batch[count++] = this.passes.curl;
    batch[count++] = p.advectScalars;
    if (this.maccormack) {
      batch[count++] = p.maccormack;
      batch[count++] = reaction.reactFromC;
    } else batch[count++] = reaction.reactFromB;
    batch[count++] = plume ? plume.advectVelocity : p.advectVelocity;
    batch[count++] = this.passes.divergence;
    for (let cycle = 0; cycle < this.pressureCycles; cycle += 1) {
      for (let i = 0; i < this.passes.vCycle.length; i += 1) batch[count++] = this.passes.vCycle[i];
    }
    batch[count++] = p.project;
    batch.length = count;
    this.renderer.compute(batch);
    this.simulationTime += dt;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const resource of this.owned.splice(0)) resource.dispose();
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private storage(name: string, dims: readonly [number, number, number], kind: 'vector' | 'scalar' | 'wood'): THREE.Storage3DTexture {
    const texture = new THREE.Storage3DTexture(dims[0], dims[1], dims[2]);
    texture.name = name;
    if (kind === 'wood') {
      // rgba32float: a 1/60 s wood decrement (~2e-4) vanishes in half floats near 1.
      texture.format = THREE.RGBAFormat;
      texture.type = THREE.FloatType;
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
    } else if (kind === 'scalar') {
      // r32float: storage-capable in core WebGPU, not filterable → texel loads only.
      texture.format = THREE.RedFormat;
      texture.type = THREE.FloatType;
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
    } else {
      texture.format = THREE.RGBAFormat;
      texture.type = THREE.HalfFloatType;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
    }
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.wrapR = THREE.ClampToEdgeWrapping;
    this.owned.push(texture);
    return texture;
  }

  private syncUniforms(dt: number): void {
    this.uniforms.dt.value = dt;
    this.uniforms.time.value = this.simulationTime;
    for (let i = 0; i < COMBUSTION_KEYS.length; i += 1) {
      const key = COMBUSTION_KEYS[i];
      this.combustionUniforms[key].value = this.combustion[key];
    }
    for (let i = 0; i < FLOW_SCALAR_KEYS.length; i += 1) {
      const key = FLOW_SCALAR_KEYS[i];
      this.flowUniforms[key].value = this.flow[key];
    }
    const wind = this.effectiveWind;
    this.flowUniforms.wind.value.set(wind[0], wind[1], wind[2]);
    if (this.flow.windFeed > 0 || this.flow.windMix > 0) this.feedLevel = stepWindFeed(this.feedLevel, wind, dt);
    const feed = this.windFeed;
    const gas = this.applyFireLaws();
    if (this.woodField) {
      for (const key of Object.keys(this.solidFuelUniforms) as (keyof SolidFuelParams)[]) this.solidFuelUniforms[key].value = this.solidFuel[key];
      if (feed * gas !== 1) {
        // More gas from the same wood; the ceiling of a jet rises with it (chokedJet).
        this.solidFuelUniforms.fuelYield.value = this.solidFuel.fuelYield * feed * gas;
        this.solidFuelUniforms.vapourChoke.value = this.solidFuel.vapourChoke / Math.max(feed * gas, 1e-3);
      }
    }
    if (this.collapseData) {
      const v = this.collapseData.limitValues.map((limit, g) => (this.released[g] && limit > 0 ? RELEASED_LIMIT : limit));
      this.collapseData.limits[0].value.set(v[0], v[1], v[2], v[3]);
      this.collapseData.limits[1].value.set(v[4], v[5], v[6], v[7]);
    }
    const packed = packBrushes(this.brushes, dt, this.packedBrushes);
    for (let s = 0; s < this.brushSlots.length; s += 1) {
      const slot = this.brushSlots[s];
      for (let k = 0; k < slot.v.length; k += 1) {
        const o = (s * BRUSH_VEC4_COUNT + k) * 4;
        slot.v[k].value.set(packed[o], packed[o + 1], packed[o + 2], packed[o + 3]);
      }
      // C248: only what lies still is stoked; a thrown jet has its own flow.
      if (this.brushes[s]?.kind === 'fuel') slot.v[4].value.x *= this.brushes[s].speed > 0 ? gas : feed * gas;
    }
  }

  /** C249: air, fuel and mixing by the wind on the rates just sent (fireLaws.ts); returns the factor of the gas. */
  private applyFireLaws(): number {
    const { flow, combustionUniforms: k, flowUniforms: f } = this, air = airEffect(flow);
    if (flow.windMix > 0 && this.feedLevel > 0) {
      const mix = windMixing(this.feedLevel, flow.windMix);
      for (const key of ['burnRate', 'sootOxidation', 'sootDissipation'] as const) k[key].value *= mix.rate;
      for (const key of ['linearCooling', 'radiativeCooling'] as const) k[key].value *= mix.cooling;
      f.turbulence.value *= mix.turbulence;
      f.vorticity.value *= mix.vorticity;
    }
    if (air !== ORDINARY_AIR) {
      k.heatRelease.value *= air.heat;
      for (const key of ['burnRate', 'sootOxidation', 'linearCooling', 'radiativeCooling'] as const) k[key].value *= air.speed;
      k.sootYield.value *= air.soot;
    }
    if (flow.gasSoot !== 1) k.sootYield.value *= flow.gasSoot;
    return air.gas * flow.gasFlow;
  }

  private buildPasses(): FlameSolver['passes'] {
    const fine = this.pressure[0];
    const vCycle: Node[] = [];
    const last = this.pressure.length - 1;
    const sweeps = (level: number, count: number, startInA: boolean) => {
      let inA = startInA;
      for (let i = 0; i < count; i += 1) {
        vCycle.push(inA ? this.smoothPass(level, 'ab') : this.smoothPass(level, 'ba'));
        inA = !inA;
      }
    };
    // Smoothing kernels are cached per level/direction inside smoothPass.
    for (let l = 0; l < last; l += 1) {
      sweeps(l, this.schedule.preSmooth, true);
      vCycle.push(this.residualPass(l), this.restrictPass(l));
    }
    sweeps(last, coarseSweepsFor(this.pressure[last].level.dims, this.schedule.coarseSmooth), true);
    for (let l = last - 1; l >= 0; l -= 1) {
      vCycle.push(this.prolongPass(l));
      sweeps(l, this.schedule.postSmooth, false);
    }

    const clear = this.clearPasses();
    if (this.woodField) clear.push(this.woodResetPass());
    if (this.vapour) clear.push(this.vapourResetPass());
    return {
      clear,
      solid: [
        ...(this.collapseData ? [this.effectiveSolidPass()] : []),
        this.solidLevelZeroPass(), ...this.pressure.slice(1).map((_, i) => this.restrictSolidPass(i)),
      ],
      curl: this.curlPass(),
      advectScalars: this.advectScalarsPass(),
      maccormack: this.maccormackPass(),
      reactFromB: this.reactPass(this.scalB, 'core/react-b'),
      reactFromC: this.reactPass(this.scalC, 'core/react-c'),
      advectVelocity: this.advectVelocityPass(),
      divergence: this.divergencePass(fine.rhs),
      vCycle,
      project: this.projectPass(fine.a),
    };
  }

  // --- TSL helpers -----------------------------------------------------------

  /**
   * Integer cell coordinate of the current invocation. `dims` is either a
   * constant (fine-grid kernels, one instance each) or a level's Vector3
   * uniform: multigrid kernels then generate identical WGSL on every level
   * and share one shader program (cold-start compile time).
   */
  private cell(dims: Dims): Node {
    const index = instanceIndex;
    if (isConstDims(dims)) {
      return ivec3(
        int(index.mod(dims[0])),
        int(index.div(dims[0]).mod(dims[1])),
        int(index.div(dims[0] * dims[1])),
      );
    }
    const d = uvec3(dims);
    return ivec3(int(index.mod(d.x)), int(index.div(d.x).mod(d.y)), int(index.div(d.x.mul(d.y))));
  }

  /** Last valid index along an axis, as int node or constant. */
  private lastIndex(dims: Dims, axis: 0 | 1 | 2): Node {
    return isConstDims(dims) ? int(dims[axis] - 1) : int(dims[['x', 'y', 'z'][axis]]).sub(1);
  }

  private load(texture: THREE.Texture, coord: Node): Node {
    return texture3D(texture).load(coord).level(float(0));
  }

  /**
   * Neighbour along one axis with the coordinate clamped into the grid and
   * an `outside` flag (only the moving component can leave the grid).
   */
  private neighbour(coord: Node, axis: 0 | 1 | 2, dir: 1 | -1, dims: Dims): { coord: Node; outside: Node } {
    const component = ['x', 'y', 'z'][axis];
    const moved = coord[component].add(int(dir));
    const last = this.lastIndex(dims, axis);
    const outside = dir > 0 ? moved.greaterThan(last) : moved.lessThan(int(0));
    const clamped = moved.clamp(int(0), last);
    const parts = [coord.x, coord.y, coord.z];
    parts[axis] = clamped;
    return { coord: ivec3(parts[0], parts[1], parts[2]), outside };
  }

  /** Boundary diagonal weight of an outside face: floor 0, top/sides 2·open. */
  private openFaceDiagonal(axis: 0 | 1 | 2, dir: 1 | -1): Node {
    if (axis === 1) return dir < 0 ? float(0) : this.uniforms.topOpen.mul(2);
    return this.uniforms.sidesOpen.mul(2);
  }

  private uvwOf(coord: Node, dims: readonly [number, number, number]): Node {
    return vec3(coord).add(0.5).div(vec3(dims[0], dims[1], dims[2]));
  }

  private worldOf(uvw: Node): Node {
    return this.uniforms.origin.add(uvw.mul(this.uniforms.worldSize));
  }

  /** Static masks stay unchanged. The moving box is evaluated directly at each
   * level, with fractional coarse coverage; no voxelisation or hierarchy rebuild. */
  private solidAt(level: LevelTextures, c: Node): Node {
    const original = this.load(level.solid, c).r;
    if (!this.moving) return original;
    const h = this.uniforms.h.mul(level.level.spacingScale);
    const p = this.uniforms.origin.add(vec3(c).add(0.5).mul(h));
    return max(original, this.moving.coverage(p, h, level === this.pressure[0]));
  }

  private wallAt(c: Node): Node {
    const p = this.worldOf(this.uvwOf(c, this.grid.dims));
    // Static solids win at overlaps.
    return select(this.load(this.pressure[0].solid, c).r.greaterThan(0.5), vec3(0), this.moving!.wallVelocity(p));
  }

  /** Smooth brush weight for slot `slot` at world position `p` (see emitters.ts). */
  private brushWeight(slot: BrushSlot, p: Node): Node {
    const soft = slot.v[2].w;
    return float(1).sub(smoothstep(soft.mul(-0.5), soft.mul(0.5), this.brushDistance(slot, p)));
  }

  private brushDistance(slot: BrushSlot, p: Node): Node {
    const [, a, b] = slot.v;
    const radius = a.w;
    const dSphere = length(p.sub(a.xyz)).sub(radius);
    const pa = p.sub(a.xyz);
    const ba = b.xyz.sub(a.xyz);
    const t = pa.dot(ba).div(max(ba.dot(ba), 1e-12)).clamp(0, 1);
    const dCapsule = length(pa.sub(ba.mul(t))).sub(radius);
    const q: Node = abs(p.sub(a.xyz)).sub(b.xyz);
    const dBox = length(max(q, vec3(0)) as Node).add(min(max(q.x, max(q.y, q.z)), 0)).sub(radius);
    const shape = slot.v[0].y;
    return select(shape.lessThan(0.5), dSphere, select(shape.lessThan(1.5), dCapsule, dBox));
  }

  /** Profil réservé au combustible. Une boîte est modulée dans le plan X/Z. */
  private profiledFuelWeight(slot: BrushSlot, profile: Node, p: Node, noise: Node, weight: Node): Node {
    const [meta, a, b] = slot.v;
    const box = meta.y.greaterThan(1.5);
    const q: Node = abs(p.sub(a.xyz)).sub(b.xyz);
    const planar = length(max(q.xz, 0)).add(min(max(q.x, q.z), 0)).sub(a.w);
    const d = select(box, planar, this.brushDistance(slot, p)).toVar();
    const extent = select(box, a.w.add(min(b.x, b.z)), a.w).max(1e-4);
    const retreat = profile.x.mul(smoothstep(0.45, 0.75, noise));
    const mask = float(1).sub(smoothstep(b.w.mul(-0.5), b.w.mul(0.5), d.add(retreat)));
    const gradient = float(1).sub(profile.y.mul(smoothstep(0, 1, float(1).add(d.div(extent)))));
    return min(weight, mask).mul(gradient);
  }

  // --- passes ------------------------------------------------------------------

  private clearPasses(): Node[] {
    const dims = this.grid.dims;
    // Core WebGPU guarantees four storage textures per stage: split the clear.
    const velocities = Fn(() => {
      const c = this.cell(dims);
      textureStore(this.velocity, c, vec4(0)).toWriteOnly();
      textureStore(this.velB, c, vec4(0)).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/clear-velocity');
    const scalars = Fn(() => {
      const c = this.cell(dims);
      textureStore(this.scalars, c, vec4(0)).toWriteOnly();
      textureStore(this.scalB, c, vec4(0)).toWriteOnly();
      textureStore(this.scalC, c, vec4(0)).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/clear-scalars');
    const pressure = this.pressure.map((level) => Fn(() => {
      const c = this.cell(level.dims);
      textureStore(level.a, c, vec4(0)).toWriteOnly();
      textureStore(level.b, c, vec4(0)).toWriteOnly();
      textureStore(level.rhs, c, vec4(0)).toWriteOnly();
    })().compute(level.level.cellCount).setName('core/mg-clear'));
    return [velocities, scalars, ...pressure];
  }

  private solidLevelZeroPass(): Node {
    const dims = this.grid.dims;
    return Fn(() => {
      const c = this.cell(dims);
      const s = this.load(this.solidMask, c).r;
      textureStore(this.pressure[0].solid, c, vec4(select(s.greaterThan(0.5), float(1), float(0)), 0, 0, 0)).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/solid-level-0');
  }

  private restrictSolidPass(fineIndex: number): Node {
    const fine = this.pressure[fineIndex];
    const coarse = this.pressure[fineIndex + 1];
    return Fn(() => {
      const c = this.cell(coarse.dims);
      const base = c.mul(int(2));
      let sum: Node = float(0);
      for (let o = 0; o < 8; o += 1) {
        sum = sum.add(this.load(fine.solid, base.add(ivec3(o & 1, (o >> 1) & 1, (o >> 2) & 1))).r);
      }
      textureStore(coarse.solid, c, vec4(sum.div(8), 0, 0, 0)).toWriteOnly();
    })().compute(coarse.level.cellCount).setName('core/mg-restrict-solid');
  }

  private curlPass(): Node {
    const dims = this.grid.dims;
    return Fn(() => {
      const c = this.cell(dims);
      const v = (axis: 0 | 1 | 2, dir: 1 | -1) => this.load(this.velocity, this.neighbour(c, axis, dir, dims).coord).xyz;
      const inv2h = float(0.5).div(this.uniforms.h);
      const dx = v(0, 1).sub(v(0, -1)).mul(inv2h);
      const dy = v(1, 1).sub(v(1, -1)).mul(inv2h);
      const dz = v(2, 1).sub(v(2, -1)).mul(inv2h);
      const curl = vec3(dy.z.sub(dz.y), dz.x.sub(dx.z), dx.y.sub(dy.x));
      textureStore(this.curl, c, vec4(curl, length(curl))).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/curl');
  }

  /** RK2 back-trace in uvw space using the trilinear velocity field. */
  private backtrace(uvw: Node): Node {
    const inverseSize = vec3(1).div(this.uniforms.worldSize);
    const dt = this.uniforms.dt;
    const v0 = texture3D(this.velocity, uvw, 0).xyz;
    const mid = uvw.sub(v0.mul(inverseSize).mul(dt.mul(0.5)));
    const v1 = texture3D(this.velocity, mid, 0).xyz;
    return uvw.sub(v1.mul(inverseSize).mul(dt));
  }

  /** Back-traced position, kept in place if it lands inside an obstacle. */
  private safeBacktrace(uvw: Node): Node {
    const back = this.backtrace(uvw);
    const original = texture3D(this.solidMask, back, 0).r;
    const solid = this.moving ? max(original, this.moving.coverage(this.worldOf(back), this.uniforms.h, true)) : original;
    return select(solid.greaterThan(0.5), uvw, back);
  }

  /**
   * 1 when a back-traced point left the box through an open face (sides or
   * top): the parcel is fresh ambient air. Clamp-to-edge sampling would
   * otherwise re-inject boundary smoke and fill the domain.
   */
  private enteredFromOutside(back: Node): Node {
    const margin = 0.5 / Math.max(...this.grid.dims);
    const side = back.x.lessThan(-margin).or(back.x.greaterThan(1 + margin))
      .or(back.z.lessThan(-margin)).or(back.z.greaterThan(1 + margin));
    const top = back.y.greaterThan(1 + margin);
    return select(side, this.uniforms.sidesOpen, float(0)).max(select(top, this.uniforms.topOpen, float(0)));
  }

  /** Clamp deficit to [0, 1] on GPU, mapping NaN/non-finite to 1 (spent air, never fresh air). */
  private clampDeficitGpu(value: Node): Node {
    const finite = value.equal(value); // IEEE-754: NaN != NaN
    return select(finite, value.clamp(0, 1), float(1));
  }

  private advectScalarsPass(oxygen = false): Node {
    const dims = this.grid.dims;
    return Fn(() => {
      const c = this.cell(dims);
      const back = this.safeBacktrace(this.uvwOf(c, dims));
      const inside = float(1).sub(this.enteredFromOutside(back));
      if (oxygen) {
        // C81b: conservative face-upwind transport + curl-driven subgrid mixing for deficit D.
        const scalars = texture3D(this.scalars, back, 0).mul(inside);
        const deficit = this.conservativeDeficitAt(c);
        textureStore(this.scalB, c, vec4(scalars.xyz, deficit)).toWriteOnly();
      } else textureStore(this.scalB, c, texture3D(this.scalars, back, 0).mul(inside)).toWriteOnly();
    })().compute(this.grid.cellCount).setName(oxygen ? 'core/advect-scalars-o2' : 'core/advect-scalars');
  }

  /**
   * C81b conservative deficit transport + curl-driven subgrid mixing
   * (mirror: combustion.ts transportDeficitConservative). Shared antisymmetric
   * face upwind flux + symmetric 6-neighbour curl mixing; zero flux across
   * solid walls, floor and closed domain faces.
   */
  private conservativeDeficitAt(c: Node): Node {
    const dims = this.grid.dims;
    const fine = this.pressure[0];
    const selfFluid = this.solidAt(fine, c).lessThan(0.5);
    const velC = this.load(this.velocity, c);
    const dc = this.clampDeficitGpu(velC.w);
    const uc = this.load(this.curl, c).w.div(OXYGEN_MIX_CURL_REF).clamp(0, 1);
    const dt = this.uniforms.dt;
    const invH = dt.div(this.uniforms.h.max(1e-8));
    const mixShare = float(1).sub(exp(this.combustionUniforms.oxygenMix.max(0).mul(dt).negate())).div(6).min(OXYGEN_MIX_FACE_CAP);
    const cflCap = float(1 / 6).sub(mixShare);
    const delta = float(0).toVar();
    const component = ['x', 'y', 'z'] as const;

    for (const axis of [0, 1, 2] as const) {
      for (const dir of [-1, 1] as const) {
        const n = this.neighbour(c, axis, dir, dims);
        const openFace: Node = axis === 1 && dir < 0 ? float(0) : axis === 1 ? this.uniforms.topOpen : this.uniforms.sidesOpen;
        const nFluid = n.outside.not().and(this.solidAt(fine, n.coord).lessThan(0.5));
        const velN = this.load(this.velocity, n.coord);
        const dn = this.clampDeficitGpu(velN.w);
        const vOut = velC[component[axis]].mul(dir);
        const vFace = velC[component[axis]].add(velN[component[axis]]).mul(0.5 * dir);
        const cflOut = vOut.mul(invH).clamp(cflCap.negate(), cflCap);
        const cflInt = vFace.mul(invH).clamp(cflCap.negate(), cflCap);
        // Open boundary: outward vents dc, inward brings fresh air (0). Closed boundary: 0.
        const boundDelta: Node = select(openFace.greaterThan(0.5).and(cflOut.greaterThan(0)), cflOut.mul(dc).negate(), float(0));
        // Interior fluid face: antisymmetric upwind flux + symmetric curl mixing.
        // Share the receiver's free capacity across faces before either cell applies the flux.
        const forward = min(cflInt.mul(dc), cflCap.mul(float(1).sub(dn)));
        const reverse = min(cflInt.negate().mul(dn), cflCap.mul(float(1).sub(dc)));
        const intFlux: Node = select(cflInt.greaterThan(0), forward, reverse.negate());
        const un = this.load(this.curl, n.coord).w.div(OXYGEN_MIX_CURL_REF).clamp(0, 1);
        const aij = mixShare.mul(min(uc, un));
        const intDelta: Node = intFlux.negate().add(aij.mul(dn.sub(dc)));
        const faceDelta: Node = select(n.outside, boundDelta, select(nFluid, intDelta, float(0)));
        delta.addAssign(faceDelta);
      }
    }
    return select(selfFluid, this.clampDeficitGpu(dc.add(delta)), float(1));
  }

  /**
   * Bounded MacCormack: φ = φ̂ + ½(φⁿ − φ̂ⁿ) with φ̂ⁿ the reverse advection of
   * the forward result, clamped to the eight source texels (Selle et al. 2008).
   */
  private maccormackPass(oxygen = false): Node {
    const dims = this.grid.dims;
    return Fn(() => {
      const c = this.cell(dims);
      const uvw = this.uvwOf(c, dims);
      const forward = this.load(this.scalB, c);
      const v = this.load(this.velocity, c).xyz;
      const ahead = uvw.add(v.div(this.uniforms.worldSize).mul(this.uniforms.dt));
      const reversed = texture3D(this.scalB, ahead, 0);
      const original = this.load(this.scalars, c);
      const corrected = forward.add(original.sub(reversed).mul(0.5));
      const back = this.safeBacktrace(uvw);
      const p = back.mul(vec3(dims[0], dims[1], dims[2])).sub(0.5);
      const base: Node = ivec3(floor(p) as Node);
      const lo = vec4(1e9).toVar();
      const hi = vec4(-1e9).toVar();
      for (let o = 0; o < 8; o += 1) {
        const tap = base.add(ivec3(o & 1, (o >> 1) & 1, (o >> 2) & 1)).clamp(ivec3(0), ivec3(dims[0] - 1, dims[1] - 1, dims[2] - 1));
        const value = this.load(this.scalars, tap);
        lo.assign(min(lo, value));
        hi.assign(max(hi, value));
      }
      const inside = float(1).sub(this.enteredFromOutside(back));
      if (oxygen) {
        // C81: the transported deficit is copied without correction.
        textureStore(this.scalC, c, vec4(corrected.clamp(lo, hi).mul(inside).xyz, forward.w)).toWriteOnly();
      } else textureStore(this.scalC, c, corrected.clamp(lo, hi).mul(inside)).toWriteOnly();
    })().compute(this.grid.cellCount).setName(oxygen ? 'core/maccormack-scalars-o2' : 'core/maccormack-scalars');
  }

  /** C221: mirror of plumeFreedom.ts plumeBreathWave(). */
  private breathWaveNode(): Node {
    const t = this.uniforms.time;
    const [[w0, p0, a0], [w1, p1, a1], [w2, p2, a2]] = PLUME_BREATH_WAVES;
    return sin(t.mul(w0).add(p0)).mul(a0)
      .add(sin(t.mul(w1).add(p1)).mul(a1))
      .add(sin(t.mul(w2).add(p2)).mul(a2))
      .clamp(-1, 1);
  }

  /** C243: mirror of solidFuel.ts ventShare() at a place of the scene. */
  private ventNode(p: Node, scale: Node, amount: Node): Node {
    const noise = texture3D(this.noise, p.mul(scale).add(vec3(0, this.uniforms.time.mul(-VENTS.drift), 0)), 0).y;
    return float(1).add(smoothstep(VENTS.band[0], VENTS.band[1], noise).mul(VENTS.gain).sub(1).mul(amount));
  }

  /** Sources + combustion + cooling. Mirror of combustion.ts reactCell(). */
  private reactPass(source: THREE.Storage3DTexture, name: string, oxygen = false, profile = false, plume = false): Node {
    const dims = this.grid.dims;
    const k = this.combustionUniforms;
    return Fn(() => {
      const c = this.cell(dims);
      const uvw = this.uvwOf(c, dims);
      const p = this.worldOf(uvw);
      const s = this.load(source, c);
      const fuel = max(s.x, 0).toVar();
      const heat = max(s.y, 0).toVar();
      const soot = max(s.z, 0).toVar();
      const dt = this.uniforms.dt;

      // C221: slow lulls & surges + rising local fuel pockets (dedicated plume graph only).
      let pulseFuel: Node | null = null;
      let sourceVents: Node | null = null;
      if (plume) {
        sourceVents = this.ventNode(p, this.flowUniforms.ventScale, this.flowUniforms.sourceVents).toVar();
        pulseFuel = float(1).toVar();
        If(this.flowUniforms.plumePulse.greaterThan(0), () => {
          const wave = this.breathWaveNode();
          const pocketNoise = texture3D(
            this.noise,
            p.mul(PLUME_POCKET_SCALE).add(vec3(PLUME_POCKET_OFFSET[0], this.uniforms.time.mul(-PLUME_POCKET_RISE), PLUME_POCKET_OFFSET[2])),
            0,
          ).y.mul(2).sub(1);
          pulseFuel!.assign(float(1).add(this.flowUniforms.plumePulse.mul(wave.mul(PLUME_FUEL_BREATH).add(pocketNoise.mul(PLUME_FUEL_POCKET))))
            .clamp(PLUME_FUEL_BOUNDS[0], PLUME_FUEL_BOUNDS[1]));
        });
      }

      // Brushes: fuel injection with flicker, pilot heat, quench.
      const flickerNoise = texture3D(this.noise, p.mul(2.5).add(vec3(0, this.uniforms.time.mul(-1.7), 0)), 0).x.mul(2).sub(1);
      const edgeNoise = profile ? texture3D(this.noise, p.mul(FUEL_NOISE_SCALE), 0).w : null;
      for (let i = 0; i < this.brushSlots.length; i += 1) {
        const slot = this.brushSlots[i];
        const [meta, , , dir, rates] = slot.v;
        const active = meta.z.greaterThan(0.5);
        const weight = select(active, this.brushWeight(slot, p), float(0));
        const dry = profile && i === 0 ? texture(this.dryBed,
          p.xz.sub(slot.v[1].xz).div(slot.v[2].xz.max(1e-5).mul(2)).add(0.5)).level(float(0)).r : float(1);
        const w = weight.mul(dry);
        const kind = meta.x;
        const isFuel = kind.lessThan(0.5);
        const isQuench = kind.greaterThan(1.5).and(kind.lessThan(2.5));
        const isHeat = kind.greaterThan(2.5);
        const baseFlicker = float(1).add(flickerNoise.mul(meta.w)).max(0);
        const gust = pulseFuel ? baseFlicker.mul(pulseFuel) : baseFlicker;
        // C243: a thrown jet stays whole, only what lies still blows by its vents.
        const flicker = sourceVents ? gust.mul(select(dir.w.lessThan(1e-3), sourceVents, float(1))) : gust;
        if (edgeNoise) {
          If(isFuel.and(w.greaterThan(0)), () => {
            const fuelWeight = this.profiledFuelWeight(slot, this.fuelProfiles[i], p, edgeNoise, weight).mul(dry);
            fuel.addAssign(rates.x.mul(this.fuelProfiles[i].z).mul(fuelWeight).mul(flicker).mul(dt));
          });
        } else fuel.addAssign(select(isFuel, rates.x.mul(w).mul(flicker).mul(dt), float(0)));
        heat.assign(select(isFuel.or(isHeat), max(heat, rates.y.mul(w)), heat));
        const quench = select(isQuench, exp(rates.z.mul(w).mul(dt).negate()), float(1));
        heat.mulAssign(quench);
        fuel.mulAssign(quench);
      }

      if (this.stream) {
        // C250 (jetStream.ts streamAt): the burning packets give their gas and keep it alight.
        const jet = this.stream.sample(p);
        fuel.addAssign(jet.rate.mul(jet.weight).mul(float(1).add(flickerNoise.mul(0.5))).mul(dt));
        heat.assign(max(heat, this.stream.heat.mul(jet.weight)));
      }

      // C52 (solidFuel.ts woodInjection): wood released by the solid neighbours.
      if (this.vapour) {
        // C188 (spreadVapourCpu): the same gas, spread over a few cells around the wood.
        const { a, offset, dims: vd } = this.vapour;
        const s = this.solidFuelUniforms;
        const local: Node = c.sub(ivec3(offset[0], offset[1], offset[2]));
        const inBox = local.x.greaterThanEqual(int(0)).and(local.x.lessThan(int(vd[0])))
          .and(local.y.greaterThanEqual(int(0))).and(local.y.lessThan(int(vd[1])))
          .and(local.z.greaterThanEqual(int(0))).and(local.z.lessThan(int(vd[2])));
        If(inBox, () => {
          const released = this.load(a, local).x;
          // C243 (ventShare): it leaves by vents rather than everywhere.
          const vents = this.ventNode(p, s.vapourVentScale, s.vapourVents);
          const jet = s.fuelYield.mul(released).mul(vents).mul(float(1).add(flickerNoise.mul(s.vapourFlicker)).max(0)).toVar();
          const vapourBase = jet.div(float(1).add(jet.mul(s.vapourChoke))); // chokedJet
          fuel.addAssign((pulseFuel ? vapourBase.mul(pulseFuel) : vapourBase).mul(dt));
          heat.assign(max(heat, s.emberHeat.mul(smoothstep(0, s.emberRate, released))));
        });
      } else if (this.woodField) {
        const { offset, dims: bd, texture } = this.woodField;
        const s = this.solidFuelUniforms;
        const released = float(0).toVar();
        for (const axis of [0, 1, 2] as const) for (const dir of [1, -1] as const) {
          const n = this.neighbour(c, axis, dir, dims);
          const local: Node = n.coord.sub(ivec3(offset[0], offset[1], offset[2]));
          const inBox = n.outside.not()
            .and(local.x.greaterThanEqual(int(0))).and(local.x.lessThan(int(bd[0])))
            .and(local.y.greaterThanEqual(int(0))).and(local.y.lessThan(int(bd[1])))
            .and(local.z.greaterThanEqual(int(0))).and(local.z.lessThan(int(bd[2])));
          const clamped = local.clamp(ivec3(0), ivec3(bd[0] - 1, bd[1] - 1, bd[2] - 1));
          released.addAssign(select(inBox, this.load(texture, clamped).z, float(0)));
        }
        fuel.addAssign(s.fuelYield.mul(released).mul(this.ventNode(p, s.vapourVentScale, s.vapourVents)).mul(dt));
        heat.assign(max(heat, s.emberHeat.mul(smoothstep(0, s.emberRate, released))));
      }

      if (this.puffs.length > 0) {
        // C209: ash and gas of the coals, thrown up by what lands; uneven, like dust.
        const puff: Node = this.puffAt(p).toVar(), dust = smoothstep(0.38, 0.72, texture3D(this.noise, p.mul(5).add(vec3(0, this.uniforms.time.mul(2), 0)), 0).x);
        soot.addAssign(puff.mul(dust.mul(1.7).add(0.1)).mul(dt).mul(PUFF.ash));
        fuel.addAssign(puff.mul(dt).mul(PUFF.gas));
      }

      // Combustion (combustion.ts, same order).
      let reaction: Node;
      let oxygenFactor: Node | null = null;
      if (oxygen) {
        // C81/C81b (combustion.ts reactCellOxygen): burn within the parcel's air, burned fuel keeps its soot, rich-zone soot added.
        const transported = this.clampDeficitGpu(s.w).toVar();
        const gate = smoothstep(k.ignitionHeat, k.ignitionHeat.add(k.ignitionWidth), heat).toVar();
        const air = float(1).sub(transported);
        const q = k.oxygenDemand.max(OXYGEN_Q_EPSILON);
        const burn = min(fuel.mul(float(1).sub(exp(k.burnRate.mul(gate).mul(dt).negate()))), air.div(q)).toVar();
        fuel.subAssign(burn);
        heat.addAssign(k.heatRelease.mul(burn));
        const spent = min(transported.add(q.mul(burn)), 1).toVar();
        reaction = burn.div(max(dt, 1e-6));
        const formed = fuel.mul(float(1).sub(exp(k.sootFormation.mul(gate).mul(spent).mul(dt).negate()))).toVar();
        fuel.subAssign(formed);
        soot.addAssign(k.sootYield.mul(burn.add(formed)));
        oxygenFactor = float(1).sub(spent);
      } else {
        const gate = smoothstep(k.ignitionHeat, k.ignitionHeat.add(k.ignitionWidth), heat);
        const burn = fuel.mul(float(1).sub(exp(k.burnRate.mul(gate).mul(dt).negate())));
        fuel.subAssign(burn);
        heat.addAssign(k.heatRelease.mul(burn));
        soot.addAssign(k.sootYield.mul(burn));
        reaction = burn.div(max(dt, 1e-6));
      }

      // Exact radiative cooling then linear cooling.
      heat.assign(heat.div(pow(float(1).add(k.radiativeCooling.mul(3).mul(heat).mul(heat).mul(heat).mul(dt)), 1 / 3)));
      heat.mulAssign(exp(k.linearCooling.mul(dt).negate()));

      // C81: soot oxidises with the air left (1 − D₁) instead of the fuel cut.
      const oxidation = k.sootOxidation
        .mul(smoothstep(k.sootOxidationHeat, k.sootOxidationHeat.add(SOOT_OXIDATION_GATE_WIDTH), heat))
        .mul(oxygenFactor ?? float(1).sub(smoothstep(0, k.sootOxidationFuelCut, fuel)));
      soot.mulAssign(exp(k.sootDissipation.add(oxidation).mul(dt).negate()));
      fuel.mulAssign(exp(k.fuelDissipation.mul(dt).negate()));

      // C48 top sponge (stabilizers.ts): soot fades over the top 2·spongeCells cells.
      const sootOut = soot.min(SOOT_MAX).toVar();
      const f = this.flowUniforms;
      If(f.spongeTop.greaterThan(0), () => {
        const width = f.spongeCells.mul(SPONGE_TOP_SCALE);
        const distance = float(dims[1] - 0.5).sub(float(c.y));
        const ramp = select(width.greaterThan(0), float(1).sub(smoothstep(0, width, distance)), float(0));
        sootOut.mulAssign(exp(f.spongeTop.mul(ramp).mul(dt).negate()));
      });

      const fluid = float(1).sub(this.solidAt(this.pressure[0], c));
      const out = vec4(
        fuel.min(FUEL_MAX),
        heat.min(HEAT_MAX),
        sootOut,
        reaction,
      ).mul(fluid);
      textureStore(this.scalars, c, out).toWriteOnly();
    })().compute(this.grid.cellCount).setName(name);
  }

  // --- C52 wood passes (solidFuel.ts mirrors) -------------------------------------

  /** w = occupancy × woodLoad on wood cells, zero elsewhere (resetWood). */
  private woodResetPass(): Node {
    const { texture, dims: bd } = this.woodField!;
    const init = this.woodInit!;
    const next = this.woodNext!;
    return Fn(() => {
      const cb = this.cell(bd);
      const occupancy = this.load(init, cb).r;
      const w = select(occupancy.greaterThan(0.5), occupancy.mul(this.solidFuelUniforms.woodLoad), float(0));
      textureStore(texture, cb, vec4(w, 0, 0, 0)).toWriteOnly();
      textureStore(next, cb, vec4(w, 0, 0, 0)).toWriteOnly();
      if (this.wallWater) {
        textureStore(this.wallWater, cb, vec4(0)).toWriteOnly();
        textureStore(this.wallWaterNext!, cb, vec4(0)).toWriteOnly();
      }
    })().compute(bd[0] * bd[1] * bd[2]).setName('core/wood-reset');
  }

  /** C176.2: fresh wood in the cells of the landing log, the others copied (addReserveLog). One storage texture. */
  private woodReservePass(): Node {
    const { texture, dims: bd } = this.woodField!;
    const { map, slot } = this.woodReserve!;
    return Fn(() => {
      const cb = this.cell(bd);
      const occupancy = this.load(map, cb).dot(slot);
      const kept = this.load(texture, cb);
      textureStore(this.woodNext!, cb, select(occupancy.greaterThan(0.5), vec4(occupancy.mul(this.solidFuelUniforms.woodLoad), 0, 0, 0), kept)).toWriteOnly();
    })().compute(bd[0] * bd[1] * bd[2]).setName('core/wood-add');
  }

  /** Heating, conduction, quench, wood release and char (stepWoodCpu). */
  private pyrolysisPass(): Node {
    const { texture, offset, dims: bd } = this.woodField!;
    const init = this.woodInit!;
    const dims = this.grid.dims;
    const k = this.solidFuelUniforms;
    return Fn(() => {
      const cb = this.cell(bd);
      const c: Node = cb.add(ivec3(offset[0], offset[1], offset[2]));
      const prev = this.load(texture, cb);
      const initWood = this.load(init, cb).r.greaterThan(0.5);
      // C53: wood only counts while its cell is in the effective solid.
      const solidHere = this.solidAt(this.pressure[0], c).greaterThan(0.5);
      const isWood = this.collapseData ? initWood.and(solidHere) : initWood;
      const theta = prev.y;
      // C171.4: charred wood cools more slowly (charCooling 1: unchanged).
      const hold = float(1).sub(float(1).sub(k.charCooling).mul(prev.w));
      // C177: the wood has its own time; the hand (breath, water) and the walls keep the one of the gas.
      const dt = this.uniforms.dt, woodDt = dt.mul(this.uniforms.woodRate.x);
      const neighbourHeat = float(0).toVar();
      const faces = float(0).toVar();
      const laplacian = float(0).toVar();
      const waterAbove = float(0).toVar(), runsDown = float(0).toVar();
      for (const axis of [0, 1, 2] as const) for (const dir of [1, -1] as const) {
        const n = this.neighbour(c, axis, dir, dims);
        const fluid = n.outside.not().and(this.solidAt(this.pressure[0], n.coord).lessThan(0.5));
        neighbourHeat.assign(max(neighbourHeat, select(fluid, this.load(this.scalars, n.coord).y, float(0))));
        faces.addAssign(select(fluid, float(1), float(0)));
        const nb = this.neighbour(cb, axis, dir, bd);
        let woodNeighbour = nb.outside.not().and(this.load(init, nb.coord).r.greaterThan(0.5));
        if (this.collapseData) {
          const solidNeighbour = this.load(this.pressure[0].solid, nb.coord.add(ivec3(offset[0], offset[1], offset[2]))).r.greaterThan(0.5);
          woodNeighbour = woodNeighbour.and(solidNeighbour);
        }
        laplacian.addAssign(select(woodNeighbour, this.load(texture, nb.coord).y.sub(theta), float(0)));
        if (this.wallWater && axis === 1) {
          if (dir === 1) waterAbove.assign(select(woodNeighbour, this.load(this.wallWater, nb.coord).x, float(0)));
          else runsDown.assign(select(woodNeighbour, float(1), float(0)));
        }
      }

      // heatWood: drive toward 1 above the ignition gate, bellows stoke, conduction, quench.
      // C171.3: water left on the log holds the heating back and cools (wetness m).
      const wood = prev.x;
      const p = this.worldOf(this.uvwOf(c, dims));
      const wet = this.wetness ? wetNearest(this.wetness.map, this.wetness.wetness, p, this.woodReserve?.wetLogs) : this.wallWater ? this.load(this.wallWater, cb).x.toVar() : float(0);
      // C176.3: mirror of solidFuel.ts bellowsStoke() on hot exposed embers with reserve.
      const bellowsDist = p.sub(this.bellowsPosRadius.xyz).length();
      const bellowsFalloff = float(1).sub(smoothstep(this.bellowsPosRadius.w, this.bellowsPosRadius.w.add(this.bellowsState.x.max(1e-6)), bellowsDist));
      const bellowsHotGate = smoothstep(k.bellowsMinTheta, k.bellowsMinTheta.add(0.14).min(1), theta);
      const bellowsReserve = wood.div(k.depletion.max(1e-6)).min(1);
      const bellowsEligible = k.bellowsBoost.greaterThan(0)
        .and(this.bellowsState.y.greaterThan(0))
        .and(faces.greaterThan(0))
        .and(wood.greaterThan(0))
        .and(theta.greaterThan(k.bellowsMinTheta));
      const stoke = select(bellowsEligible, this.bellowsState.y.clamp(0, 1).mul(bellowsFalloff).mul(bellowsHotGate).mul(bellowsReserve).mul(float(1).sub(wet)), float(0));
      const drive = smoothstep(k.ignitionHeat, k.ignitionHeat.add(k.ignitionWidth), neighbourHeat).mul(float(1).sub(wet));
      const heated = theta.add(
        k.heatUpRate.mul(drive).mul(float(1).sub(theta))
          .add(k.bellowsBoost.mul(stoke).mul(float(1).sub(theta)).mul(this.uniforms.woodRate.y))
          .sub(k.coolDownRate.mul(hold).mul(float(1).sub(drive)).mul(theta))
          .sub(k.wetCooling.mul(wet).mul(theta)).mul(woodDt),
      ).toVar();
      const h = this.uniforms.h;
      heated.addAssign(k.conduction.max(0).mul(woodDt).div(h.mul(h)).min(CONDUCTION_DIFFUSION_CAP).mul(laplacian));
      const jet = float(0).toVar();
      for (const slot of this.brushSlots) {
        const [meta, , , , rates] = slot.v;
        const isQuench = meta.z.greaterThan(0.5).and(meta.x.greaterThan(1.5)).and(meta.x.lessThan(2.5));
        const w = select(isQuench, this.brushWeight(slot, p), float(0));
        if (this.wallWater) jet.addAssign(rates.z.mul(w));
        heated.mulAssign(exp(rates.z.mul(w).mul(dt).negate()));
      }
      const thetaOut = heated.clamp(0, 1);

      // pyrolyseWood: release tapered near depletion, only through open faces.
      const burning = smoothstep(k.pyrolysisOnset, k.pyrolysisOnset.add(k.pyrolysisWidth), thetaOut);
      const taper = wood.div(k.depletion.max(1e-6)).min(1);
      const rate = select(faces.greaterThan(0), k.pyrolysisRate.mul(burning).mul(taper).mul(float(1).sub(wet)).mul(float(1).add(k.bellowsPyrolysisGain.mul(stoke))), float(0));
      const released = wood.min(rate.mul(woodDt));
      const emission = released.div(woodDt.max(1e-6)).div(faces.max(1));
      const char = prev.w.add(k.charRate.mul(burning).mul(woodDt)).min(1);
      let out = select(isWood, vec4(wood.sub(released), thetaOut, emission, char), vec4(0));
      if (this.collapseData) {
        // Wood outside the solid keeps its wood and char, emits nothing; fallen
        // debris keeps a decaying heat floor (collapse.ts debrisHeat).
        const debris = this.groupIndex(this.load(this.collapseData.groups, cb).b);
        const state = this.groupState(debris);
        const fallen = debris.greaterThan(0.5).and(state.x.greaterThan(0.5));
        const floorHeat = select(fallen, exp(this.uniforms.time.sub(state.y).max(0).div(k.debrisCooling.max(1e-6)).negate()), float(0));
        const latent = vec4(prev.x, max(prev.y, floorHeat), 0, prev.w);
        out = select(initWood.and(solidHere.not()), latent, out);
      }
      textureStore(this.woodNext!, cb, out).toWriteOnly();
      if (this.wallWater) {
        // C203 (soakWood): wetted through open faces, running down from wood to wood, boiled off by hot gas.
        const hot = smoothstep(k.ignitionHeat, k.ignitionHeat.add(k.ignitionWidth), neighbourHeat);
        const run = k.soakRun.mul(dt).min(1);
        const kept = wet.mul(float(1).sub(runsDown.mul(run))).add(waterAbove.mul(run)).add(select(faces.greaterThan(0), k.soakRate.mul(jet).mul(dt), float(0)));
        const water = kept.mul(exp(k.soakDry.add(k.soakBoil.mul(hot)).mul(dt).negate())).clamp(0, 1);
        textureStore(this.wallWaterNext!, cb, vec4(select(isWood, water, float(0)), 0, 0, 0)).toWriteOnly();
      }
    })().compute(bd[0] * bd[1] * bd[2]).setName('core/pyrolysis');
  }

  // --- C188 vapour passes (solidFuel.ts spreadVapourCpu) ---------------------------

  private vapourResetPass(): Node {
    const { a, b, dims } = this.vapour!;
    return Fn(() => {
      const c = this.cell(dims);
      textureStore(a, c, vec4(0)).toWriteOnly();
      textureStore(b, c, vec4(0)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/vapour-reset');
  }

  /** (Σe of the wood neighbours / share of the step before, fluid) of each cell, a → b. */
  private vapourSourcePass(): Node {
    const { a, b, offset, dims } = this.vapour!;
    const { texture, offset: wo, dims: bd } = this.woodField!;
    return Fn(() => {
      const cv = this.cell(dims);
      const c: Node = cv.add(ivec3(offset[0], offset[1], offset[2]));
      const fluid = float(1).sub(this.solidAt(this.pressure[0], c));
      const sum = float(0).toVar();
      for (const axis of [0, 1, 2] as const) for (const dir of [1, -1] as const) {
        const n = this.neighbour(c, axis, dir, this.grid.dims);
        const local: Node = n.coord.sub(ivec3(wo[0], wo[1], wo[2]));
        const inBox = n.outside.not()
          .and(local.x.greaterThanEqual(int(0))).and(local.x.lessThan(int(bd[0])))
          .and(local.y.greaterThanEqual(int(0))).and(local.y.lessThan(int(bd[1])))
          .and(local.z.greaterThanEqual(int(0))).and(local.z.lessThan(int(bd[2])));
        const clamped = local.clamp(ivec3(0), ivec3(bd[0] - 1, bd[1] - 1, bd[2] - 1));
        sum.addAssign(select(inBox, this.load(texture, clamped).z, float(0)));
      }
      const share = this.load(a, cv).y;
      textureStore(b, cv, vec4(sum.mul(fluid).div(select(share.greaterThan(VAPOUR_MIN_SHARE), share, float(1))), fluid, 0, 0)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/vapour-source');
  }

  /** One axis of the kernel: x b → a, y a → b, z b → a. Outside the box: nothing. */
  private vapourBlurPass(axis: 0 | 1 | 2): Node {
    const { a, b, dims, weights } = this.vapour!;
    const from = axis === 1 ? a : b, to = axis === 1 ? b : a;
    return Fn(() => {
      const c = this.cell(dims);
      const at: Node = [c.x, c.y, c.z][axis];
      const sum = this.load(from, c).xy.mul(weights[0]).toVar();
      for (let k = 1; k < weights.length; k += 1) for (const dir of [1, -1] as const) {
        const step = ivec3(axis === 0 ? k * dir : 0, axis === 1 ? k * dir : 0, axis === 2 ? k * dir : 0);
        const inside = dir > 0 ? at.add(int(k)).lessThan(int(dims[axis])) : at.greaterThanEqual(int(k));
        const coord = c.add(step).clamp(ivec3(0), ivec3(dims[0] - 1, dims[1] - 1, dims[2] - 1));
        sum.addAssign(select(inside, this.load(from, coord).xy.mul(weights[k]), vec2(0)));
      }
      textureStore(to, c, vec4(sum, 0, 0)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName(`core/vapour-${['x', 'y', 'z'][axis]}`);
  }

  // --- C53 collapse passes (collapse.ts mirrors) ----------------------------------
  // @types/three lacks Loop's `name` parameter (valid in r185 LoopNode).

  /** Group index 0…8 from an RGBA8 channel (0 = none). */
  private groupIndex(channel: Node): Node {
    return channel.mul(255).round();
  }

  /** State of group `index` (1-based, 0 = none reads group 0, callers gate it). */
  private groupState(index: Node): Node {
    const shifted: Node = int(index).sub(1);
    const g = shifted.clamp(int(0), int(MAX_COLLAPSE_GROUPS - 1));
    return this.load(this.collapseData!.stateA, ivec3(g, int(0), int(0)));
  }

  /** C209 (collapse.ts puffAt): strength at `p` of the puffs of the groups that have just landed. */
  private puffAt(p: Node): Node {
    let sum: Node = float(0);
    this.puffs.forEach((puff, g) => {
      const state = this.load(this.collapseData!.stateA, ivec3(int(g), int(0), int(0)));
      const t: Node = this.uniforms.time.sub(state.y).sub(puff.peak - PUFF.lead);
      const strength = smoothstep(0, PUFF.rise, t).mul(exp(t.sub(PUFF.rise).max(0).div(-PUFF.fade)));
      const d: Node = length(max(abs(p.sub(vec3(...puff.at))).sub(vec3(...puff.half)), vec3(0)) as Node);
      sum = sum.add(select(state.x.greaterThan(0.5), strength.mul(float(1).sub(smoothstep(0, PUFF.soft, d))), float(0)));
    });
    return sum;
  }

  private collapseResetPass(): Node {
    const { stateA, stateB } = this.collapseData!;
    return Fn(() => {
      const c = ivec3(int(instanceIndex), int(0), int(0));
      textureStore(stateA, c, vec4(0)).toWriteOnly();
      textureStore(stateB, c, vec4(0)).toWriteOnly();
    })().compute(MAX_COLLAPSE_GROUPS).setName('core/collapse-reset');
  }

  /** Σ w of the solid support cells of group g in slice z (supportSums, y outer, x inner). */
  private supportSumPass(): Node {
    const { texture, offset, dims: bd } = this.woodField!;
    const { groups, partials } = this.collapseData!;
    return Fn(() => {
      const z = int(instanceIndex.mod(bd[2]));
      const g = instanceIndex.div(bd[2]);
      const sum = float(0).toVar();
      loop({ start: int(0), end: int(bd[1]), type: 'int', name: 'y' }, ({ y }: { y: Node }) => {
        loop({ start: int(0), end: int(bd[0]), type: 'int', name: 'x' }, ({ x }: { x: Node }) => {
          const cell = ivec3(x, y, z);
          const mask = uint(this.load(groups, cell).g.mul(255).round());
          const bit = mask.shiftRight(uint(g)).bitAnd(uint(1));
          const solid = this.load(this.pressure[0].solid, cell.add(ivec3(offset[0], offset[1], offset[2]))).r.greaterThan(0.5);
          sum.addAssign(select(bit.equal(uint(1)).and(solid), this.load(texture, cell).x, float(0)));
        });
      });
      textureStore(partials, ivec3(z, int(g), int(0)), vec4(sum, 0, 0, 0)).toWriteOnly();
    })().compute(bd[2] * MAX_COLLAPSE_GROUPS).setName('core/support-sum');
  }

  /** decideCollapse: fallen before, or support wood below threshold × initial. */
  private collapseDecisionPass(): Node {
    const { dims: bd } = this.woodField!;
    const { partials, stateA, stateB, limits } = this.collapseData!;
    return Fn(() => {
      const g = int(instanceIndex);
      const sum = float(0).toVar();
      loop({ start: int(0), end: int(bd[2]), type: 'int', name: 'z' }, ({ z }: { z: Node }) => {
        sum.addAssign(this.load(partials, ivec3(z, g, int(0))).x);
      });
      const components = [limits[0].x, limits[0].y, limits[0].z, limits[0].w, limits[1].x, limits[1].y, limits[1].z, limits[1].w];
      let limit: Node = components[MAX_COLLAPSE_GROUPS - 1];
      for (let i = MAX_COLLAPSE_GROUPS - 2; i >= 0; i -= 1) limit = select(g.equal(int(i)), components[i], limit);
      const previous = this.load(stateB, ivec3(g, int(0), int(0)));
      const wasDown = previous.x.greaterThan(0.5);
      const down = wasDown.or(limit.greaterThan(0).and(sum.lessThan(limit)));
      const time = select(wasDown, previous.y, select(down, this.uniforms.time, float(0)));
      textureStore(stateA, ivec3(g, int(0), int(0)), vec4(select(down, float(1), float(0)), time, sum, 0)).toWriteOnly();
    })().compute(MAX_COLLAPSE_GROUPS).setName('core/collapse');
  }

  /** tallyWood: one texel per z slice of the box, then the state of each group. */
  private tallyPass(row: THREE.Storage3DTexture): Node {
    const { texture, offset, dims: bd, init } = this.woodField!;
    const { groups } = this.collapseData!;
    return Fn(() => {
      const i = int(instanceIndex), out = vec4(0).toVar();
      If(i.lessThan(int(bd[2])), () => {
        loop({ start: int(0), end: int(bd[1]), type: 'int', name: 'y' }, ({ y }: { y: Node }) => {
          loop({ start: int(0), end: int(bd[0]), type: 'int', name: 'x' }, ({ x }: { x: Node }) => {
            const cell = ivec3(x, y, i), wood = this.load(texture, cell);
            const standing = this.load(init, cell).r.greaterThan(0.5).and(this.load(this.pressure[0].solid, cell.add(ivec3(offset[0], offset[1], offset[2]))).r.greaterThan(0.5));
            const house = this.groupIndex(this.load(groups, cell).b).lessThan(0.5);
            const burns = select(standing.and(wood.z.greaterThan(TALLY_BURNING)), float(1), float(0));
            out.addAssign(vec4(select(standing.and(house), wood.x.mul(float(1).sub(wood.w)), float(0)), burns, burns.mul(float(x)), burns.mul(float(y))));
          });
        });
      }).Else(() => { out.assign(this.load(this.collapseData!.stateA, ivec3(i.sub(int(bd[2])), int(0), int(0)))); });
      textureStore(row, ivec3(i, int(0), int(0)), out).toWriteOnly();
    })().compute(bd[2] + MAX_COLLAPSE_GROUPS).setName('core/wood-tally');
  }

  private stateCopyPass(): Node {
    const { stateA, stateB } = this.collapseData!;
    return Fn(() => {
      const c = ivec3(int(instanceIndex), int(0), int(0));
      textureStore(stateB, c, this.load(stateA, c)).toWriteOnly();
    })().compute(MAX_COLLAPSE_GROUPS).setName('core/state-copy');
  }

  /** effectiveSolid: debris of fallen groups added, eroded wood and fallen members removed. */
  private effectiveSolidPass(): Node {
    const dims = this.grid.dims;
    const { texture, offset, dims: bd } = this.woodField!;
    const init = this.woodInit!;
    const { groups } = this.collapseData!;
    const k = this.solidFuelUniforms;
    return Fn(() => {
      const c = this.cell(dims);
      const value = this.load(this.solidSource, c).r.toVar();
      const local: Node = c.sub(ivec3(offset[0], offset[1], offset[2]));
      const inBox = local.x.greaterThanEqual(int(0)).and(local.x.lessThan(int(bd[0])))
        .and(local.y.greaterThanEqual(int(0))).and(local.y.lessThan(int(bd[1])))
        .and(local.z.greaterThanEqual(int(0))).and(local.z.lessThan(int(bd[2])));
      If(inBox, () => {
        const cb = local.clamp(ivec3(0), ivec3(bd[0] - 1, bd[1] - 1, bd[2] - 1));
        const data = this.load(groups, cb);
        const member = this.groupIndex(data.r);
        const debris = this.groupIndex(data.b);
        const debrisDown = debris.greaterThan(0.5).and(this.groupState(debris).x.greaterThan(0.5));
        value.assign(select(debrisDown, max(value, data.a), value));
        const eroded = this.load(init, cb).r.greaterThan(0.5).and(this.load(texture, cb).x.lessThanEqual(k.erosionThreshold));
        const memberDown = member.greaterThan(0.5).and(this.groupState(member).x.greaterThan(0.5));
        value.assign(select(eroded.or(memberDown), float(0), value));
      });
      textureStore(this.solidMask as THREE.Storage3DTexture, c, vec4(value, 0, 0, 0)).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/solid-effective');
  }

  private woodCopyPass(): Node {
    const { texture, dims: bd } = this.woodField!;
    const next = this.woodNext!;
    return Fn(() => {
      const cb = this.cell(bd);
      textureStore(texture, cb, this.load(next, cb)).toWriteOnly();
      if (this.wallWater) textureStore(this.wallWater, cb, this.load(this.wallWaterNext!, cb)).toWriteOnly();
    })().compute(bd[0] * bd[1] * bd[2]).setName('core/wood-copy');
  }

  private advectVelocityPass(oxygen = false, plume = false): Node {
    const dims = this.grid.dims;
    const f = this.flowUniforms;
    return Fn(() => {
      const c = this.cell(dims);
      const uvw = this.uvwOf(c, dims);
      const p = this.worldOf(uvw);
      const dt = this.uniforms.dt;
      const h = this.uniforms.h;
      const back = this.safeBacktrace(uvw);
      const v = texture3D(this.velocity, back, 0).xyz.toVar();
      const s = this.load(this.scalars, c);
      const heat = s.y;
      const hot = smoothstep(0.15, 0.9, heat);

      // C221: slow breathing wave for buoyancy and eddy surges (dedicated plume graph only).
      let breathWave: Node | null = null;
      if (plume) {
        breathWave = float(0).toVar();
        const buoyancyScale = float(1).toVar();
        If(f.plumePulse.greaterThan(0), () => {
          breathWave!.assign(this.breathWaveNode());
          buoyancyScale.assign(float(1).add(f.plumePulse.mul(PLUME_BUOYANCY_BREATH).mul(breathWave!)).max(0.5));
        });
        // Buoyancy.
        v.y.addAssign(f.buoyancy.mul(heat).mul(buoyancyScale).sub(f.sootWeight.mul(s.z)).mul(dt));
      } else {
        // Buoyancy.
        v.y.addAssign(f.buoyancy.mul(heat).sub(f.sootWeight.mul(s.z)).mul(dt));
      }

      // C48 hot-gas viscosity (stabilizers.ts): explicit 7-point Laplacian of the
      // previous velocity, solid neighbours at rest, capped diffusion number.
      If(f.viscosity.greaterThan(0), () => {
        const centre = this.load(this.velocity, c).xyz;
        let laplacian: Node = centre.mul(-6);
        for (const axis of [0, 1, 2] as const) for (const dir of [1, -1] as const) {
          const neighbour = this.neighbour(c, axis, dir, dims).coord;
          const solid = this.solidAt(this.pressure[0], neighbour).greaterThan(0.5);
          laplacian = laplacian.add(select(solid, this.moving ? this.wallAt(neighbour) : vec3(0), this.load(this.velocity, neighbour).xyz));
        }
        const nu = f.viscosity.mul(float(1).add(f.viscosityHeat.mul(heat.max(0))));
        v.addAssign(laplacian.mul(nu.mul(dt).div(h.mul(h)).min(VISCOSITY_DIFFUSION_CAP)));
      });

      // Vorticity confinement, stronger inside the flame.
      const w = this.load(this.curl, c);
      const magnitude = (axis: 0 | 1 | 2, dir: 1 | -1) => this.load(this.curl, this.neighbour(c, axis, dir, dims).coord).w;
      const gradient = vec3(
        magnitude(0, 1).sub(magnitude(0, -1)),
        magnitude(1, 1).sub(magnitude(1, -1)),
        magnitude(2, 1).sub(magnitude(2, -1)),
      );
      const n = gradient.div(max(length(gradient), 1e-5));
      const confinement = cross(n, w.xyz).mul(f.vorticity).mul(h)
        .mul(float(1).add(f.vorticityFlameBoost.mul(hot)));
      // C48 gate (stabilizers.ts): heat band, cut near fuel sources, floor ramp.
      // Neutral settings keep the original expression.
      const gated = f.confinementHeatMax.greaterThan(f.confinementHeatMin)
        .or(f.confinementSourceCut.greaterThan(0)).or(f.confinementFloor.greaterThan(0));
      If(gated, () => {
        const band = select(f.confinementHeatMax.greaterThan(f.confinementHeatMin),
          smoothstep(f.confinementHeatMin, f.confinementHeatMax, heat), float(1));
        const source = float(0).toVar();
        for (const slot of this.brushSlots) {
          const [meta] = slot.v;
          const fuel = meta.z.greaterThan(0.5).and(meta.x.lessThan(0.5));
          source.assign(max(source, select(fuel, this.brushWeight(slot, p), float(0))));
        }
        const height = uvw.y.mul(this.uniforms.worldSize.y);
        const ramp = select(f.confinementFloor.greaterThan(0), smoothstep(0, f.confinementFloor, height), float(1));
        const gate = band.mul(float(1).sub(f.confinementSourceCut.mul(source.clamp(0, 1)))).mul(ramp);
        v.addAssign(confinement.mul(gate).mul(dt));
      }).Else(() => {
        v.addAssign(confinement.mul(dt));
      });

      // Turbulence: scrolling vector noise inside hot gas (its divergence is projected away).
      const noisePosition = p.mul(f.turbulenceScale).add(vec3(0, this.uniforms.time.mul(f.turbulenceRise).mul(f.turbulenceScale).negate(), 0));
      const turbulence = texture3D(this.noise, noisePosition, 0).xyz.mul(2).sub(1);
      v.addAssign(turbulence.mul(f.turbulence).mul(hot).mul(dt));
      // C221 (mirror: plumeFreedom.ts): broad lateral drafts + fine curling eddies inside flame and smoke.
      if (plume) {
        If(f.plumeEddy.greaterThan(0), () => {
          const height = uvw.y.mul(this.uniforms.worldSize.y);
          const smokeMask = smoothstep(PLUME_SOOT_MIN, PLUME_SOOT_FULL, s.z).mul(PLUME_SOOT_SHARE);
          const heightRamp = float(PLUME_BASE_SHARE).add(float(1 - PLUME_BASE_SHARE).mul(smoothstep(PLUME_HEIGHT_FLOOR, PLUME_HEIGHT_FULL, height)));
          const plumeMask = max(hot, smokeMask).mul(heightRamp);
          const surge = float(1).add(f.plumePulse.mul(PLUME_EDDY_SURGE).mul(breathWave!.max(0)));
          const broadPos = p.mul(f.turbulenceScale.mul(PLUME_BROAD_SCALE))
            .add(vec3(PLUME_BROAD_OFFSET[0], this.uniforms.time.mul(f.turbulenceRise).mul(f.turbulenceScale).mul(-PLUME_BROAD_RISE * PLUME_BROAD_SCALE), PLUME_BROAD_OFFSET[2]));
          const finePos = p.mul(f.turbulenceScale.mul(PLUME_FINE_SCALE))
            .add(vec3(PLUME_FINE_OFFSET[0], this.uniforms.time.mul(f.turbulenceRise).mul(f.turbulenceScale).mul(-PLUME_FINE_RISE * PLUME_FINE_SCALE), PLUME_FINE_OFFSET[2]));
          const broadNoise = texture3D(this.noise, broadPos, 0).xyz.mul(2).sub(1);
          const fineNoise = texture3D(this.noise, finePos, 0).xyz.mul(2).sub(1);
          const eddy = broadNoise.mul(vec3(...PLUME_BROAD_WEIGHT).mul(PLUME_BROAD_GAIN))
            .add(fineNoise.mul(vec3(...PLUME_FINE_WEIGHT).mul(PLUME_FINE_GAIN)));
          v.addAssign(eddy.mul(f.turbulence.mul(f.plumeEddy).mul(surge).mul(plumeMask).mul(dt)));
        });
      }
      v.addAssign(f.wind.mul(dt));

      // Brushes: target velocity for fuel jets, accelerations for forces.
      for (const slot of this.brushSlots) {
        const [meta, , , dir, rates] = slot.v;
        const active = meta.z.greaterThan(0.5);
        const wgt = select(active, this.brushWeight(slot, p), float(0));
        const kind = meta.x;
        const isFuel = kind.lessThan(0.5).and(dir.w.greaterThan(0));
        const isForce = kind.greaterThan(0.5).and(kind.lessThan(1.5));
        v.assign(select(isFuel, (mix as (...args: Node[]) => Node)(v, dir.xyz.mul(dir.w), wgt.mul(rates.w)), v));
        v.addAssign(select(isForce, dir.xyz.mul(rates.z).mul(wgt).mul(dt), vec3(0)));
      }

      if (this.stream) {
        // C250: the packets carry the gas along with them.
        const jet = this.stream.sample(p);
        v.assign((mix as (...args: Node[]) => Node)(v, jet.velocity, jet.weight.mul(this.stream.grip)));
      }

      v.mulAssign(exp(f.drag.mul(dt).negate()));

      // C48 side sponge (stabilizers.ts): horizontal velocity relaxes to rest
      // within spongeCells of the x/z faces.
      If(f.spongeSide.greaterThan(0), () => {
        const cx = float(c.x), cz = float(c.z);
        const distance = min(min(cx.add(0.5), float(dims[0] - 0.5).sub(cx)), min(cz.add(0.5), float(dims[2] - 0.5).sub(cz)));
        const ramp = select(f.spongeCells.greaterThan(0), float(1).sub(smoothstep(0, f.spongeCells, distance)), float(0));
        const k = exp(f.spongeSide.mul(ramp).mul(dt).negate());
        v.x.mulAssign(k);
        v.z.mulAssign(k);
      });

      const fluid = float(1).sub(this.solidAt(this.pressure[0], c));
      // C81/C81b (combustion.ts deficitAfterStep): clamp(Dₐ + q·dt·R) from scalB.w and the
      // reaction just written; solids store 1, so a freed cell brings no air.
      const deficit: Node = oxygen
        ? float(1).sub(fluid).add(fluid.mul(this.clampDeficitGpu(this.load(this.scalB, c).w.add(
          this.combustionUniforms.oxygenDemand.mul(dt).mul(this.load(this.scalars, c).w)))))
        : float(0);
      if (this.moving) {
        const wall = this.wallAt(c);
        v.assign(mix(v, wall, this.moving.dragWeight(p, h, dt)));
        textureStore(this.velB, c, vec4(mix(wall, v, fluid), deficit)).toWriteOnly();
      } else textureStore(this.velB, c, vec4(v.mul(fluid), deficit)).toWriteOnly();
    })().compute(this.grid.cellCount).setName(`core/advect-velocity${oxygen ? '-o2' : ''}${plume ? '-plume' : ''}`);
  }

  /** rhs = ∇·u* − expansion·reaction (approximate collocated projection). */
  private divergencePass(rhs: THREE.Storage3DTexture): Node {
    const dims = this.grid.dims;
    return Fn(() => {
      const c = this.cell(dims);
      const center = this.load(this.velB, c).xyz;
      const component = ['x', 'y', 'z'] as const;
      let div: Node = float(0);
      for (const axis of [0, 1, 2] as const) {
        const side = (dir: 1 | -1) => {
          const n = this.neighbour(c, axis, dir, dims);
          const value = this.load(this.velB, n.coord)[component[axis]];
          const solid = this.solidAt(this.pressure[0], n.coord).greaterThan(0.5);
          // C82 (multigrid.ts boundaryGhostVelocity): mirror on floor and closed faces, zero-gradient on open faces.
          const comp = center[component[axis]];
          const outsideValue = axis === 1 && dir < 0
            ? comp.negate()
            : mix(comp.negate(), comp, axis === 1 ? this.uniforms.topOpen : this.uniforms.sidesOpen);
          return select(n.outside, outsideValue, select(solid, this.moving ? this.wallAt(n.coord)[component[axis]] : float(0), value));
        };
        div = div.add(side(1).sub(side(-1)));
      }
      const divergence = div.div(this.uniforms.h.mul(2));
      let source: Node = this.combustionUniforms.expansion.mul(this.load(this.scalars, c).w);
      if (this.puffs.length > 0) source = source.add(this.puffAt(this.worldOf(this.uvwOf(c, dims))).mul(PUFF.gust));
      const fluid = this.solidAt(this.pressure[0], c).lessThan(SOLID_CELL);
      textureStore(rhs, c, vec4(select(fluid, divergence.sub(source), float(0)), 0, 0, 0)).toWriteOnly();
    })().compute(this.grid.cellCount).setName('core/divergence');
  }

  /** Σβq_n and D for one cell (multigrid.ts neighbourTerm mirror). */
  private stencil(level: LevelTextures, q: THREE.Storage3DTexture, c: Node): { sum: Node; diagonal: Node; solid: Node } {
    if (!this.emptyPressureDomain) return this.pressureTerms(level, q, c, false);
    const terms = vec3(0).toVar();
    const write = (empty: boolean) => {
      const { sum, diagonal, solid } = this.pressureTerms(level, q, c, empty);
      terms.assign(vec3(sum, diagonal, solid));
    };
    If(this.emptyPressureDomain.greaterThan(0.5), () => write(true)).Else(() => write(false));
    return { sum: terms.x, diagonal: terms.y, solid: terms.z };
  }

  private pressureTerms(level: LevelTextures, q: THREE.Storage3DTexture, c: Node, empty: boolean): { sum: Node; diagonal: Node; solid: Node } {
    const dims = level.dims;
    const sc = empty ? float(0) : this.solidAt(level, c);
    let sum: Node = float(0);
    let diagonal: Node = float(0);
    for (const axis of [0, 1, 2] as const) {
      for (const dir of [1, -1] as const) {
        const n = this.neighbour(c, axis, dir, dims);
        const beta = empty ? float(1) : float(1).sub(max(this.solidAt(level, n.coord), sc));
        diagonal = diagonal.add(select(n.outside, this.openFaceDiagonal(axis, dir), beta));
        sum = sum.add(select(n.outside, float(0), beta.mul(this.load(q, n.coord).r)));
      }
    }
    return { sum, diagonal, solid: sc };
  }

  // Multigrid kernels share one name per type: setName() lands in the WGSL
  // as a comment and would otherwise defeat program sharing across levels.
  private readonly smoothCache = new Map<string, Node>();

  private smoothPass(levelIndex: number, direction: 'ab' | 'ba'): Node {
    const key = `${levelIndex}:${direction}`;
    const cached = this.smoothCache.get(key);
    if (cached) return cached;
    const level = this.pressure[levelIndex];
    const src = direction === 'ab' ? level.a : level.b;
    const dst = direction === 'ab' ? level.b : level.a;
    const omega = this.schedule.omega;
    const node = Fn(() => {
      const c = this.cell(level.dims);
      const { sum, diagonal, solid } = this.stencil(level, src, c);
      const qc = this.load(src, c).r;
      const jacobi = sum.sub(this.load(level.rhs, c).r.mul(level.h2)).div(max(diagonal, 1e-6));
      const relaxed = mix(qc, jacobi, omega);
      const value = select(diagonal.lessThan(1e-6).or(solid.greaterThanEqual(SOLID_CELL)), float(0), relaxed);
      textureStore(dst, c, vec4(value, 0, 0, 0)).toWriteOnly();
    })().compute(level.level.cellCount).setName('core/mg-smooth');
    this.smoothCache.set(key, node);
    return node;
  }

  private residualPass(levelIndex: number): Node {
    const level = this.pressure[levelIndex];
    return Fn(() => {
      const c = this.cell(level.dims);
      const { sum, diagonal, solid } = this.stencil(level, level.a, c);
      const qc = this.load(level.a, c).r;
      const r = this.load(level.rhs, c).r.sub(sum.sub(diagonal.mul(qc)).div(level.h2));
      textureStore(level.b, c, vec4(select(solid.greaterThanEqual(SOLID_CELL), float(0), r), 0, 0, 0)).toWriteOnly();
    })().compute(level.level.cellCount).setName('core/mg-residual');
  }

  private restrictPass(fineIndex: number): Node {
    const fine = this.pressure[fineIndex];
    const coarse = this.pressure[fineIndex + 1];
    return Fn(() => {
      const c = this.cell(coarse.dims);
      const base = c.mul(int(2));
      let sum: Node = float(0);
      for (let o = 0; o < 8; o += 1) {
        sum = sum.add(this.load(fine.b, base.add(ivec3(o & 1, (o >> 1) & 1, (o >> 2) & 1))).r);
      }
      textureStore(coarse.rhs, c, vec4(sum.div(8), 0, 0, 0)).toWriteOnly();
      textureStore(coarse.a, c, vec4(0)).toWriteOnly();
    })().compute(coarse.level.cellCount).setName('core/mg-restrict');
  }

  /** B_l = A_l + trilinear(A_{l+1}) with boundary ghosts (multigrid.ts prolongSample). */
  private prolongPass(fineIndex: number): Node {
    const fine = this.pressure[fineIndex];
    const coarse = this.pressure[fineIndex + 1];
    return Fn(() => {
      const cd: Node = ivec3(coarse.dims);
      const c = this.cell(fine.dims);
      const p = vec3(c).add(0.5).div(2).sub(0.5);
      const base: Node = ivec3(floor(p) as Node);
      const f = p.sub(floor(p));
      const tap = (i: number, j: number, k: number) => {
        const raw: Node = base.add(ivec3(i, j, k));
        const top = raw.y.greaterThanEqual(cd.y);
        const side = raw.x.lessThan(int(0)).or(raw.x.greaterThanEqual(cd.x));
        const depth = raw.z.lessThan(int(0)).or(raw.z.greaterThanEqual(cd.z));
        const flip = (cond: Node, open: Node) => select(cond, float(1).sub(open.mul(2)), float(1));
        const sign = flip(top, this.uniforms.topOpen)
          .mul(flip(side, this.uniforms.sidesOpen))
          .mul(flip(depth, this.uniforms.sidesOpen));
        const clamped = raw.clamp(ivec3(0), cd.sub(int(1)));
        return this.load(coarse.a, clamped).r.mul(sign);
      };
      const e = mix(
        mix(mix(tap(0, 0, 0), tap(1, 0, 0), f.x), mix(tap(0, 1, 0), tap(1, 1, 0), f.x), f.y),
        mix(mix(tap(0, 0, 1), tap(1, 0, 1), f.x), mix(tap(0, 1, 1), tap(1, 1, 1), f.x), f.y),
        f.z,
      );
      const solid = this.solidAt(fine, c).greaterThanEqual(SOLID_CELL);
      textureStore(fine.b, c, vec4(select(solid, float(0), this.load(fine.a, c).r.add(e)), 0, 0, 0)).toWriteOnly();
    })().compute(fine.level.cellCount).setName('core/mg-prolong');
  }

  /** u = u* − ∇q, ghosts: −q through open faces, +q through walls and solids. */
  private projectPass(pressure: THREE.Storage3DTexture, oxygen = false): Node {
    const dims = this.grid.dims;
    const fine = this.pressure[0];
    return Fn(() => {
      const c = this.cell(dims);
      const qc = this.load(pressure, c).r;
      const q = (axis: 0 | 1 | 2, dir: 1 | -1) => {
        const n = this.neighbour(c, axis, dir, dims);
        const solid = this.solidAt(fine, n.coord).greaterThan(0.5);
        const ghost = axis === 1 && dir < 0
          ? qc
          : (axis === 1 ? mix(qc, qc.negate(), this.uniforms.topOpen) : mix(qc, qc.negate(), this.uniforms.sidesOpen));
        return select(n.outside, ghost, select(solid, qc, this.load(pressure, n.coord).r));
      };
      const gradient = vec3(q(0, 1).sub(q(0, -1)), q(1, 1).sub(q(1, -1)), q(2, 1).sub(q(2, -1)))
        .div(this.uniforms.h.mul(2));
      const v = this.load(this.velB, c).xyz.sub(gradient).toVar();
      // C82 (multigrid.ts clampBoundaryVelocity): non-penetration on floor and closed domain faces.
      v.y.assign(select(c.y.equal(int(0)), max(v.y, 0), v.y));
      const topClosed = this.uniforms.topOpen.lessThan(0.5);
      v.y.assign(select(topClosed.and(c.y.equal(int(dims[1] - 1))), min(v.y, 0), v.y));
      const sidesClosed = this.uniforms.sidesOpen.lessThan(0.5);
      v.x.assign(select(sidesClosed.and(c.x.equal(int(0))), max(v.x, 0), v.x));
      v.x.assign(select(sidesClosed.and(c.x.equal(int(dims[0] - 1))), min(v.x, 0), v.x));
      v.z.assign(select(sidesClosed.and(c.z.equal(int(0))), max(v.z, 0), v.z));
      v.z.assign(select(sidesClosed.and(c.z.equal(int(dims[2] - 1))), min(v.z, 0), v.z));
      const fluid = float(1).sub(this.solidAt(fine, c));
      // C81: velB.w (the deficit) is copied as is, on both paths.
      const deficit: Node = oxygen ? this.load(this.velB, c).w : float(0);
      if (this.moving) {
        // No penetration at adjacent moving/static walls. Tangential components survive.
        for (const axis of [0, 1, 2] as const) for (const dir of [-1, 1] as const) {
          const n = this.neighbour(c, axis, dir, dims);
          const solid = n.outside.not().and(this.solidAt(fine, n.coord).greaterThan(0.5));
          const component = ['x', 'y', 'z'][axis];
          const wall = this.wallAt(n.coord)[component];
          v[component].assign(select(solid, dir > 0 ? min(v[component], wall) : max(v[component], wall), v[component]));
        }
        textureStore(this.velocity, c, vec4((mix as (...args: Node[]) => Node)(this.wallAt(c), v, fluid), deficit)).toWriteOnly();
      } else textureStore(this.velocity, c, vec4(v.mul(fluid), deficit)).toWriteOnly();
    })().compute(this.grid.cellCount).setName(oxygen ? 'core/project-o2' : 'core/project');
  }
}
