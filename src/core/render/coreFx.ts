/**
 * C239 (Rule 6 extraction from FlameCore.ts): pure helpers for visual punch
 * decay and weather-to-fire steam puffs. No GPU ownership, no readback.
 */
import * as THREE from 'three/webgpu';
import { BLAST_LOOK, blastLight, powderHold } from '../fx/pyro.ts';
import type { Weather } from './ambience.ts';
import type { SteamPuff } from '../sim/emitters.ts';

export interface PunchState {
  flash: number;
  shake: number;
  shock: number;
  powder: number;
  blast: number;
  thrown: number;
}

export interface PunchTargets {
  flashGain: { value: number };
  powderAmount: { value: number };
  blast: { level: number; edge: number };
}

export function advancePunchState(
  punch: PunchState,
  hiss: number,
  dt: number,
  volume: PunchTargets,
  fireField: { color: THREE.Color } | null,
  powderTint: THREE.Color,
  shockRing: THREE.Mesh,
  worldHeight: number,
  hasBlast: boolean,
): number {
  punch.flash *= Math.exp(-dt / 0.22);
  punch.shake *= Math.exp(-dt / 0.12);
  punch.powder *= Math.exp(-dt / 2.4);
  punch.blast *= Math.exp(-dt / BLAST_LOOK.seconds);
  punch.thrown *= Math.exp(-dt / 1.6);
  if (punch.blast < 1e-3) punch.blast = 0;
  if (punch.thrown < 1e-3) punch.thrown = 0;
  const nextHiss = hiss > 1e-3 ? hiss * Math.exp(-dt / 0.25) : 0;
  if (punch.flash < 1e-3) punch.flash = 0;
  if (punch.shake < 1e-3) punch.shake = 0;
  if (punch.powder < 1e-3) punch.powder = 0;
  volume.flashGain.value = punch.flash;
  volume.powderAmount.value = powderHold(punch.powder);
  volume.blast.level = Math.max(punch.blast, 0.7 * Math.max(0, punch.powder * 4 - 3));
  volume.blast.edge = punch.thrown;
  if (fireField) {
    const amount = volume.powderAmount.value;
    const soft = blastLight(punch.blast, punch.shock);
    fireField.color.setRGB(
      soft * (1 + (powderTint.r - 1) * amount),
      soft * (1 + (powderTint.g - 1) * amount),
      soft * (1 + (powderTint.b - 1) * amount),
    );
  }
  if (punch.shock < 1 && hasBlast) {
    punch.shock = Math.min(1, punch.shock + dt / 0.4);
    shockRing.visible = false;
  } else if (punch.shock < 1) {
    punch.shock = Math.min(1, punch.shock + dt / 0.4);
    shockRing.visible = true;
    shockRing.scale.setScalar(worldHeight * (0.05 + 0.75 * punch.shock));
    (shockRing.material as THREE.MeshBasicNodeMaterial).opacity = 0.35 * (1 - punch.shock) ** 2;
  } else {
    shockRing.visible = false;
  }
  return nextHiss;
}

export interface WeatherSteamState {
  clock: number;
  count: number;
  puffs: SteamPuff[];
}

export function advanceWeatherSteam(
  weather: Weather | null,
  weatherSteam: { update(puffs: readonly SteamPuff[], time: number, fire?: number): void } | undefined,
  state: WeatherSteamState,
  dt: number,
  time: number,
  wind: readonly [number, number, number] | null,
  fireCenter: readonly [number, number, number],
  worldHeight: number,
  activityFire: number,
  fireColor: THREE.Color,
): void {
  if (weather) {
    weather.time.value = time;
    if (wind) weather.setWind(wind);
    // Read by the rain, and by the far trees of the clearing (C241).
    weather.fire.value.set(fireCenter[0], fireCenter[1] + worldHeight * 0.15, fireCenter[2], Math.min(1.5, activityFire));
    weather.fireColor.value.copy(fireColor);
  }
  if (!weather || weather.id === 'aucune') {
    weatherSteam?.update([], time);
    return;
  }
  const [fx, fy, fz] = fireCenter;
  const fire = Math.min(1.5, activityFire);
  state.clock += dt;
  const every = weather.id === 'pluie' ? 0.12 : 0.3;
  if (fire > 0.2 && state.clock >= every) {
    state.clock = 0;
    const k = state.count++;
    const angle = k * 2.39996;
    const radius = worldHeight * 0.08 * ((k * 0.618) % 1);
    state.puffs[k % 16] = {
      x: fx + Math.cos(angle) * radius,
      y: fy + worldHeight * (0.1 + 0.15 * ((k * 0.37) % 1)),
      z: fz + Math.sin(angle) * radius,
      born: time,
      height: worldHeight * 0.25,
      phase: k * 2.39996,
    };
  }
  weatherSteam?.update(state.puffs, time, fire);
}
