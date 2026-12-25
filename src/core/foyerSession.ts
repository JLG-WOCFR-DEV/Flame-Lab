/**
 * C185a: encapsulates the « Foyer » lifecycle (development variants of Bois,
 * priming envelope, preheat batching, per-log wetness texture and activity
 * estimation) outside FlameCore. Strictly structural: zero visual change.
 */
import type * as THREE from 'three';
import { FOYER_WATER, burnLevel, foyerPreset, primingLevel, type FoyerMode } from './foyer.ts';
import { WOOD_PACE } from './hearthLife.ts';
import { ADDED_LOG_CURVE, LOG_LIGHTS_ABOVE, LogFeed } from './logFeed.ts';
import { HearthLighting, kindlingBrush, kindlingTouch } from './lighting.ts';
import type { FlamePreset } from './presets.ts';
import { createWetnessTexture } from './render/woodWetnessNode.ts';
import type { FlameBrush } from './sim/emitters.ts';
import { WoodWetness, logFrame } from './sim/woodWetness.ts';
import type { SurfacePick } from './pick/surfacePick.ts';

const UP = [0, 1, 0] as const;

export interface WetnessState {
  readonly wetness: WoodWetness;
  readonly map: THREE.DataTexture;
}

export interface LogWetnessBinding extends WetnessState {
  readonly log: number;
}

export class FoyerSession {
  private _mode: FoyerMode | null;
  private primedBrushes?: readonly FlameBrush[];
  private lastPrimingLevel = Number.NaN;
  private _preheatSteps = 0;
  private wetnessState?: WetnessState;
  private bellowsActivity = 0;
  /** C177: seconds the wood is ahead of the gas (behind when negative), and its speed. */
  private lead = 0;
  private pace = 1;
  /** C176.2: places of the logs added while the fire burns (none outside the three-log variants). */
  private _feed = new LogFeed(0);
  /** C213: the match and the kindling; « feu » from the start unless the hearth was laid cold. */
  readonly lighting = new HearthLighting();
  private readonly dt: number;
  private readonly createMap: (wetness: WoodWetness) => THREE.DataTexture;

  constructor(
    initialMode: FoyerMode | null,
    dt: number,
    createMap: (wetness: WoodWetness) => THREE.DataTexture = createWetnessTexture,
  ) {
    this._mode = initialMode;
    this.dt = dt;
    this.createMap = createMap;
  }

  /** C177: the clock of the wood at simulated time `time`: every curve of the hearth is read on it. */
  clock(time: number): number { return time + this.lead; }

  get woodPace(): number { return this.pace; }
  /** Speed of the wood from the next step on; a hearth without wood of its own ignores it. */
  setWoodPace(pace: number): void { this.pace = Number.isFinite(pace) && pace > 0 ? pace : 1; }

  /** One step of that clock; the speed the solver must give to the wood. The kindling and a preheat keep the ordinary one, embers bring it back. */
  advanceWood(preset: FlamePreset, dt: number, simulationTime: number): number {
    if (this.pace === 1 || !preset.burnCurve) return 1;
    if (this._preheatSteps > 0 || this.lighting.phase !== 'feu') return 1;
    if (this.pace > 1 && this.lighting.fireTime(this.clock(simulationTime)) > 60 && this.hearthLevel(preset, simulationTime) <= WOOD_PACE.embers) { this.pace = 1; return 1; }
    this.lead += (this.pace - 1) * dt;
    return this.pace;
  }

  get mode(): FoyerMode | null {
    return this._mode;
  }

  setMode(mode: FoyerMode | null): void {
    this._mode = mode;
  }

  activeMode(preset: FlamePreset): FoyerMode | null {
    return preset.priming ? this._mode : null;
  }

  get preheatSteps(): number {
    return this._preheatSteps;
  }

  get feed(): LogFeed {
    return this._feed;
  }

  get wetness(): WetnessState | undefined {
    return this.wetnessState;
  }

