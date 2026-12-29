/**
 * C187: the surface of a burning log. Everything that changes comes from its
 * own wood field (solidFuel.ts) and its water trace (woodWetness.ts), read in
 * the fragment: no CPU work per frame, no light added to the scene.
 *
 * States, several at once on one log:
 *   dry bark, sawn ends with off-centre rings and splits → browned by the heat
 *   → black charcoal broken in plates → pale ash on the spent plates that face
 *   up. The glow lives at the bottom of the cracks, only where the wood is
 *   both charred and hot; the plates stay dark. Ash is a colour, never a light.
 *
 * The pattern is baked (barkTexture.ts) and anchored to the log: u around it,
 * v along its grain. Its gradients are analytic, so the seam of the angle does
 * not show, and its mipmaps keep the distance quiet.
 */
import * as THREE from 'three/webgpu';
import {
  atan, attribute, cameraPosition, cross, dFdx, dFdy, faceDirection, float, floor, fwidth, ivec3, mix, modelWorldMatrix, normalViewGeometry, normalWorldGeometry,
  positionGeometry, positionView, positionWorld, select, sin, smoothstep, texture, texture3D, uniform, varying, vec2, vec3, vec4, cameraViewMatrix,
} from 'three/tsl';
import type { LogFrame } from '../sim/woodWetness.ts';
import type { WoodScans } from './forestPack.ts';

// @types/three types TSL chains loosely; the solver uses the same alias.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Thresholds (θ and char are 0…1), sizes (m) and linear colours of the look. */
export const LOG_LOOK = {
  /** Length of log covered by one tile of the pattern. */
  tile: 0.36,
  /** Relief of the bark and of the charcoal plates. */
  barkDepth: 0.0042, charDepth: 0.0026,
  scorch: [0.1, 0.4], black: [0.15, 0.7], reserve: [0.2, 0.75],
  bark: [0.105, 0.066, 0.043], furrow: [0.02, 0.012, 0.008], moss: [0.13, 0.1, 0.075],
  sap: [0.4, 0.25, 0.13], heart: [0.23, 0.115, 0.05],
  /** C242: what the scans become as firewood: brown, dull. */
  scan: [0.34, 0.25, 0.18], sawn: [0.62, 0.5, 0.38],
  browned: [0.1, 0.043, 0.018], charcoal: [0.034, 0.032, 0.032], soot: [0.006, 0.0055, 0.0055], ash: [0.34, 0.325, 0.305],
} as const;

/**
 * C242: the scanned wood of the logs. The materials are built with the scene, before the files are there: they read
 * two blank texels, then the scans take their place under a short fade. Without them the drawn bark (C187) stays.
 */
export class WoodSkin {
  /** One blank each: three gives one binding to two nodes that start from the same texture. */
  private readonly blanks = [0, 1].map(() => {
    const blank = new THREE.DataTexture(new Uint8Array([90, 74, 60, 128]), 1, 1);
    blank.colorSpace = THREE.SRGBColorSpace;
    // The sampler is made with the material: the blank already asks for what the scan will need.
    blank.wrapS = blank.wrapT = THREE.RepeatWrapping;
    blank.magFilter = THREE.LinearFilter;
    blank.minFilter = THREE.LinearMipmapLinearFilter;
    blank.anisotropy = 8;
    blank.needsUpdate = true;
    return blank;
  });
  readonly bark: Node;
  readonly end: Node;
  /** 0 the drawn bark, 1 the scans. */
  readonly here = uniform(0);
  private gone = false;

  constructor(scans: () => Promise<WoodScans>) {
    this.bark = texture(this.blanks[0]);
    this.end = texture(this.blanks[1]);
    scans().then((wood) => {
      if (this.gone) return;
      this.bark.value = wood.bark;
      this.end.value = wood.end;
      this.here.value = 1;
    }, () => undefined);
  }

  dispose(): void { this.gone = true; for (const blank of this.blanks) blank.dispose(); }
}

