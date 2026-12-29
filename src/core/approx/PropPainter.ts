/**
 * C218: everything the approximate engine draws behind the fire: the ground it lights, logs, planks, stones,
 * coals and the candle. Sprites are prepared once per recipe; a frame only projects, sorts and lays them.
 */
import * as THREE from 'three/webgpu';
import type { FlamePreset } from '../presets.ts';
import type { coalLayout } from '../render/coalBed.ts';
import type { WetFuel } from '../sim/emitters.ts';
import type { FlameField } from './flameField.ts';
import type { WoodBurnState } from './woodBurn.ts';
import { ashSprite, barkSprite, charSprite, drawAlong, endSprite, glowSprite, haloSprite, rgbOf } from './propSprites.ts';

type Coals = ReturnType<typeof coalLayout>;
type Rgb = readonly [number, number, number];
/** Corners of a box face, as signs on x, y, z, and its outward normal. */
const FACES: readonly { readonly n: Rgb; readonly c: readonly Rgb[] }[] = [
  { n: [1, 0, 0], c: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]] },
  { n: [0, 1, 0], c: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], c: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]] },
];
const FIRELIGHT: Rgb = [1.5, 0.78, 0.34];
const SHADES = 96;

interface Skin { readonly bark: HTMLCanvasElement; readonly lit: HTMLCanvasElement; readonly end: HTMLCanvasElement; readonly rim: string; readonly rimLit: string; readonly faces: readonly string[] }

