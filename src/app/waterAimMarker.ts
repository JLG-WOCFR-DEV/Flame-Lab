import { Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { WaterAim } from '../core/pick/surfacePick.ts';

const SVG = 'http://www.w3.org/2000/svg';
const SEGMENTS = 40;

/**
 * C170.2: footprint of the watering can over the canvas. A DOM overlay (SVG,
 * aria-hidden, no pointer events), so photos, clips and sheets never contain
 * it. The ring is the horizontal disc the dose wets (brush radius around the
 * impact), projected with the live camera (framing offset included); the
 * impact itself is the first surface met. A blocked pour also marks the aimed
 * point. No contact: a cross under the pointer. A contour cut by the relief
 * is left for later.
 */
export function createWaterAimMarker(host: HTMLElement) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'water-aim');
  svg.setAttribute('aria-hidden', 'true');
  const ring = document.createElementNS(SVG, 'polygon');
  ring.setAttribute('class', 'water-aim__ring');
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('class', 'water-aim__dot');
  dot.setAttribute('r', '3');
  const aimed = document.createElementNS(SVG, 'circle');
  aimed.setAttribute('class', 'water-aim__aimed');
  aimed.setAttribute('r', '4');
  const cross = document.createElementNS(SVG, 'path');
  cross.setAttribute('class', 'water-aim__none');
  svg.append(ring, dot, aimed, cross);
  host.append(svg);
  svg.style.display = 'none';
  const point = new Vector3();
  const tangent = new Vector3();
  const bitangent = new Vector3();

  const toScreen = (camera: PerspectiveCamera, rect: DOMRect, p: Vector3) => {
    point.copy(p).project(camera);
    return [(point.x + 1) / 2 * rect.width, (1 - point.y) / 2 * rect.height];
  };
  const show = (part: SVGElement, visible: boolean) => { part.style.display = visible ? '' : 'none'; };

  return {
    /** Footprint of `water` (CSS pixels of the canvas); returns the projected impact for tests. */
    update(water: WaterAim, camera: PerspectiveCamera, rect: DOMRect): [number, number] {
      camera.updateMatrixWorld();
      const impact = new Vector3(...water.impact.point);
      // The dose is a vertical column (tools.ts): it wets a horizontal disc around the impact,
      // whatever the slope of the surface met. The surface normal only lifts the ring off it.
      const lift = new Vector3(...water.impact.normal).normalize().multiplyScalar(0.004);
      tangent.set(1, 0, 0);
      bitangent.set(0, 0, 1);
      const points: string[] = [];
      for (let i = 0; i < SEGMENTS; i++) {
        const angle = i / SEGMENTS * Math.PI * 2;
        const p = impact.clone().add(lift)
          .addScaledVector(tangent, Math.cos(angle) * water.radius).addScaledVector(bitangent, Math.sin(angle) * water.radius);
        points.push(toScreen(camera, rect, p).map((n) => n.toFixed(1)).join(','));
      }
      ring.setAttribute('points', points.join(' '));
      const [x, y] = toScreen(camera, rect, impact);
      dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1));
      if (water.blocked) {
        const [ax, ay] = toScreen(camera, rect, new Vector3(...water.aim.point));
        aimed.setAttribute('cx', ax.toFixed(1)); aimed.setAttribute('cy', ay.toFixed(1));
      }
      svg.dataset.state = water.blocked ? 'bloque' : 'contact';
      svg.dataset.surface = water.impact.id;
      show(ring, true); show(dot, true); show(aimed, water.blocked); show(cross, false);
      svg.style.display = '';
      return [x, y];
    },
    /** No surface to wet under the pointer: a cross, nothing else. */
    none(x: number, y: number) {
      cross.setAttribute('d', `M${x - 6},${y - 6}L${x + 6},${y + 6}M${x + 6},${y - 6}L${x - 6},${y + 6}`);
      svg.dataset.state = 'aucun';
      delete svg.dataset.surface;
      show(ring, false); show(dot, false); show(aimed, false); show(cross, true);
      svg.style.display = '';
    },
    hide() { svg.style.display = 'none'; delete svg.dataset.state; },
    visible() { return svg.style.display !== 'none'; },
    dispose() { svg.remove(); },
  };
}
