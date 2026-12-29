/** C251: the weapon of the hand-held jet in the approximate engine: one picture of the scanned weapon, seen over the shoulder, laid from the nozzle to the valve. */
import * as THREE from 'three/webgpu';
import type { Vec3 } from '../sim/emitters.ts';
import { STREAM_NODES, type StreamState } from '../sim/jetStream.ts';

/** Nozzle and valve in the picture (pixels), and how far the valve is behind the nozzle (m). */
const TIP = [14, 19] as const, VALVE = [183, 252] as const, LENGTH = 1;

const withBase = (path: string) => `${import.meta.env?.BASE_URL ?? '/'}${path.slice(1)}`;

/** The burning liquid itself, a line of light that thins out along its flight: the puffs alone do not show where the jet goes. */
export function drawStream(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, focalPx: number, state: StreamState): void {
  const { places: p, motions: m } = state, e = camera.matrixWorldInverse.elements, at = new THREE.Vector3();
  let last: { x: number; y: number } | null = null;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < STREAM_NODES; i += 1) {
    const o = i * 4, depth = -(e[2] * p[o] + e[6] * p[o + 1] + e[10] * p[o + 2] + e[14]);
    if (!(m[o + 3] > 0) || depth < 0.3) { last = null; continue; }
    at.set(p[o], p[o + 1], p[o + 2]).project(camera);
    const here = { x: (at.x * 0.5 + 0.5) * w, y: (0.5 - at.y * 0.5) * h }, far = i / (STREAM_NODES - 1);
    if (last) {
      const wide = (0.022 + 0.05 * far) * focalPx / depth;
      for (const [size, light] of [[4, 0.07], [2.2, 0.12], [1, 0.8]] as const) {
        ctx.strokeStyle = `rgba(255,${Math.round((size > 1 ? 130 : 214) - 70 * far)},${Math.round((size > 1 ? 40 : 128) * (1 - far))},${light * (1 - 0.72 * far)})`;
        ctx.lineWidth = Math.max(1, wide * size);
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(here.x, here.y); ctx.stroke();
      }
    }
    last = here;
  }
  ctx.restore();
}

export class WeaponSprite {
  private image: HTMLImageElement | null = null;
  private readonly tip = new THREE.Vector3();
  private readonly valve = new THREE.Vector3();

  draw(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, pose: { readonly tip: Vec3; readonly forward: Vec3 }): void {
    if (!this.image) {
      this.image = new Image();
      this.image.src = withBase('/scene-library/arme/arme.webp');
    }
    if (!this.image.complete || !this.image.naturalWidth) return;
    const { tip, valve } = this, f = pose.forward, long = LENGTH / Math.hypot(...f);
    tip.set(...pose.tip);
    valve.set(pose.tip[0] - f[0] * long, pose.tip[1] - f[1] * long, pose.tip[2] - f[2] * long);
    // Behind the eye there is nothing to draw.
    const depth = (p: THREE.Vector3) => { const e = camera.matrixWorldInverse.elements; return -(e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]); };
    if (depth(tip) < 0.2 || depth(valve) < 0.2) return;
    tip.project(camera); valve.project(camera);
    const ax = (tip.x * 0.5 + 0.5) * w, ay = (0.5 - tip.y * 0.5) * h, dx = (valve.x - tip.x) * 0.5 * w, dy = (tip.y - valve.y) * 0.5 * h;
    const px = VALVE[0] - TIP[0], py = VALVE[1] - TIP[1], square = px * px + py * py;
    // The turn and the zoom that bring the two marks of the picture on the two points of the weapon.
    const c = (dx * px + dy * py) / square, s = (dy * px - dx * py) / square;
    ctx.save();
    ctx.setTransform(c, s, -s, c, ax - c * TIP[0] + s * TIP[1], ay - s * TIP[0] - c * TIP[1]);
    ctx.drawImage(this.image, 0, 0);
    ctx.restore();
  }
}