export interface LogSurfaceInput {
  readonly noise: THREE.Data3DTexture;
  /** Baked tile (barkTexture.ts), borrowed. */
  readonly bark: THREE.Texture;
  /** C242: scanned bark and sawn ends, when this wood has them. */
  readonly skin?: WoodSkin;
  readonly cellSize: number;
  readonly min: THREE.Vector3;
  readonly wood: { readonly texture: THREE.Texture; readonly offset: readonly number[]; readonly dims: readonly number[] };
  readonly woodLoad: Node;
  readonly time: Node;
  /** Frame of the log; null (C203): read from the geometry, so that every log of a cabin shares one material (cabinLook.ts). */
  readonly frame: LogFrame | null;
  /** Wetness 0…1 at a rest position (woodWetnessNode.ts), or none. */
  readonly wetness?: (rest: Node) => Node;
  /** Heat 0…1 of the coal bed under a world position (render/emberBed.ts), or none. */
  readonly bed?: (p: Node) => Node;
  /** Index of the log: its offset in the tile, the centre and the splits of its sawn ends. Without a frame, only the splits. */
  readonly seed: number;
  /** C203: wood at or below this share of its load is gone: the log is cut there, with a ragged edge. Absent: never cut. */
  readonly erosion?: Node;
  /** C209: a log that moves away from where its wood is read (rubbleLook.ts). */
  readonly moved?: {
    /** World normal once moved (varying), and share of the frozen heat still there, 0…1. */
    readonly normal: Node; readonly heat: Node;
    /** Heat of a fresh break, 0…1: 0 on the bark and on the sawn ends. */
    readonly fresh: Node;
  };
}

const color3 = (c: readonly number[]): Node => vec3(c[0], c[1], c[2]);

/** C203: writes the frame of a log on every vertex of its geometry (read by `logAttributes`). */
export function setLogAttributes(geometry: THREE.BufferGeometry, frame: LogFrame, seed: number): void {
  const count = geometry.getAttribute('position').count;
  const fill = (name: string, values: readonly number[]) => {
    const data = new Float32Array(count * values.length);
    for (let i = 0; i < count; i += 1) data.set(values, i * values.length);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, values.length));
  };
  fill('logMid', [...frame.mid, frame.radius]);
  fill('logAxis', [...frame.axis, hash(seed)]);
  fill('logSide', [...frame.e1, hash(seed + 7)]);
}

