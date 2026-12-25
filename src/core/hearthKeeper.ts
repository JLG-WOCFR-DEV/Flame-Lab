/**
 * C177: what a hearth does by itself in the running scene, kept out of FlameCore: the pockets of sap that
 * burst, and the fireplace to watch (its camera, the logs it adds). The rules are in hearthLife.ts.
 */
import * as THREE from 'three/webgpu';
import type { FoyerSession } from './foyerSession.ts';
import { HEARTHSIDE, SAP, SapPockets, hearthsideSway, sapPlace, type SapPop } from './hearthLife.ts';
import type { FlamePreset } from './presets.ts';
import { createBrush, type FlameBrush } from './sim/emitters.ts';

/** Seconds a log needs, on the clock of the wood, before its own sap may burst. */
const LOG_HEATS = 25;
/** Seconds of fire before the first log is added. */
const SETTLED = 60;

export class HearthKeeper {
  private readonly sap = new SapPockets();
  private burst: { readonly pop: SapPop; readonly at: number } | null = null;
  /** Camera the fireplace started from, wall seconds since, clock of the wood at the last log. */
  private side: { readonly offset: THREE.Spherical; seconds: number; fedAt: number } | null = null;

  /** The fire starts again; the fireplace goes on. */
  reset(): void {
    this.sap.reset(); this.burst = null;
    if (this.side) this.side.fedAt = Number.NEGATIVE_INFINITY;
  }

  get watching(): boolean { return this.side !== null; }
  watch(camera: THREE.Camera, target: THREE.Vector3): void {
    this.side ??= { offset: new THREE.Spherical().setFromVector3(new THREE.Vector3().subVectors(camera.position, target)), seconds: 0, fedAt: Number.NEGATIVE_INFINITY };
  }
  /** False when nobody was watching. */
  leave(): boolean { const was = this.watching; this.side = null; return was; }

  /** One image of the fireplace: the camera sways around where it stood. */
  sway(interval: number, camera: THREE.Camera, target: THREE.Vector3): void {
    if (!this.side) return;
    this.side.seconds += interval;
    const { turn, rise, dolly } = hearthsideSway(this.side.seconds), { radius, phi, theta } = this.side.offset;
    camera.position.setFromSphericalCoords(radius * dolly, phi - rise, theta + turn).add(target);
    camera.lookAt(target);
  }

  /** The fireplace adds a log while the fire can still take it, never on a fire that is out. `add`: false when it cannot fall now. */
  feed(preset: FlamePreset, session: FoyerSession, time: number, add: () => boolean): void {
    if (!this.side || session.lighting.phase !== 'feu') return;
    const clock = session.clock(time);
    if (session.lighting.fireTime(clock) < SETTLED || clock - this.side.fedAt < HEARTHSIDE.feedGap) return;
    if (session.hearthLevel(preset, time) > HEARTHSIDE.feedBelow || !session.canLight(preset, time)) return;
    if (add()) this.side.fedAt = clock;
  }

  /** One step: the pocket that bursts on it, if any. The crack, the jet, the sparks and the light share its place. */
  crack(dt: number, preset: FlamePreset, session: FoyerSession, time: number): SapPop | null {
    if (!preset.burnCurve || session.lighting.phase !== 'feu') return null;
    const clock = session.clock(time);
    const pop = this.sap.step(dt, session.hearthLevel(preset, time), (random) => {
      // A log added a moment ago has nothing hot to give yet. The traces of water follow the order of the logs.
      const landed = session.feed.landings(), own = preset.solids.length;
      const hot = [...preset.solids, ...preset.reserveLogs ?? []].flatMap((solid, log) => (log < own || clock - (landed[log - own] ?? Infinity) > LOG_HEATS ? [{ solid, log }] : []));
      return sapPlace(hot.map(({ solid }) => solid), random, session.lighting.fireTime(clock), (i, p) => session.wetness?.wetness.sample(hot[i].log, p) ?? 0);
    });
    if (pop) this.burst = { pop, at: time };
    return pop;
  }

  /** The short jet of gas of the last pocket. */
  jet(time: number): FlameBrush | null {
    const age = this.burst ? time - this.burst.at : Infinity;
    if (!this.burst || age >= SAP.jet) return null;
    const { point, normal, power } = this.burst.pop, left = 1 - age / SAP.jet;
    return createBrush('seve', {
      kind: 'fuel', shape: 'sphere', a: [point[0] + normal[0] * 0.02, point[1] + normal[1] * 0.02, point[2] + normal[2] * 0.02], radius: 0.014, softness: 0.014,
      fuelRate: 70 * power * left, heat: 1.2, speed: 1.6 * power, velocityResponse: 25 * left, direction: normal, flicker: 0,
    });
  }

  /** Light of the hearth against the ordinary one, just after a crack. */
  flash(time: number): number { return this.burst ? 1 + 0.3 * this.burst.pop.power * Math.exp(-(time - this.burst.at) / SAP.glow) : 1; }
}