const hex = (c: readonly number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export class PropPainter {
  private readonly skins = new Map<string, Skin>();
  private readonly glow = glowSprite();
  private readonly charBark = charSprite();
  private readonly ash = ashSprite();
  private readonly halo = haloSprite(255, 122, 40);
  private readonly shadow = haloSprite(0, 0, 0);
  private readonly order: Int32Array;
  private readonly depth: Float64Array;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly clip = new Float64Array(8 * 3);
  private readonly quad = new Float64Array(4 * 3);
  private readonly polyVerts = new Float64Array(8 * 3);
  private readonly coalOrder: Int32Array;
  private readonly coalDepth: Float64Array;

  private readonly preset: FlamePreset;

  constructor(preset: FlamePreset) {
    this.preset = preset;
    this.order = new Int32Array(preset.props.length);
    this.depth = new Float64Array(preset.props.length);
    this.coalOrder = new Int32Array(1024); this.coalDepth = new Float64Array(1024);
    for (const prop of preset.props) if (!this.skins.has(prop.color)) {
      const base = rgbOf(prop.color), warm = base.map((v, i) => Math.min(255, v * FIRELIGHT[i])), wood = base[0] > base[2] * 1.25;
      this.skins.set(prop.color, {
        bark: barkSprite(prop.color, wood), lit: barkSprite(hex(warm), wood), end: wood ? endSprite(prop.color) : barkSprite(prop.color, false),
        rim: hex(base.map((v) => v * 0.6)), rimLit: hex(warm.map((v) => v * 0.6)),
        // Shades of a face, night first, then the light of the fire.
        faces: Array.from({ length: SHADES }, (_, i) => hex(base.map((v, c) => v * (0.3 + 1.5 * i / SHADES * FIRELIGHT[c])))),
      });
    }
  }

  paint(
    ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focal: number,
    fire: readonly [number, number, number], power: number, coals: Coals, wet: WetFuel | undefined, time: number,
    field: FlameField | null = null, woodBurn: WoodBurnState | null = null, clearBackground = false,
  ): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (clearBackground) { ctx.fillStyle = '#0b0b0e'; ctx.fillRect(0, 0, w, h); }
    camera.getWorldDirection(this.look);
    const size = this.preset.worldHeight;
    if (!this.preset.candle) this.ground(ctx, camera, w, h, focal, fire, power, size);
    if (coals.length > 0) this.coals(ctx, camera, w, h, focal, coals, wet, time);
    if (this.preset.candle) { this.candle(ctx, camera, w, h, focal, this.preset.candle, power, field); return; }

    const props = this.preset.props, e = camera.matrixWorldInverse.elements;
    for (let i = 0; i < props.length; i += 1) {
      const { a, b, shape } = props[i].solid;
      const x = shape === 'capsule' ? (a[0] + b[0]) / 2 : a[0], y = shape === 'capsule' ? (a[1] + b[1]) / 2 : a[1], z = shape === 'capsule' ? (a[2] + b[2]) / 2 : a[2];
      // Walls and floors first, whatever their centre: things stand in front of them.
      const large = shape === 'box' && Math.max(b[0], b[1], b[2]) > size * 0.28 ? 1e3 : 0;
      this.insert(this.order, this.depth, i, i, large - (e[2] * x + e[6] * y + e[10] * z + e[14]));
    }
    for (let k = 0; k < props.length; k += 1) {
      const propIndex = this.order[k];
      const prop = props[propIndex], { solid } = prop, skin = this.skins.get(prop.color)!;
      if (solid.shape === 'box') this.box(ctx, camera, w, h, solid.a, solid.b, skin, fire, power, size, field);
      else if (solid.shape === 'capsule') {
        const soaked = this.soaked(propIndex, wet);
        this.log(ctx, camera, w, h, focal, solid.a, solid.b, solid.radius, skin, fire, power, size, (prop.emissiveHeat ?? 0) > 0 && !soaked, soaked, propIndex, field, woodBurn, time);
      }
    }
  }

  /** Farthest first. */
  private insert(order: Int32Array, depth: Float64Array, count: number, index: number, d: number): void {
    let j = count - 1;
    while (j >= 0 && depth[j] < d) { order[j + 1] = order[j]; depth[j + 1] = depth[j]; j -= 1; }
    order[j + 1] = index; depth[j + 1] = d;
  }

  private soaked(index: number, wet: WetFuel | undefined): boolean {
    const brush = this.preset.brushes[index];
    return Boolean(wet && brush && !wet.effective(brush).enabled);
  }

  /** The fire on the floor: a flat ellipse, seen at the slant of the camera. */
  private ground(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focal: number, fire: readonly number[], power: number, size: number): void {
    const at = this.a.set(fire[0], 0, fire[2]), depth = -this.b.copy(at).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= camera.near) return;
    at.project(camera);
    // A fire high above the floor lights it less.
    const high = fire[1] / (size * 0.42); power /= 1 + high * high * high;
    const rx = Math.min(w * 1.2, size * 0.62 * focal / depth), ry = rx * Math.max(0.14, Math.abs(this.look.y));
    const x = (at.x + 1) * w / 2, y = (1 - at.y) * h / 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, 0.04 + 0.2 * power); ctx.drawImage(this.halo, x - rx, y - ry, rx * 2, ry * 2);
    ctx.globalAlpha = Math.min(1, 0.02 + 0.12 * power); ctx.drawImage(this.halo, x - rx * 0.45, y - ry * 0.45, rx * 0.9, ry * 0.9);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  /** Light of the fire on a point, 0..1. */
  private lightAt(fire: readonly number[], x: number, y: number, z: number, power: number, size: number): number {
    const dx = fire[0] - x, dy = fire[1] - y, dz = fire[2] - z, r = size * 0.24;
    return power / (1 + (dx * dx + dy * dy + dz * dz) / (r * r));
  }

  private log(
    ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focal: number,
    p: readonly number[], q: readonly number[], radius: number, skin: Skin, fire: readonly number[], power: number, size: number, burning: boolean,
    soaked: boolean, propIndex: number, field: FlameField | null, woodBurn: WoodBurnState | null, time: number,
  ): void {
    const fuel = woodBurn ? woodBurn.fuel[propIndex] : -1;
    const isWood = fuel >= 0;
    const char = isWood ? woodBurn!.char[propIndex] : 0;
    const ember = isWood ? woodBurn!.ember[propIndex] : (burning ? 1 : 0);
    const wetness = isWood ? woodBurn!.wet[propIndex] : 0;
    const rVis = isWood ? radius * (0.76 + 0.24 * fuel) : radius;

    const long = Math.max(1e-6, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])), cap = rVis * 0.7 / long;
    const a = this.a.set(p[0] - (q[0] - p[0]) * cap, p[1] - (q[1] - p[1]) * cap, p[2] - (q[2] - p[2]) * cap);
    const b = this.b.set(q[0] + (q[0] - p[0]) * cap, q[1] + (q[1] - p[1]) * cap, q[2] + (q[2] - p[2]) * cap);
    const t = Math.max(0, Math.min(1, ((fire[0] - a.x) * (b.x - a.x) + (fire[1] - a.y) * (b.y - a.y) + (fire[2] - a.z) * (b.z - a.z)) / a.distanceToSquared(b)));
    const lit = this.lightAt(fire, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, power, size);
    const e = camera.matrixWorldInverse.elements;
    let da = -(e[2] * a.x + e[6] * a.y + e[10] * a.z + e[14]), db = -(e[2] * b.x + e[6] * b.y + e[10] * b.z + e[14]);
    if (da <= camera.near && db <= camera.near) return;
    // A pipe that runs over the head of the visitor is cut in front of the eye.
    const eye = Math.max(camera.near, rVis);
    if (da < eye && db > eye) { a.lerp(b, (eye - da) / (db - da)); da = eye; } else if (db < eye && da > eye) { b.lerp(a, (eye - db) / (da - db)); db = eye; }
    // How much of the sawn face is seen: the axis against the line of sight.
    const axisX = (b.x - a.x), axisY = (b.y - a.y), axisZ = (b.z - a.z), length = a.distanceTo(b);
    const near = da < db ? a : b;
    const c = camera.position, sight = near.distanceTo(c), facing = Math.abs((axisX * (c.x - near.x) + axisY * (c.y - near.y) + axisZ * (c.z - near.z)) / (length * sight));
    const nearDepth = Math.min(da, db), wide = Math.max(2, rVis * 2 * focal / ((da + db) / 2)), face = Math.max(2, rVis * 2 * focal / nearDepth);
    const onGround = Math.min(p[1], q[1]) < radius * 1.6;
    a.project(camera); b.project(camera);
    const x1 = (a.x + 1) * w / 2, y1 = (1 - a.y) * h / 2, x2 = (b.x + 1) * w / 2, y2 = (1 - b.y) * h / 2;
    if (field) field.occludeCapsule(x1, y1, da, wide * 0.46, x2, y2, db, wide * 0.46, rVis);
    if (onGround) { ctx.globalAlpha = 0.6; drawAlong(ctx, this.shadow, x1 - (x2 - x1) * 0.06, y1 + wide * 0.42, x2 + (x2 - x1) * 0.06, y2 + wide * 0.42, wide * 0.9); ctx.globalAlpha = 1; }
    const angle = Math.atan2(y2 - y1, x2 - x1), cos = Math.cos(angle), sin = Math.sin(angle);
    if (facing > 0.06) {
      // The hidden end keeps its round.
      ctx.setTransform(cos * facing, sin * facing, -sin, cos, da < db ? x2 : x1, da < db ? y2 : y1);
      ctx.fillStyle = skin.rim; ctx.beginPath(); ctx.arc(0, 0, wide * 0.49, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, lit * 1.1 * (1 - char * 0.55)); ctx.fillStyle = skin.rimLit; ctx.fill();
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    drawAlong(ctx, skin.bark, x1, y1, x2, y2, wide);
    if (char > 0.01) {
      ctx.globalAlpha = Math.min(0.88, char * 0.85);
      drawAlong(ctx, this.charBark, x1, y1, x2, y2, wide);
      ctx.globalAlpha = 1;
    }
    if (char > 0.4) {
      ctx.globalAlpha = Math.max(0, (char - 0.4) / 0.6) * 0.42 * (1 - wetness * 0.6);
      drawAlong(ctx, this.ash, x1, y1, x2, y2, wide);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, lit * 1.1 * (1 - char * 0.55)); drawAlong(ctx, skin.lit, x1, y1, x2, y2, wide);
    const drawGlow = isWood ? (ember > 0.04 && !soaked) : burning;
    if (drawGlow) {
      const pulse = 0.88 + 0.12 * Math.sin(time * 2.4 + propIndex * 1.7);
      const glowAlpha = isWood
        ? Math.min(1, ember * (0.45 + 0.55 * power) * pulse * (1 - wetness * 0.85))
        : Math.min(1, 0.35 + power * 0.65);
      if (glowAlpha > 0.02) { ctx.globalAlpha = glowAlpha; drawAlong(ctx, this.glow, x1, y1, x2, y2, wide); }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (facing < 0.06) return;
    const nx = da < db ? x1 : x2, ny = da < db ? y1 : y2;
    ctx.setTransform(cos * facing, sin * facing, -sin, cos, nx, ny);
    ctx.fillStyle = '#120c08'; ctx.beginPath(); ctx.arc(0, 0, face * 0.49, 0, Math.PI * 2); ctx.fill();
    const endShade = char < 0.45 ? 1 : Math.max(0.45, 1 - (char - 0.45) * 0.72);
    ctx.globalAlpha = Math.min(1, (0.34 + lit * 1.1) * endShade); ctx.drawImage(skin.end, -face / 2, -face / 2, face, face); ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** Visible faces of a box, cut at the eye so that a corridor stays a corridor. */
  private box(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, a: readonly number[], b: readonly number[], skin: Skin, fire: readonly number[], power: number, size: number, field: FlameField | null): void {
    const eye = camera.position, e = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements, { quad, clip, polyVerts } = this, near = camera.near;
    const occlude = field !== null && a[1] + b[1] > size * 0.03;
    for (const face of FACES) {
      const mx = a[0] + face.n[0] * b[0], my = a[1] + face.n[1] * b[1], mz = a[2] + face.n[2] * b[2];
      if ((eye.x - mx) * face.n[0] + (eye.y - my) * face.n[1] + (eye.z - mz) * face.n[2] <= 0) continue;
      for (let i = 0; i < 4; i += 1) {
        const x = a[0] + face.c[i][0] * b[0], y = a[1] + face.c[i][1] * b[1], z = a[2] + face.c[i][2] * b[2];
        quad[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; quad[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; quad[i * 3 + 2] = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
      }
      let n = 0;
      for (let i = 0; i < 4; i += 1) {
        const f = i * 3, g = (i + 1) % 4 * 3, inside = quad[f + 2] > near, next = quad[g + 2] > near;
        if (inside) { clip[n * 3] = quad[f]; clip[n * 3 + 1] = quad[f + 1]; clip[n * 3 + 2] = quad[f + 2]; n += 1; }
        if (inside !== next) {
          const t = (near - quad[f + 2]) / (quad[g + 2] - quad[f + 2]);
          clip[n * 3] = quad[f] + (quad[g] - quad[f]) * t; clip[n * 3 + 1] = quad[f + 1] + (quad[g + 1] - quad[f + 1]) * t; clip[n * 3 + 2] = near; n += 1;
        }
      }
      if (n < 3) continue;
      // Sky light from above, and the fire on the faces turned to it.
      const nearX = Math.max(mx - b[0], Math.min(mx + b[0], fire[0])), nearY = Math.max(my - b[1], Math.min(my + b[1], fire[1])), nearZ = Math.max(mz - b[2], Math.min(mz + b[2], fire[2]));
      const tx = fire[0] - mx, ty = fire[1] - my, tz = fire[2] - mz, turned = (tx * face.n[0] + ty * face.n[1] + tz * face.n[2]) / Math.max(1e-6, Math.hypot(tx, ty, tz));
      const shade = 0.12 + 0.12 * (face.n[1] + 1) * 0.5 + 0.05 * Math.abs(face.n[0]) + this.lightAt(fire, nearX, nearY, nearZ, power, size) * Math.max(0.12, turned) * (Math.max(b[0], b[1], b[2]) > size * 0.28 ? 0.5 : 1);
      ctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const d = clip[i * 3 + 2], x = ((p[0] * clip[i * 3] - p[8] * d) / d + 1) * w / 2, y = (1 - (p[5] * clip[i * 3 + 1] - p[9] * d) / d) * h / 2;
        if (occlude) { polyVerts[i * 3] = x; polyVerts[i * 3 + 1] = y; polyVerts[i * 3 + 2] = d; }
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = skin.faces[Math.min(SHADES - 1, Math.max(0, Math.round(shade * SHADES)))];
      ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
      if (occlude) field!.occludePolygon(polyVerts, n);
    }
  }

  private coals(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focal: number, coals: Coals, wet: WetFuel | undefined, time: number): void {
    const e = camera.matrixWorldInverse.elements, n = Math.min(coals.length, this.coalOrder.length);
    for (let i = 0; i < n; i += 1) this.insert(this.coalOrder, this.coalDepth, i, i, -(e[2] * coals[i].x + e[6] * coals[i].y + e[10] * coals[i].z + e[14]));
    for (let k = 0; k < n; k += 1) {
      const i = this.coalOrder[k], coal = coals[i], depth = this.coalDepth[k];
      if (depth <= camera.near) continue;
      const at = this.a.set(coal.x, coal.y, coal.z).project(camera), x = (at.x + 1) * w / 2, y = (1 - at.y) * h / 2, r = coal.size * focal / depth;
      // Each coal breathes on its own; water darkens it for good.
      const heat = (wet?.heatAt(i, time) ?? 1) * (0.62 + 0.38 * Math.sin(time * (0.7 + coal.ash) + i * 2.4));
      const step = Math.max(0, Math.min(COALS.length - 1, Math.round(heat * (COALS.length - 1))));
      ctx.fillStyle = COALS[step];
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.65, r * 1.15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ASHES[Math.min(ASHES.length - 1, Math.floor(coal.ash * ASHES.length))];
      ctx.beginPath(); ctx.ellipse(x - r * 0.1, y - r * 0.38, r * coal.ash * 1.25, r * coal.ash * 0.62, coal.angle * 0.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  /** Straight wax, a flat pool on top and its wick; the flame shines through the last centimetres. */
  private candle(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focal: number, candle: NonNullable<FlamePreset['candle']>, power: number, field: FlameField | null): void {
    const skin = this.skins.values().next().value, foot = this.preset.brushes[0];
    if (!skin) return;
    const top = this.a.set(0, candle.rim, 0), depth = -this.b.copy(top).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= camera.near) return;
    const base = this.b.set(0, this.preset.props[0].solid.a[1], 0).project(camera), r = candle.radius * focal / depth, slant = Math.max(0.06, Math.abs(this.look.y));
    top.project(camera);
    const x = (top.x + 1) * w / 2, y = (1 - top.y) * h / 2, low = Math.max(y + r, (1 - base.y) * h / 2), flat = r * slant;
    if (field) {
      // Flat-topped cylinder body: never cap above the wax pool or hide the wick/flame foot.
      const { polyVerts } = this;
      const topY = y + flat * 0.22;
      polyVerts[0] = x - r * 0.95; polyVerts[1] = topY; polyVerts[2] = depth;
      polyVerts[3] = x + r * 0.95; polyVerts[4] = topY; polyVerts[5] = depth;
      polyVerts[6] = x + r * 0.95; polyVerts[7] = low;  polyVerts[8] = depth;
      polyVerts[9] = x - r * 0.95; polyVerts[10] = low; polyVerts[11] = depth;
      field.occludePolygon(polyVerts, 4);
    }
    ctx.save();
    ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x - r, low); ctx.ellipse(x, low, r, flat, 0, Math.PI, 0, true); ctx.lineTo(x + r, y); ctx.ellipse(x, y, r, flat, 0, 0, Math.PI); ctx.closePath(); ctx.clip();
    // The round of the wax: the bark sprite without furrows, stood on end.
    ctx.fillStyle = '#2a1c12'; ctx.fillRect(x - r, y - flat, r * 2, low - y + flat * 2);
    ctx.globalAlpha = 0.4; ctx.setTransform(0, 1, -1, 0, x + r, y - flat); ctx.drawImage(skin.bark, 0, 0, low - y + flat * 2, r * 2); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, 0.2 + power * 0.5); ctx.drawImage(this.halo, x - r * 1.7, y - r * 1.9, r * 3.4, r * 3.8);
    ctx.globalAlpha = Math.min(0.4, power * 0.4); ctx.drawImage(this.halo, x - r, y - r, r * 2, r * 2);
    ctx.restore();
    // Rim, then the melted pool, brighter near the wick.
    ctx.fillStyle = '#a8764a'; ctx.beginPath(); ctx.ellipse(x, y, r, flat, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7d4a22'; ctx.beginPath(); ctx.ellipse(x, y + flat * 0.05, r * 0.86, flat * 0.84, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, 0.35 + power * 0.6);
    ctx.drawImage(this.halo, x - r * 0.86, y - flat * 0.8, r * 1.72, flat * 1.6);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const tip = this.b.set(foot.b[0], foot.b[1] + 0.003, foot.b[2]).project(camera), wx = (tip.x + 1) * w / 2, wy = (1 - tip.y) * h / 2;
    ctx.strokeStyle = '#1b1310'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.5, r * 0.075);
    ctx.beginPath(); ctx.moveTo(x, y + flat * 0.12); ctx.quadraticCurveTo(x, (y + wy) / 2, wx, wy); ctx.stroke();
  }
}

const COALS = Array.from({ length: 16 }, (_, i) => { const t = i / 15; return `rgb(${Math.round(30 + 225 * t)},${Math.round(20 + 108 * t ** 2.2)},${Math.round(18 + 18 * t)})`; });
const ASHES = ['#241c17', '#30251e', '#3d3027', '#4b3c31', '#5a4a3d'];