  get waterQuenchScale(): number | undefined {
    if (!this.wetnessState) return undefined;
    return this.wetnessState.wetness.pieces.length > 1 ? FOYER_WATER.hearthScale : FOYER_WATER.quenchScale;
  }

  resolvePreset(requested: FlamePreset, hasPrepared: boolean, paddleEnabled: boolean): FlamePreset {
    return this._mode && !hasPrepared && !paddleEnabled ? foyerPreset(requested, this._mode) : requested;
  }

  configureForBuild(preset: FlamePreset, hasWoodBox: boolean): WetnessState | undefined {
    this.bellowsActivity = 0;
    this.startLighting(preset, this._mode === 'buches-froid');
    this.armPreheat(preset);
    this.dispose();
    const reserve = hasWoodBox ? preset.reserveLogs ?? [] : [];
    this._feed = new LogFeed(reserve.length);
    const wetLogs = hasWoodBox
      ? [...preset.props, ...reserve.map((solid) => ({ solid, model: 'buche' as const }))].flatMap((prop, piece) =>
        prop.model === 'buche' && prop.solid.combustible && prop.solid.shape === 'capsule'
          ? [{ piece, frame: logFrame(prop.solid) }]
          : [])
      : [];
    if (wetLogs.length > 0) {
      const wetness = new WoodWetness(wetLogs);
      this.wetnessState = { wetness, map: this.createMap(wetness) };
    }
    return this.wetnessState;
  }

  armPreheat(preset: FlamePreset): void {
    this._preheatSteps = Math.max(0, Math.round((preset.preheat ?? 0) / this.dt));
  }

  takePreheatBatch(maxSteps: number): number {
    if (this._preheatSteps <= 0) return 0;
    const count = Math.min(this._preheatSteps, maxSteps);
    this._preheatSteps -= count;
    return count;
  }

  recipeBrushes(preset: FlamePreset): readonly FlameBrush[] {
    return this.primedBrushes ?? preset.brushes;
  }

  updatePriming(preset: FlamePreset, simulationTime: number): boolean {
    const priming = preset.priming;
    if (!priming) return false;
    const { phase, growth } = this.lighting;
    if (phase === 'prend') {
      this.lastPrimingLevel = Number.NaN;
      this.primedBrushes = preset.brushes.map((b) => (b.id === priming.id ? kindlingBrush(b, growth) : b));
      return true;
    }
    const level = phase === 'feu' ? primingLevel(priming, this.lighting.fireTime(this.clock(simulationTime))) : 0;
    if (level === this.lastPrimingLevel) return false;
    this.lastPrimingLevel = level;
    this.primedBrushes = preset.brushes.map((b) => (b.id !== priming.id
      ? b
      : level > 0 ? { ...b, fuelRate: b.fuelRate * level, heat: b.heat * level } : { ...b, enabled: false }));
    return true;
  }

  wetLogForPiece(piece: number): LogWetnessBinding | undefined {
    const state = this.wetnessState;
    if (!state) return undefined;
    const log = state.wetness.pieces.indexOf(piece);
    return log >= 0 ? { ...state, log } : undefined;
  }

  dry(dt: number): void {
    this.wetnessState?.wetness.dry(dt);
  }

  depositWater(
    brushes: readonly FlameBrush[],
    dt: number,
    impactFor: (point: readonly number[]) => SurfacePick | undefined,
  ): void {
    const state = this.wetnessState;
    if (!state) return;
    const { wetness, map } = state;
    const water = brushes.find((b) => b.id === 'outil-eau' && b.enabled && b.strength > 0);
    const impact = water ? impactFor(water.a) : undefined;
    // C171.3b: the trace keeps the footprint of the full brush; only its cooling shrinks.
    if (water && impact) {
      const hit = wetness.logOf(impact.id), radius = water.radius / this.waterQuenchScale!;
      wetness.deposit(hit, impact.point, impact.normal, water.strength, radius, dt);
      // C211: the rain of the can also falls on the logs around the one it aims at.
      if (hit >= 0) for (let log = 0; log < wetness.pieces.length; log += 1) if (log !== hit) wetness.deposit(log, impact.point, UP, water.strength, radius, dt);
    }
    if (wetness.sync()) map.needsUpdate = true;
  }

