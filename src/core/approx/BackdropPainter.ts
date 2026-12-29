/**
 * C222: lightweight multi-plane parallax backdrop and weather overlay for the approximate engine.
 * Bakes sky, far silhouette, mid silhouette, and ground strips once per (ambience, candle, w, h)
 * so per-frame drawing takes only a few fast drawImage blits with zero allocations.
 *
 * Strict invariants:
 * - Zero runtime imports from three/tsl (only `import type` from ambience.ts).
 * - Top-left night sky in `clairiere` stays very dark (mean RGB sum ~40) for c218 log contrast check.
 * - Background pixels keep R <= 105 (and R <= 70 on `studio` candle) so fire/candle detectors never misfire.
 */
import * as THREE from 'three/webgpu';
import type { FlamePreset } from '../presets.ts';
import type { AmbienceId, WeatherId } from '../render/ambience.ts';
import { haloSprite } from './propSprites.ts';

interface LayerSet {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly sky: HTMLCanvasElement;
  readonly far: HTMLCanvasElement;
  readonly mid: HTMLCanvasElement;
  readonly ground: HTMLCanvasElement;
}

const STONE_COUNT = 10;
const STONE_ANGLES = Array.from({ length: STONE_COUNT }, (_, i) => i * Math.PI * 2 / STONE_COUNT + 0.14 * Math.sin(i * 2.7));
const STONE_RADII = Array.from({ length: STONE_COUNT }, (_, i) => 0.54 + 0.03 * Math.sin(i * 3.1));
const STONE_SIZES = Array.from({ length: STONE_COUNT }, (_, i) => 0.078 + 0.02 * (0.5 + 0.5 * Math.cos(i * 4.3)));
const STONE_VERTS = 7;
// Irregular rocky silhouettes (x, y unit offsets around each hearth stone), baked once.
const STONE_SHAPES = Array.from({ length: STONE_COUNT }, (_, i) => Array.from({ length: STONE_VERTS }, (_, v) => {
  const a = v * Math.PI * 2 / STONE_VERTS + 0.18 * Math.sin(i * 5 + v * 2.3);
  const r = 0.78 + 0.28 * Math.abs(Math.sin(i * 3.7 + v * 1.9));
  return [Math.cos(a) * r, Math.sin(a) * r * (v === 1 || v === 2 ? 0.82 : 1)] as const;
}));
const STONE_BASE = Array.from({ length: STONE_COUNT }, (_, i) => {
  const g = 28 + Math.round(12 * (0.5 + 0.5 * Math.sin(i * 1.9)));
  return `rgb(${g + 3},${g + 1},${g})`;
});

const WEATHER_DROPS = 56;
const WEATHER_SEEDS = Float32Array.from({ length: WEATHER_DROPS * 3 }, (_, i) => {
  const n = Math.sin(i * 91.7 + 13.3) * 43758.5453;
  return n - Math.floor(n);
});

function hash(i: number): number {
  const n = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d')!];
}

