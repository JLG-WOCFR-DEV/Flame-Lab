import { Fn, If, float, mix, smoothstep, vec3 } from 'three/tsl';
import type { TslNode } from './engine/volumeEngineHost';
import { FLAME_BLUE_AGE_END, FLAME_SOOT_AGE_START, FLAME_SOOT_AGE_END } from './flameColorModel';

export function flameGammaGainNode(temperatureLook: TslNode, gamma: TslNode): TslNode {
  // Inline closure, deliberately no setLayout: uniforms must not be captured
  // by a named r185 function. The identity branch also avoids pow(0, 0).
  return Fn(() => {
    const gain = float(1).toVar();
    If(gamma.greaterThan(1), () => { gain.assign(temperatureLook.clamp(0, 1).pow(gamma.sub(1))); });
    return gain;
  })();
}
export function flameYouthNode(age: TslNode): TslNode {
  return float(1).sub(smoothstep(0, FLAME_BLUE_AGE_END, age));
}
export function flameBlueMaskNode(temperatureLook: TslNode, age: TslNode, strength: TslNode): TslNode {
  return flameYouthNode(age).mul(smoothstep(.25, .6, temperatureLook)).mul(strength);
}
export function flameDarkConeGainNode(temperatureLook: TslNode, age: TslNode, strength: TslNode): TslNode {
  const band = smoothstep(.15, .4, temperatureLook).mul(float(1).sub(smoothstep(.5, .8, temperatureLook)));
  return float(1).sub(flameYouthNode(age).mul(band).mul(strength).mul(.4));
}
export function flameSootMaskNode(temperatureLook: TslNode, age: TslNode): TslNode {
  return smoothstep(FLAME_SOOT_AGE_START, FLAME_SOOT_AGE_END, age).mul(float(1).sub(temperatureLook.clamp(0, 1)));
}
export function flameSootAlbedoNode(temperatureLook: TslNode, age: TslNode, strength: TslNode): TslNode {
  return mix(vec3(1), mix(vec3(.55), vec3(.08, .07, .06), flameSootMaskNode(temperatureLook, age)), strength);
}