  /** C176.3: CPU recovery envelope (no readback) feeding audio/HUD activity after bellows use. */
  noteBellows(intensity: number, dt: number): void {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(intensity) ? intensity : 0));
    if (clamped > this.bellowsActivity) {
      this.bellowsActivity = Math.min(clamped, this.bellowsActivity + (clamped - this.bellowsActivity) * Math.min(1, dt * 8));
    } else {
      this.bellowsActivity = Math.max(0, this.bellowsActivity * Math.exp(-Math.max(0, dt) / 1.2));
      if (this.bellowsActivity < 1e-4) this.bellowsActivity = 0;
    }
  }

  get bellowsBoostActivity(): number {
    return this.bellowsActivity;
  }

  estimateFireActivity(
    preset: FlamePreset,
    simulationTime: number,
    burning: number,
    tools: number,
    rest: number,
  ): number {
    const curve = preset.burnCurve;
    if (curve) return Math.min(2, this.hearthLevel(preset, simulationTime) + this.bellowsActivity * 0.5 + (tools > 0 ? 1 : 0));
    if (rest > 0) return Math.min(2, (burning + tools) / rest);
    return Math.min(2, tools > 0 ? 1 : 0);
  }

  /** C176.2: the hearth is still hot enough to light a fresh log (estimate, no readback). */
  canLight(preset: FlamePreset, simulationTime: number): boolean {
    return preset.burnCurve ? this.hearthLevel(preset, simulationTime) >= LOG_LIGHTS_ABOVE : false;
  }

  /** Estimated strength of the hearth, its added logs included (no readback); 0 without a burn curve. */
  hearthLevel(preset: FlamePreset, simulationTime: number): number {
    return preset.burnCurve ? this.lighting.early ?? burnLevel(preset.burnCurve, this.lighting.fireTime(this.clock(simulationTime))) + this.addedActivity(simulationTime) : 0;
  }

  /** C176.2: estimated share of the added logs, each after its own landing. */
  private addedActivity(simulationTime: number): number {
    let sum = 0;
    for (const landed of this._feed.landings()) sum += burnLevel(ADDED_LOG_CURVE, this.clock(simulationTime) - landed);
    return sum;
  }

  /** C213: one step of the match and the kindling, with what the tools did on the step before. */
  stepLighting(preset: FlamePreset, dt: number, simulationTime: number, tools: readonly FlameBrush[]): void {
    if (preset.burnCurve && this.lighting.phase !== 'feu') this.lighting.step(dt, this.clock(simulationTime), kindlingTouch(tools));
  }

  /** C213: burning at once, or cold under its kindling; only the hearths of logs can be laid cold. */
  private startLighting(preset: FlamePreset, cold: boolean): void {
    this.lead = 0;
    this.lighting.reset(cold && Boolean(preset.burnCurve));
    this.primedBrushes = undefined;
    this.lastPrimingLevel = Number.NaN;
    if (this.lighting.phase !== 'feu') this.updatePriming(preset, 0);
  }

  /** `cold` (C213): waits for a match; by default the hearth starts as its mode says. */
  reset(preset: FlamePreset, cold = this._mode === 'buches-froid'): void {
    this._feed.reset();
    // C177: fresh logs burn at the ordinary speed; the slow wood of the fireplace stays.
    if (this.pace > 1) this.pace = 1;
    if (this.wetnessState) {
      this.wetnessState.wetness.clear();
      this.wetnessState.map.needsUpdate = true;
    }
    this.bellowsActivity = 0;
    this.startLighting(preset, cold);
    this.armPreheat(preset);
  }

  dispose(): void {
    const state = this.wetnessState;
    if (!state) return;
    this.wetnessState = undefined;
    state.map.dispose();
  }
}