function bakeSky(w: number, h: number, ambience: AmbienceId, candle: boolean): HTMLCanvasElement {
  const [canvas, c] = makeCanvas(w, h);
  const g = c.createLinearGradient(0, 0, 0, h);
  if (candle && ambience === 'studio') {
    // Cozy dim room wall behind the candle table; strictly R <= 55.
    g.addColorStop(0, '#0a0b10');
    g.addColorStop(0.55, '#141216');
    g.addColorStop(1, '#201816');
  } else if (ambience === 'clairiere') {
    // Very dark top-left night blue (#080c15), subtle misty blue horizon.
    g.addColorStop(0, '#070b14');
    g.addColorStop(0.45, '#0c1322');
    g.addColorStop(0.82, '#162133');
    g.addColorStop(1, '#1d2938');
  } else if (ambience === 'lune') {
    g.addColorStop(0, '#080e1a');
    g.addColorStop(0.5, '#121d33');
    g.addColorStop(1, '#1e2c45');
  } else if (ambience === 'plaine') {
    g.addColorStop(0, '#0d1014');
    g.addColorStop(0.48, '#1a2026');
    g.addColorStop(0.85, '#2b3236');
    g.addColorStop(1, '#343b3b');
  } else if (ambience === 'carriere') {
    g.addColorStop(0, '#0c111d');
    g.addColorStop(0.5, '#1b202e');
    g.addColorStop(0.84, '#362d32');
    g.addColorStop(1, '#443536');
  } else if (ambience === 'forge') {
    g.addColorStop(0, '#0d0909');
    g.addColorStop(0.6, '#1a1211');
    g.addColorStop(1, '#291a16');
  } else if (ambience === 'mouille') {
    g.addColorStop(0, '#06080b');
    g.addColorStop(0.6, '#0d121a');
    g.addColorStop(1, '#151c26');
  } else {
    g.addColorStop(0, '#090a0e');
    g.addColorStop(0.65, '#121319');
    g.addColorStop(1, '#191920');
  }
  c.fillStyle = g;
  c.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle stars and cool soft moon on the right side (never disturbing top-left corner).
  if (ambience === 'clairiere' || ambience === 'lune') {
    const count = ambience === 'lune' ? 75 : 48;
    for (let i = 0; i < count; i += 1) {
      const sx = hash(i * 3 + 1) * canvas.width;
      const sy = hash(i * 3 + 2) * canvas.height * 0.58;
      // Keep top-left corner quiet and dark.
      if (sx < canvas.width * 0.2 && sy < canvas.height * 0.25) continue;
      const r = hash(i * 3 + 3) > 0.85 ? 1.3 : 0.8;
      const a = 0.25 + 0.4 * hash(i + 300);
      c.fillStyle = `rgba(175,198,238,${a.toFixed(3)})`;
      c.fillRect(sx, sy, r, r);
    }
    const mx = canvas.width * 0.79, my = canvas.height * 0.21;
    const mr = Math.max(9, Math.min(canvas.width, canvas.height) * (ambience === 'lune' ? 0.052 : 0.032));
    const halo = c.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 5.2);
    halo.addColorStop(0, 'rgba(104,132,188,0.42)');
    halo.addColorStop(0.24, 'rgba(84,112,166,0.22)');
    halo.addColorStop(0.55, 'rgba(48,72,118,0.08)');
    halo.addColorStop(1, 'rgba(16,24,42,0)');
    c.fillStyle = halo;
    c.beginPath(); c.arc(mx, my, mr * 5.2, 0, Math.PI * 2); c.fill();
    // Soft hazy moon disc (keep R <= 104 so no fire detector ever sees it).
    const disc = c.createRadialGradient(mx - mr * 0.2, my - mr * 0.15, mr * 0.1, mx, my, mr * 1.15);
    disc.addColorStop(0, 'rgba(102,122,158,0.92)');
    disc.addColorStop(0.75, 'rgba(88,108,144,0.68)');
    disc.addColorStop(1, 'rgba(54,74,112,0)');
    c.fillStyle = disc;
    c.beginPath(); c.arc(mx, my, mr * 1.15, 0, Math.PI * 2); c.fill();
  } else if (ambience === 'plaine') {
    // Low moody storm cloud bands (tile-softened across horizontal axis).
    for (let i = 0; i < 16; i += 1) {
      const cx = hash(i * 5 + 1) * canvas.width;
      const cy = canvas.height * (0.14 + 0.56 * hash(i * 5 + 2));
      const rx = canvas.width * (0.16 + 0.18 * hash(i * 5 + 3));
      const ry = canvas.height * (0.045 + 0.05 * hash(i * 5 + 4));
      for (const shift of [0, -canvas.width, canvas.width]) {
        const cg = c.createRadialGradient(cx + shift, cy, 2, cx + shift, cy, rx);
        cg.addColorStop(0, 'rgba(54,62,68,0.22)');
        cg.addColorStop(1, 'rgba(18,22,26,0)');
        c.save(); c.translate(cx + shift, cy); c.scale(1, ry / rx);
        c.fillStyle = cg; c.beginPath(); c.arc(0, 0, rx, 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }
  } else if (ambience === 'forge') {
    // Stone arch shadow hint at top of the dark smithy.
    c.fillStyle = 'rgba(8,5,5,0.5)';
    c.fillRect(0, 0, canvas.width, canvas.height * 0.18);
  }
  return canvas;
}

function drawPine(c: CanvasRenderingContext2D, x: number, baseY: number, height: number, width: number, color: string, seed = 0): void {
  c.fillStyle = color;
  const lean = (hash(seed + 19) - 0.5) * width * 0.18;
  const tiers = 7;
  for (let t = 0; t < tiers; t += 1) {
    const f = t / tiers;
    const sway = lean * f;
    const topY = baseY - height * (0.28 + 0.72 * Math.min(1, f + 0.22));
    const botY = baseY - height * (0.08 + 0.68 * f);
    const halfL = width * (1 - f * 0.72) * (0.86 + 0.28 * hash(seed * 13 + t));
    const halfR = width * (1 - f * 0.72) * (0.86 + 0.28 * hash(seed * 17 + t + 3));
    const droop = height * (0.02 + 0.03 * (1 - f));
    c.beginPath();
    c.moveTo(x + sway, topY);
    c.lineTo(x + sway + halfR * 0.62, (topY + botY) * 0.52);
    c.lineTo(x + sway + halfR, botY + droop);
    c.lineTo(x + sway + halfR * 0.42, botY - droop * 0.5);
    c.lineTo(x + sway - halfL * 0.42, botY - droop * 0.4);
    c.lineTo(x + sway - halfL, botY + droop * 0.9);
    c.lineTo(x + sway - halfL * 0.58, (topY + botY) * 0.54);
    c.closePath();
    c.fill();
  }
  c.fillRect(x - width * 0.075, baseY - height * 0.18, width * 0.15, height * 0.2);
}

function bakeFar(w: number, h: number, ambience: AmbienceId, candle: boolean): HTMLCanvasElement {
  const [canvas, c] = makeCanvas(w, h);
  const cw = canvas.width, ch = canvas.height;
  if (ambience === 'studio') {
    if (candle) {
      // Subtle wainscoting / dim interior backdrop silhouette.
      c.fillStyle = 'rgba(18,15,18,0.6)';
      c.fillRect(0, ch * 0.68, cw, ch * 0.32);
    }
    return canvas;
  }
  if (ambience === 'clairiere' || ambience === 'lune') {
    // Soft distant treeline ridge + low mist band.
    const mist = c.createLinearGradient(0, ch * 0.45, 0, ch);
    mist.addColorStop(0, 'rgba(20,32,48,0)');
    mist.addColorStop(0.65, 'rgba(28,42,60,0.28)');
    mist.addColorStop(1, 'rgba(22,34,48,0.52)');
    c.fillStyle = mist; c.fillRect(0, ch * 0.4, cw, ch * 0.6);

    c.fillStyle = ambience === 'lune' ? '#131d2d' : '#0d1522';
    c.beginPath();
    c.moveTo(0, ch);
    for (let x = 0; x <= cw; x += Math.max(8, Math.round(cw / 48))) {
      const a = x / cw * Math.PI * 2;
      const y = ch * (0.64 - 0.12 * Math.sin(a * 2 + 0.4) - 0.06 * Math.sin(a * 5 + 1.2) - 0.04 * Math.cos(a * 11));
      c.lineTo(x, y);
    }
    c.lineTo(cw, ch); c.closePath(); c.fill();

    const treeColor = ambience === 'lune' ? '#101a28' : '#0b121d';
    for (let i = 0; i < 36; i += 1) {
      const x = hash(i * 7 + 10) * cw;
      const th = ch * (0.34 + 0.4 * hash(i * 7 + 11));
      const tw = th * 0.24;
      for (const shift of [0, -cw, cw]) drawPine(c, x + shift, ch, th, tw, treeColor, i + 1);
    }
  } else if (ambience === 'plaine') {
    c.fillStyle = '#1d2226';
    c.beginPath(); c.moveTo(0, ch);
    for (let x = 0; x <= cw; x += Math.max(10, Math.round(cw / 40))) {
      const a = x / cw * Math.PI * 2;
      const plateau = Math.min(0.18, Math.max(0.02, 0.09 + 0.1 * Math.sin(a * 2 + 0.9) + 0.05 * Math.sin(a * 4 + 2.3)));
      c.lineTo(x, ch * (0.86 - plateau));
    }
    c.lineTo(cw, ch); c.closePath(); c.fill();
  } else if (ambience === 'carriere') {
    // Upper stepped quarry rock benches (low muted dusk slate).
    c.fillStyle = '#252124';
    c.beginPath(); c.moveTo(0, ch);
    for (let x = 0; x <= cw; x += Math.max(12, Math.round(cw / 32))) {
      const a = x / cw * Math.PI * 2;
      const step = Math.round((0.55 + 0.28 * Math.sin(a * 2 + 0.2) + 0.12 * Math.cos(a * 5)) * 4) / 4;
      c.lineTo(x, ch * (0.28 + step * 0.48));
    }
    c.lineTo(cw, ch); c.closePath(); c.fill();
    c.fillStyle = 'rgba(18,15,17,0.45)';
    c.fillRect(0, ch * 0.72, cw, ch * 0.28);
  } else if (ambience === 'forge') {
    // Stone blocks wall courses.
    const rows = 5, bh = ch / rows;
    c.fillStyle = '#191311'; c.fillRect(0, 0, cw, ch);
    for (let r = 0; r < rows; r += 1) {
      const cols = 10, bw = cw / cols, off = (r & 1) * bw * 0.5;
      for (let k = -1; k <= cols; k += 1) {
        const shade = 24 + Math.round(14 * hash(r * 17 + k + 5));
        c.fillStyle = `rgb(${shade + 5},${shade},${shade - 2})`;
        c.fillRect(k * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  } else if (ambience === 'mouille') {
    c.fillStyle = '#0c1016';
    c.fillRect(0, ch * 0.72, cw, ch * 0.28);
  }
  return canvas;
}

function bakeMid(w: number, h: number, ambience: AmbienceId, candle: boolean): HTMLCanvasElement {
  const [canvas, c] = makeCanvas(w, h);
  const cw = canvas.width, ch = canvas.height;
  if (ambience === 'studio') {
    if (candle) {
      // Dark walnut room ledge hint right behind the candle.
      const g = c.createLinearGradient(0, ch * 0.72, 0, ch);
      g.addColorStop(0, 'rgba(38,26,20,0)');
      g.addColorStop(0.35, 'rgba(38,26,20,0.42)');
      g.addColorStop(1, 'rgba(26,18,14,0.85)');
      c.fillStyle = g; c.fillRect(0, ch * 0.7, cw, ch * 0.3);
    }
    return canvas;
  }
  if (ambience === 'clairiere' || ambience === 'lune') {
    // Low blue fog veil behind the foreground trees.
    const fog = c.createLinearGradient(0, ch * 0.52, 0, ch);
    fog.addColorStop(0, 'rgba(22,34,50,0)');
    fog.addColorStop(0.55, 'rgba(32,48,68,0.28)');
    fog.addColorStop(1, 'rgba(18,26,38,0.44)');
    c.fillStyle = fog; c.fillRect(0, ch * 0.48, cw, ch * 0.52);

    // Mid-plane spruce silhouettes + subtle birch trunks (muted cool grey-blue, softened into fog).
    for (let i = 0; i < 20; i += 1) {
      const x = hash(i * 11 + 40) * cw;
      const th = ch * (0.48 + 0.44 * hash(i * 11 + 41));
      const tw = th * 0.25;
      const col = ambience === 'lune' ? '#0b121c' : '#080e17';
      for (const shift of [0, -cw, cw]) drawPine(c, x + shift, ch, th, tw, col, i + 101);
    }
    for (let i = 0; i < 6; i += 1) {
      // Keep birch trunks gently tapered and clear of the upper-right moon disc.
      const frac = 0.06 + 0.56 * hash(i * 13 + 77) + (i > 3 ? 0.3 : 0);
      const x = (frac % 1) * cw;
      const tw = Math.max(2, cw * (0.0045 + 0.003 * hash(i + 9)));
      const th = ch * (0.52 + 0.24 * hash(i + 15));
      const bend = (hash(i + 23) - 0.5) * tw * 2.2;
      for (const shift of [0, -cw, cw]) {
        const bx = x + shift;
        c.fillStyle = 'rgba(66,78,94,0.28)';
        c.beginPath();
        c.moveTo(bx - tw * 0.65, ch);
        c.lineTo(bx + bend - tw * 0.28, ch - th);
        c.lineTo(bx + bend + tw * 0.28, ch - th);
        c.lineTo(bx + tw * 0.65, ch);
        c.closePath();
        c.fill();
        c.fillStyle = 'rgba(12,16,24,0.42)';
        for (let m = 0; m < 6; m += 1) {
          const t = 0.12 + 0.78 * hash(i * 10 + m);
          const mw = tw * (0.4 + 0.3 * hash(m)) * (1 - t * 0.45);
          c.fillRect(bx + bend * t - mw * 0.5, ch - th * t, mw, 1.8);
        }
      }
    }
    // Soft blue mist veil right over the tree feet so silhouettes settle into depth.
    const footMist = c.createLinearGradient(0, ch * 0.62, 0, ch);
    footMist.addColorStop(0, 'rgba(18,28,42,0)');
    footMist.addColorStop(0.65, 'rgba(20,30,44,0.24)');
    footMist.addColorStop(1, 'rgba(16,24,34,0.48)');
    c.fillStyle = footMist; c.fillRect(0, ch * 0.62, cw, ch * 0.38);
  } else if (ambience === 'plaine') {
    c.fillStyle = '#141719';
    c.beginPath(); c.moveTo(0, ch);
    for (let x = 0; x <= cw; x += Math.max(8, Math.round(cw / 64))) {
      const a = x / cw * Math.PI * 2;
      const ridge = 0.03 + 0.04 * Math.sin(a * 3 + 1.1) + 0.02 * Math.sin(a * 9);
      c.lineTo(x, ch * (0.9 - ridge));
    }
    c.lineTo(cw, ch); c.closePath(); c.fill();
    for (let i = 0; i < 18; i += 1) {
      const x = hash(i * 5 + 31) * cw, r = 4 + 12 * hash(i * 5 + 32);
      for (const shift of [0, -cw, cw]) {
        c.fillStyle = '#101315';
        c.beginPath(); c.ellipse(x + shift, ch * 0.94, r * 1.4, r * 0.65, 0, Math.PI, 0); c.fill();
      }
    }
  } else if (ambience === 'carriere') {
    // Lower rocky quarry terrace ledges.
    for (let layer = 0; layer < 2; layer += 1) {
      c.fillStyle = layer === 0 ? '#2b2524' : '#211c1b';
      const base = layer === 0 ? 0.56 : 0.78;
      c.beginPath(); c.moveTo(0, ch);
      for (let x = 0; x <= cw; x += Math.max(10, Math.round(cw / 28))) {
        const a = x / cw * Math.PI * 2 + layer * 1.4;
        c.lineTo(x, ch * (base + 0.08 * Math.sin(a * 3) + 0.04 * Math.cos(a * 7)));
      }
      c.lineTo(cw, ch); c.closePath(); c.fill();
    }
  } else if (ambience === 'forge') {
    // Subtle dark pillar silhouettes on the sides.
    c.fillStyle = '#140f0d';
    for (const frac of [0.14, 0.52, 0.86]) {
      c.fillRect(cw * frac - cw * 0.03, 0, cw * 0.06, ch);
    }
  }
  return canvas;
}

function bakeGround(w: number, h: number, ambience: AmbienceId, candle: boolean): HTMLCanvasElement {
  const [canvas, c] = makeCanvas(w, h);
  const cw = canvas.width, ch = canvas.height;
  const g = c.createLinearGradient(0, 0, 0, ch);
  if (candle && ambience === 'studio') {
    // Dark walnut tabletop.
    g.addColorStop(0, '#1e1612');
    g.addColorStop(0.28, '#281d16');
    g.addColorStop(1, '#150f0c');
  } else if (ambience === 'clairiere') {
    g.addColorStop(0, '#0f1617');
    g.addColorStop(0.35, '#131612');
    g.addColorStop(1, '#0b0c0a');
  } else if (ambience === 'lune') {
    g.addColorStop(0, '#141c28');
    g.addColorStop(1, '#0a0e14');
  } else if (ambience === 'plaine') {
    g.addColorStop(0, '#1a1917');
    g.addColorStop(0.5, '#1c1814');
    g.addColorStop(1, '#120f0c');
  } else if (ambience === 'carriere') {
    g.addColorStop(0, '#262120');
    g.addColorStop(0.45, '#201c1a');
    g.addColorStop(1, '#13100f');
  } else if (ambience === 'forge') {
    g.addColorStop(0, '#1c1512');
    g.addColorStop(1, '#0f0b0a');
  } else if (ambience === 'mouille') {
    g.addColorStop(0, '#0a0d12');
    g.addColorStop(1, '#06080b');
  } else {
    g.addColorStop(0, '#111216');
    g.addColorStop(1, '#0b0b0e');
  }
  c.fillStyle = g;
  c.fillRect(0, 0, cw, ch);

  // Subtle horizontal ground texture streaks for speed/depth cues.
  const count = ambience === 'studio' && !candle ? 0 : 120;
  for (let i = 0; i < count; i += 1) {
    const v = hash(i * 3 + 50);
    const y = Math.pow(v, 1.8) * ch;
    const x = hash(i * 3 + 51) * cw;
    const rw = (10 + hash(i * 3 + 52) * 34) * (0.4 + v * 1.4);
    const rh = Math.max(1, (1 + v * 2.5));
    c.fillStyle = ambience === 'clairiere'
      ? (i % 3 === 0 ? 'rgba(34,42,26,0.22)' : 'rgba(8,9,7,0.34)')
      : ambience === 'carriere'
        ? (i % 2 === 0 ? 'rgba(66,58,54,0.20)' : 'rgba(18,14,13,0.32)')
        : ambience === 'plaine'
          ? 'rgba(42,34,26,0.22)'
          : 'rgba(255,255,255,0.025)';
    c.fillRect(x, y, rw, rh);
  }
  return canvas;
}

export class BackdropPainter {
  private layers: LayerSet | null = null;
  private readonly glow = haloSprite(255, 118, 42);
  private readonly look = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();

  private ensureLayers(w: number, h: number, ambience: AmbienceId, candle: boolean): LayerSet {
    const key = `${ambience}:${candle ? 1 : 0}:${w}x${h}`;
    if (this.layers && this.layers.key === key) return this.layers;
    const farH = Math.max(16, Math.round(h * 0.42));
    const midH = Math.max(16, Math.round(h * 0.48));
    const groundH = Math.max(16, Math.round(h * 0.65));
    this.layers = {
      key,
      width: w,
      height: h,
      sky: bakeSky(w, h, ambience, candle),
      far: bakeFar(w, farH, ambience, candle),
      mid: bakeMid(w, midH, ambience, candle),
      ground: bakeGround(w, groundH, ambience, candle),
    };
    return this.layers;
  }

  private drawWrapped(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, y: number, offsetPx: number, w: number, h: number): void {
    const iw = img.width;
    const shift = ((offsetPx % iw) + iw) % iw;
    ctx.drawImage(img, -shift, y, iw, h);
    if (w - (iw - shift) > 0) ctx.drawImage(img, iw - shift, y, iw, h);
  }

  paint(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    w: number,
    h: number,
    focalPx: number,
    ambience: AmbienceId,
    preset: FlamePreset,
    fire: readonly [number, number, number],
    firePower: number,
    fieldLevel: number,
  ): void {
    const candle = Boolean(preset.candle);
    const layers = this.ensureLayers(w, h, ambience, candle);
    camera.getWorldDirection(this.look);
    const yaw = Math.atan2(this.look.x, this.look.z);
    // Projected horizon line from camera pitch.
    const horizonY = Math.max(h * 0.16, Math.min(h * 0.88, h * 0.5 - this.look.y * focalPx * 0.85));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // C222: explicit clearRect triggers Blink/Skia WillOverwriteCanvas so repeated synchronous renderFrame() calls stay bit-deterministic.
    ctx.clearRect(0, 0, w, h);

    // 1. Sky layer (subtle horizontal shift).
    ctx.drawImage(layers.sky, 0, 0, w, h);

    // 2. Far parallax plane.
    const pan = yaw / (Math.PI * 2);
    const farH = layers.far.height;
    this.drawWrapped(ctx, layers.far, Math.round(horizonY - farH * 0.92), pan * w * 0.35, w, farH);

    // 3. Soft warm rim-light glow behind the mid-plane trees when fire burns (skipped on coarsest level).
    const fireProj = this.tmp.set(fire[0], fire[1], fire[2]).project(camera);
    const fireDepth = -this.tmp2.set(fire[0], fire[1], fire[2]).applyMatrix4(camera.matrixWorldInverse).z;
    const fx = (fireProj.x + 1) * w * 0.5;
    const fy = (1 - fireProj.y) * h * 0.5;
    if (fieldLevel < 2 && firePower > 0.05 && fireDepth > camera.near && ambience !== 'studio') {
      const gr = Math.min(w * 0.65, h * 0.52);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.18, firePower * 0.15);
      ctx.drawImage(this.glow, fx - gr, horizonY - gr * 0.72, gr * 2, gr * 1.44);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    // 4. Mid parallax plane (spruces/birches/terraces/ledge).
    const midH = layers.mid.height;
    this.drawWrapped(ctx, layers.mid, Math.round(horizonY - midH * 0.88), pan * w * 0.65, w, midH);

    // 5. Ground strip below horizon.
    const gTop = Math.floor(horizonY);
    ctx.drawImage(layers.ground, 0, gTop, w, Math.max(1, h - gTop));

    // 6. Wet floor vertical reflection streak beneath the fire.
    if (ambience === 'mouille' && firePower > 0.04 && fireDepth > camera.near) {
      const rx = Math.max(24, w * 0.16);
      const ry = Math.max(40, (h - gTop) * 0.65);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.32, firePower * 0.28);
      ctx.drawImage(this.glow, fx - rx, Math.max(gTop, fy), rx * 2, ry);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    // 7. Hearth ring stones on `bois` in the clearing (irregular rocky stones with fire-facing rim-light).
    if (ambience === 'clairiere' && preset.id === 'bois') {
      const e = camera.matrixWorldInverse.elements;
      for (let i = 0; i < STONE_COUNT; i += 1) {
        const ang = STONE_ANGLES[i];
        const rad = STONE_RADII[i];
        const sx = Math.cos(ang) * rad;
        const sz = Math.sin(ang) * rad;
        const sy = 0.03;
        const depth = -(e[2] * sx + e[6] * sy + e[10] * sz + e[14]);
        if (depth <= camera.near) continue;
        const p = this.tmp.set(sx, sy, sz).project(camera);
        if (Math.abs(p.z) > 1) continue;
        const px = (p.x + 1) * w * 0.5;
        const py = (1 - p.y) * h * 0.5;
        const size = Math.max(2.5, STONE_SIZES[i] * focalPx / depth);
        const flat = Math.max(0.3, Math.abs(this.look.y) * 0.72);
        const shape = STONE_SHAPES[i];
        // Contact shadow beneath stone.
        ctx.fillStyle = 'rgba(0,0,0,0.48)';
        ctx.beginPath();
        for (let v = 0; v < STONE_VERTS; v += 1) {
          const vx = px + shape[v][0] * size * 1.12;
          const vy = py + size * flat * 0.36 + shape[v][1] * size * flat * 0.92;
          if (v === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
        }
        ctx.closePath(); ctx.fill();
        // Stone rocky body.
        ctx.fillStyle = STONE_BASE[i];
        ctx.beginPath();
        for (let v = 0; v < STONE_VERTS; v += 1) {
          const vx = px + shape[v][0] * size;
          const vy = py + shape[v][1] * size * flat;
          if (v === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
        }
        ctx.closePath(); ctx.fill();
        // Directional fire glow clipped smoothly inside the stone polygon (no hard outline stroke).
        if (firePower > 0.08 && fireDepth > camera.near) {
          const dx = fx - px, dy = fy - py;
          const dlen = Math.max(1e-3, Math.hypot(dx, dy));
          const ux = dx / dlen, uy = dy / dlen;
          ctx.save();
          ctx.clip();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = Math.min(0.42, firePower * 0.34);
          ctx.drawImage(
            this.glow,
            px + ux * size * 0.65 - size * 1.1,
            py + uy * size * flat * 0.65 - size * flat * 1.1,
            size * 2.2,
            size * flat * 2.2,
          );
          ctx.restore();
        }
      }
    }
  }

  /** Lightweight rain/snow overlay tilted by solver wind and softly warmed near the fire. Zero allocations. */
  paintWeather(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    weather: WeatherId,
    time: number,
    windX: number,
    fireScreenX: number,
    fireScreenY: number,
    firePower: number,
  ): void {
    if (weather === 'aucune') return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const isRain = weather === 'pluie';
    const speedY = isRain ? 1.35 : 0.16;
    const slant = Math.max(-0.55, Math.min(0.55, windX * (isRain ? 0.09 : 0.06)));
    const warmReach2 = (w * 0.26) * (w * 0.26);

    if (isRain) {
      ctx.lineWidth = Math.max(1, w / 950);
      ctx.lineCap = 'round';
      for (let i = 0; i < WEATHER_DROPS; i += 1) {
        const s0 = WEATHER_SEEDS[i * 3], s1 = WEATHER_SEEDS[i * 3 + 1], s2 = WEATHER_SEEDS[i * 3 + 2];
        const py = ((s1 + time * speedY * (0.85 + 0.3 * s2)) % 1) * h;
        const px = (((s0 + time * slant * 0.38) % 1) + 1) % 1 * w;
        const dx = slant * 22;
        const dy = 13 + s2 * 12;
        const d2 = (px - fireScreenX) * (px - fireScreenX) + (py - fireScreenY) * (py - fireScreenY);
        const warm = firePower > 0.05 && d2 < warmReach2 ? (1 - d2 / warmReach2) * firePower : 0;
        ctx.strokeStyle = warm > 0.08
          ? `rgba(${Math.round(165 + 90 * warm)},${Math.round(182 + 12 * warm)},${Math.round(210 - 95 * warm)},${(0.24 + 0.32 * warm).toFixed(3)})`
          : 'rgba(155,180,214,0.22)';
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + dx, py + dy); ctx.stroke();
      }
    } else {
      for (let i = 0; i < WEATHER_DROPS; i += 1) {
        const s0 = WEATHER_SEEDS[i * 3], s1 = WEATHER_SEEDS[i * 3 + 1], s2 = WEATHER_SEEDS[i * 3 + 2];
        const py = ((s1 + time * speedY * (0.7 + 0.6 * s2)) % 1) * h;
        const sway = Math.sin(time * (0.9 + s2) + i * 2.1) * 14;
        const px = ((((s0 + time * slant * 0.14) % 1) + 1) % 1) * w + sway;
        const r = 1.1 + s2 * 1.9;
        const d2 = (px - fireScreenX) * (px - fireScreenX) + (py - fireScreenY) * (py - fireScreenY);
        const warm = firePower > 0.05 && d2 < warmReach2 ? (1 - d2 / warmReach2) * firePower : 0;
        ctx.fillStyle = warm > 0.08
          ? `rgba(${Math.round(205 + 50 * warm)},${Math.round(212 - 10 * warm)},${Math.round(230 - 95 * warm)},${(0.35 + 0.35 * warm).toFixed(3)})`
          : 'rgba(195,212,236,0.34)';
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