function logAttributes() {
  const mid: Node = varying(attribute('logMid', 'vec4')), axis: Node = varying(attribute('logAxis', 'vec4')), side: Node = varying(attribute('logSide', 'vec4'));
  return { mid: mid.xyz, axis: axis.xyz, e1: side.xyz, e2: cross(axis.xyz, side.xyz), radius: mid.w, place: vec2(axis.w, side.w), heart: vec2(axis.w, side.w).sub(0.5) };
}
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export function createLogSurfaceMaterial(input: LogSurfaceInput): THREE.MeshStandardNodeMaterial {
  const { noise, bark, skin, cellSize: h, min, wood, frame, seed } = input;
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  if (skin) {
    // C242: no trunk is a cylinder. The C55 model stands along y: it bends a little, swells and thins, a few millimetres.
    const g: Node = positionGeometry, turned = atan(g.z, g.x), k = hash(seed + 41) * 6.28;
    const swell = sin(g.y.mul(3.1).add(k)).mul(0.03).add(sin(turned.mul(2).add(g.y.mul(1.7)).add(k)).mul(0.035)).add(sin(turned.mul(3).sub(g.y.mul(4.3)).add(k * 2)).mul(0.022));
    const bend = sin(g.y.mul(1.9).add(k)).mul(0.055);
    material.positionNode = vec3(g.x.mul(swell.add(1)).add(bend.mul(Math.cos(k))), g.y, g.z.mul(swell.add(1)).add(bend.mul(Math.sin(k))));
  }
  const rest: Node = varying(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz);
  const normal: Node = normalWorldGeometry;

  // The wood field between cells, over the wood cells only (C171.2), at two depths.
  const last = vec3(wood.dims[0] - 1, wood.dims[1] - 1, wood.dims[2] - 1);
  const fieldAt = (depth: number): Node => {
    const u = rest.sub(normal.mul(h * depth)).sub(vec3(min.x, min.y, min.z)).div(h).sub(vec3(wood.offset[0], wood.offset[1], wood.offset[2])).sub(0.5);
    const base = floor(u), f = u.sub(base);
    let sum: Node = vec4(0), weight: Node = float(0);
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) {
      const v: Node = (texture3D(wood.texture) as Node).load(ivec3(base.add(vec3(dx, dy, dz)).clamp(vec3(0), last))).level(float(0));
      const w = (dx ? f.x : f.x.oneMinus()).mul(dy ? f.y : f.y.oneMinus()).mul(dz ? f.z : f.z.oneMinus())
        .mul(select(v.x.add(v.w).greaterThan(1e-6), float(1), float(0)));
      sum = sum.add(v.mul(w)); weight = weight.add(w);
    }
    return vec4(sum.div(weight.max(1e-4))).toVar();
  };
  const outer = fieldAt(0.6), inner = fieldAt(1.6);
  const theta = outer.y.max(inner.y), char = outer.w.max(inner.w), release = outer.z.max(inner.z);
  const spent = float(1).sub(outer.x.add(inner.x).mul(0.5).div(input.woodLoad.max(1e-6)).clamp(0, 1));

  // The log's own frame: x along the grain, (c1, c2) across it.
  const own = frame ? { mid: color3(frame.mid), axis: color3(frame.axis), e1: color3(frame.e1), e2: color3(frame.e2), radius: float(frame.radius),
    place: vec2(hash(seed), hash(seed + 7)), heart: vec2(hash(seed + 1) - 0.5, hash(seed + 2) - 0.5) } : logAttributes();
  const d = rest.sub(own.mid);
  const x = d.dot(own.axis), c: Node = vec2(d.dot(own.e1), d.dot(own.e2)).toVar();
  const cap = smoothstep(0.55, 0.75, normal.dot(own.axis).abs()).toVar();
  const around = atan(c.y, c.x).div(2 * Math.PI), rho2 = c.dot(c).max(1e-8);
  const turn = (dc: Node) => c.x.mul(dc.y).sub(c.y.mul(dc.x)).div(rho2).div(2 * Math.PI);
  const cx: Node = dFdx(c), cy: Node = dFdy(c), onEnd = cap.greaterThan(0.5);
  const uv = select(onEnd, c.div(LOG_LOOK.tile), vec2(around, x.div(LOG_LOOK.tile))).add(own.place).toVar();
  const dx = select(onEnd, cx.div(LOG_LOOK.tile), vec2(turn(cx), dFdx(x).div(LOG_LOOK.tile))).toVar();
  const dy = select(onEnd, cy.div(LOG_LOOK.tile), vec2(turn(cy), dFdy(x).div(LOG_LOOK.tile))).toVar();
  const read = (at: Node): Node => (texture(bark, at) as Node).grad(dx, dy);
  const tile = read(uv).toVar();

  const noiseAt = (p: Node, scale: number): Node => (texture3D(noise, p.mul(scale), 0) as Node).x;
  const cloud = noiseAt(rest, 2.3).toVar();

  // Sawn end: rings around an off-centre heart, two or three splits from it.
  const q0 = c.div(own.radius).toVar(), q = q0.sub(own.heart.mul(0.5));
  const wobble = noiseAt(rest, 5).sub(0.5);
  const dist = q.length().mul(float(1).add(wobble.mul(0.5))).toVar();
  const phase = dist.mul(8.5).add(noiseAt(rest, 11).mul(0.8));
  const rings = sin(phase.mul(2 * Math.PI)).mul(0.5).add(0.5).mul(smoothstep(0.6, 0.15, fwidth(phase)));
  let split: Node = float(0);
  for (let k = 0; k < 3; k += 1) {
    const angle = (hash(seed + 11 + k) * 0.7 + k) / 3 * 2 * Math.PI, reach = 0.55 + 0.6 * hash(seed + 23 + k);
    const along = q.x.mul(Math.cos(angle)).add(q.y.mul(Math.sin(angle)));
    const off = q.y.mul(Math.cos(angle)).sub(q.x.mul(Math.sin(angle))).add(wobble.mul(0.12)).abs();
    const width = smoothstep(-0.05, 0.12, along).mul(smoothstep(reach, reach * 0.5, along)).mul(0.055);
    split = split.max(smoothstep(width, width.mul(0.35), off).mul(smoothstep(0.002, 0.01, width)));
  }
  const drawnEnd = mix(mix(color3(LOG_LOOK.heart), color3(LOG_LOOK.sap), smoothstep(0.25, 0.75, dist)), color3(LOG_LOOK.heart).mul(0.75), rings.mul(0.55))
    .mul(tile.a.mul(0.5).add(0.72)).mul(split.mul(0.92).oneMinus()).mul(smoothstep(1.35, 1, dist).mul(0.5).add(0.5));

  // Bark, then what the fire makes of it.
  // C242: one of the two photographed ends, turned; its bark meets the bark of the log at the rim.
  const read2 = skin ? (() => {
    const turned = hash(seed + 31) * 2 * Math.PI, side = vec2(q0.x.mul(Math.cos(turned)).sub(q0.y.mul(Math.sin(turned))), q0.x.mul(Math.sin(turned)).add(q0.y.mul(Math.cos(turned))));
    const half = select(normal.dot(own.axis).greaterThan(0).equal(hash(seed + 5) > 0.5), float(0.25), float(0.75));
    return (skin.end.sample(vec2(side.x.mul(0.2425).add(half), side.y.mul(0.485).add(0.5))) as Node).rgb;
  })() : null;
  const sawn = skin ? mix(drawnEnd, read2!.mul(color3(LOG_LOOK.sawn)), skin.here) : drawnEnd;
  const scan: Node = skin ? (skin.bark.sample(uv).grad(dx, dy) as Node).toVar() : null;
  const drawnBark = mix(color3(LOG_LOOK.furrow), mix(color3(LOG_LOOK.bark), color3(LOG_LOOK.moss), smoothstep(0.5, 0.7, cloud)), smoothstep(0.08, 0.75, tile.r))
    .mul(tile.a.mul(0.7).add(0.62));
  const barkColor = skin ? mix(drawnBark, scan.rgb.mul(color3(LOG_LOOK.scan)), skin.here) : drawnBark;
  const raw = mix(barkColor, sawn, cap);
  const scorch = smoothstep(LOG_LOOK.scorch[0], LOG_LOOK.scorch[1], theta).max(smoothstep(0, 0.15, char));
  // Plates turn black one after the other, not along one front.
  const blackAt = char.add(tile.b.sub(0.5).mul(0.22)).add(cloud.sub(0.5).mul(0.3));
  const black = smoothstep(LOG_LOOK.black[0], LOG_LOOK.black[1], blackAt).mul(smoothstep(0.02, 0.12, char)).toVar();
  if (skin) split = split.mul(skin.here.oneMinus());
  const crack = smoothstep(0.75, 0.25, tile.g).max(split.mul(cap)).toVar();
  const charcoal = mix(color3(LOG_LOOK.charcoal).mul(tile.b.mul(0.7).add(0.65)), color3(LOG_LOOK.soot), crack);
  // Ash settles on the plates that gave their wood, more on those facing up, never in the cracks.
  const up = smoothstep(-0.35, 0.85, normal.y);
  const dust = tile.a.mul(0.6).add(tile.b.mul(0.4)).add(cloud.sub(0.5).mul(0.6));
  const ash = smoothstep(0.35, 0.95, spent.add(dust.sub(0.5).mul(0.9)).add(up.mul(0.25)).sub(0.12)).mul(smoothstep(0.35, 0.8, char))
    .mul(crack.oneMinus()).mul(up.mul(0.75).add(0.25)).toVar();
  const surface = mix(mix(mix(raw, color3(LOG_LOOK.browned).mul(tile.a.add(0.5)), scorch.mul(0.8)), charcoal, black), color3(LOG_LOOK.ash).mul(dust.mul(0.6).add(0.55)), ash.mul(0.85));

  // Relief: bark, then plates, from two more reads of the tile (Mikkelsen's bump).
  const heightOf = (t: Node, s: Node) => mix((skin ? mix(t.r, s.a.mul(1.5), skin.here) : t.r).mul(LOG_LOOK.barkDepth).mul(cap.oneMinus()), t.g.mul(LOG_LOOK.charDepth), black);
  const scanAt = (at: Node): Node => (skin ? skin.bark.sample(at).grad(dx, dy) : null);
  const h0 = heightOf(tile, scan), hx = heightOf(read(uv.add(dx)), scanAt(uv.add(dx))).sub(h0), hy = heightOf(read(uv.add(dy)), scanAt(uv.add(dy))).sub(h0);
  const n: Node = input.moved ? cameraViewMatrix.mul(vec4(input.moved.normal, 0)).xyz.normalize().toVar() : normalViewGeometry, sx = dFdx(positionView), sy = dFdy(positionView);
  const rx = cross(sy, n), ry = cross(n, sx), det = sx.dot(rx).mul(faceDirection);
  const slope = det.sign().mul(rx.mul(hx).add(ry.mul(hy)));
  material.normalNode = det.abs().mul(n).sub(slope).normalize();

  // Glow: the flames (release) and the reserve (hot char) at the bottom of the cracks.
  const flaming = smoothstep(0.0005, 0.012, release).mul(smoothstep(0.05, 0.5, char));
  const reserve = smoothstep(LOG_LOOK.reserve[0], LOG_LOOK.reserve[1], theta).mul(smoothstep(0.3, 0.8, char));
  let heat: Node = flaming.mul(0.8).max(reserve);
  // Above hot coals charred wood keeps its embers (drawing only: the field is not fed).
  if (input.bed) heat = heat.max(input.bed(positionWorld).pow(0.7).mul(positionWorld.y.max(0).mul(-3.2).exp()).mul(smoothstep(0.3, 0.75, char)).mul(1.15).min(0.85));
  if (input.moved) heat = heat.mul(input.moved.heat);
  // Embers breathe slowly and by zones; whole areas stay black.
  const breath = noiseAt(rest.add(vec3(0, input.time.mul(-0.012), input.time.mul(0.007))), 4.5);
  const zone = smoothstep(0.38, 0.62, cloud.mul(0.55).add(breath.mul(0.45)).add(tile.b.sub(0.5).mul(0.12)));
  const hot = heat.mul(zone.mul(0.85).add(0.15)).toVar();
  // A deep crack glows first; the finer ones only light up on the hottest wood.
  const depth = tile.g.oneMinus().max(split.mul(cap)).toVar();
  const from = mix(float(0.8), float(0.3), hot);
  const line = smoothstep(from, from.add(0.42), depth).mul(hot).toVar();
  // The lips of the hot cracks redden; the ash and the soot around them take that light.
  const halo = smoothstep(0.05, 0.75, depth).mul(hot).mul(hot).mul(0.09).add(hot.mul(hot).mul(tile.b.mul(tile.b)).mul(0.035));
  const strength = line.mul(1.2).add(halo);
  const tint = mix(mix(vec3(1, 0.045, 0.006), vec3(1, 0.15, 0.018), smoothstep(0.08, 0.5, line)), vec3(1, 0.29, 0.05), smoothstep(0.55, 1, line));

  let shade: Node = surface, rough: Node = mix(float(0.93), float(0.82), black.mul(ash.oneMinus()));
  let glow: Node = tint.mul(strength);
  if (input.moved) {
    // A log that has just broken shows its red heart, splinter by splinter; it goes dark as it cools.
    const heart = input.moved.fresh.mul(smoothstep(0.2, 0.7, char)).mul(smoothstep(0.35, 0.8, tile.b.mul(0.5).add(wobble.add(0.5).mul(0.7)))).toVar();
    glow = glow.add(mix(vec3(1, 0.05, 0.006), vec3(1, 0.22, 0.03), heart).mul(heart).mul(0.75));
  }
  if (input.bed) {
    // The coals light the faces turned to them; the light dies out within a hand's breadth.
    const down = smoothstep(0.45, -0.9, normal.y), near = positionWorld.y.max(0).mul(-9).exp();
    glow = glow.add(surface.add(0.012).mul(vec3(1, 0.19, 0.045)).mul(input.bed(positionWorld.add(normal.mul(vec3(0.05, 0, 0.05)))).pow(0.8)).mul(down).mul(near).mul(3.2));
  }
  if (input.wetness) {
    // C171.3b: darker, a tidemark where the water stops, a cool sheen at grazing angles; no glow left.
    const wet = input.wetness(rest).toVar();
    const rim = smoothstep(0.08, 0.3, wet).mul(smoothstep(0.45, 0.8, wet).oneMinus());
    shade = shade.mul(wet.mul(0.5).oneMinus().sub(rim.mul(0.3)));
    rough = mix(rough, float(0.3), wet);
    const facing = normal.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1);
    glow = glow.mul(wet.oneMinus()).add(vec3(0.42, 0.5, 0.6).mul(wet.mul(facing.oneMinus().pow(3).mul(0.14).add(0.02))));
  }
  material.colorNode = shade;
  material.roughnessNode = rough;
  material.emissiveNode = glow;
  if (input.erosion) {
    // C203: what has burnt away is cut out; the edge follows the plates of the charcoal, not the cells of the grid.
    const left = outer.x.max(inner.x).div(input.woodLoad.max(1e-6)), ragged = input.erosion.add(tile.b.mul(0.1)).add(cloud.sub(0.4).max(0).mul(0.12));
    material.opacityNode = select(left.greaterThan(ragged).or(char.lessThan(0.5)), float(1), float(0));
    material.alphaTest = 0.5;
  }
  return material;
}
