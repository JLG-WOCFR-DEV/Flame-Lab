/**
 * C218: solids of the approximate engine, drawn as things and no longer as thick lines: a bark sprite laid
 * along the projected axis, a sawn end with its rings, a candle with a flat top. Drawn once per colour, then
 * only stretched and turned.
 */
const LENGTH = 256, GIRTH = 64;

function hash(i: number): number { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }

function sheet(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

export function rgbOf(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
const css = (c: readonly number[], gain: number, alpha = 1) =>
  `rgba(${c.map((v) => Math.min(255, Math.round(v * gain))).join(',')},${alpha})`;

/** Bark, or smooth metal and stone: the round of the cylinder, then its furrows. Top of the sprite = lit side. */
export function barkSprite(color: string, furrows: boolean): HTMLCanvasElement {
  const [canvas, c] = sheet(LENGTH, GIRTH), base = rgbOf(color);
  const round = c.createLinearGradient(0, 0, 0, GIRTH);
  for (const [at, gain] of [[0, 0.55], [0.18, 1.25], [0.42, 1.05], [0.75, 0.5], [1, 0.22]]) round.addColorStop(at, css(base, gain));
  c.fillStyle = round; c.fillRect(0, 0, LENGTH, GIRTH);
  if (!furrows) return canvas;
  c.lineCap = 'round';
  for (let i = 0; i < 150; i += 1) {
    const y = GIRTH * (0.5 - 0.5 * Math.cos(Math.PI * hash(i))), x = hash(i + 500) * LENGTH, long = 14 + 46 * hash(i + 900);
    const dark = i % 3 !== 0;
    c.strokeStyle = dark ? `rgba(8,5,3,${0.35 + 0.4 * hash(i + 77)})` : css(base, 1.9, 0.22);
    c.lineWidth = dark ? 0.8 + 2.2 * hash(i + 33) : 1;
    for (const shift of [0, -LENGTH]) {
      c.beginPath(); c.moveTo(x + shift, y); c.quadraticCurveTo(x + shift + long / 2, y + 5 * (hash(i + 5) - 0.5), x + shift + long, y); c.stroke();
    }
  }
  return canvas;
}

/** Sawn end: pale wood, rings a little off centre, a dark crust and a few cracks. */
export function endSprite(color: string): HTMLCanvasElement {
  const [canvas, c] = sheet(96, 96), base = rgbOf(color), wood = [Math.min(255, base[0] * 1.5 + 62), Math.min(255, base[1] * 1.45 + 38), base[2] * 1.3 + 16];
  c.translate(48, 48);
  c.fillStyle = css(base, 0.6); c.beginPath(); c.arc(0, 0, 47, 0, 7); c.fill();
  c.fillStyle = css(wood, 0.85); c.beginPath(); c.arc(0, 0, 41, 0, 7); c.fill();
  for (let i = 1; i < 8; i += 1) {
    c.strokeStyle = css(wood, 0.5, 0.35 + 0.3 * hash(i)); c.lineWidth = 1 + 1.4 * hash(i + 9);
    c.beginPath(); c.ellipse(3 - i * 0.35, 2 - i * 0.25, i * 5.2, i * 4.9, hash(i + 3), 0, 7); c.stroke();
  }
  c.strokeStyle = 'rgba(14,8,4,.65)';
  for (let i = 0; i < 4; i += 1) { const a = i * 1.7 + hash(i); c.lineWidth = 2.2; c.beginPath(); c.moveTo(3, 2); c.lineTo(Math.cos(a) * 38, Math.sin(a) * 38); c.stroke(); }
  return canvas;
}

/** Cracks that glow on the burning side of a log, transparent elsewhere: laid in light over the bark. */
export function glowSprite(): HTMLCanvasElement {
  const [canvas, c] = sheet(LENGTH, GIRTH);
  c.lineCap = 'round'; c.shadowBlur = 5; c.shadowColor = 'rgba(255,80,10,.9)';
  for (let i = 0; i < 46; i += 1) {
    const x = LENGTH * (0.08 + 0.84 * hash(i + 200)), y = GIRTH * (0.3 + 0.7 * hash(i + 300)), edge = 1 - Math.abs(x / LENGTH * 2 - 1) ** 3;
    c.strokeStyle = `rgba(255,${90 + Math.round(90 * hash(i + 400))},24,${(0.75 * edge).toFixed(3)})`;
    c.lineWidth = 0.8 + 2 * hash(i + 600);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 5 + 16 * hash(i + 700), y + 7 * (hash(i + 800) - 0.5)); c.stroke();
  }
  return canvas;
}

/** C222: deeply cracked blackened char laid progressively over burning wood. */
export function charSprite(): HTMLCanvasElement {
  const [canvas, c] = sheet(LENGTH, GIRTH);
  const grad = c.createLinearGradient(0, 0, 0, GIRTH);
  grad.addColorStop(0, 'rgba(18,14,12,0.72)');
  grad.addColorStop(0.28, 'rgba(11,9,8,0.92)');
  grad.addColorStop(0.75, 'rgba(7,6,6,0.96)');
  grad.addColorStop(1, 'rgba(5,4,4,0.98)');
  c.fillStyle = grad; c.fillRect(0, 0, LENGTH, GIRTH);
  // Alligator char plates: short dark blocks and crisp longitudinal fissures.
  for (let i = 0; i < 120; i += 1) {
    const x = hash(i + 1100) * LENGTH, y = hash(i + 1200) * GIRTH;
    const w = 6 + hash(i + 1300) * 18, h = 2 + hash(i + 1400) * 5;
    c.fillStyle = i % 3 === 0 ? 'rgba(26,22,20,0.48)' : 'rgba(4,3,3,0.65)';
    c.fillRect(x, y, w, h);
    if (x + w > LENGTH) c.fillRect(x - LENGTH, y, w, h);
  }
  c.lineCap = 'butt';
  for (let i = 0; i < 48; i += 1) {
    const x = hash(i + 1500) * LENGTH, y = hash(i + 1600) * GIRTH;
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.lineWidth = 0.8 + hash(i + 1700) * 1.6;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8 + hash(i + 1800) * 20, y + (hash(i + 1900) - 0.5) * 4); c.stroke();
  }
  return canvas;
}

/** C222: discrete pale ash veil settling on the upper ridge of charred logs. */
export function ashSprite(): HTMLCanvasElement {
  const [canvas, c] = sheet(LENGTH, GIRTH);
  const top = c.createLinearGradient(0, 0, 0, GIRTH);
  top.addColorStop(0, 'rgba(138,130,122,0.75)');
  top.addColorStop(0.28, 'rgba(116,108,100,0.48)');
  top.addColorStop(0.55, 'rgba(92,86,80,0.12)');
  top.addColorStop(1, 'rgba(80,76,72,0)');
  c.fillStyle = top; c.fillRect(0, 0, LENGTH, GIRTH);
  for (let i = 0; i < 90; i += 1) {
    const x = hash(i + 2100) * LENGTH, y = hash(i + 2200) * GIRTH * 0.52;
    const r = 2 + hash(i + 2300) * 5;
    c.fillStyle = i % 2 === 0 ? 'rgba(162,154,146,0.22)' : 'rgba(42,36,32,0.18)';
    c.beginPath(); c.ellipse(x, y, r * 1.6, r * 0.65, 0, 0, Math.PI * 2); c.fill();
  }
  return canvas;
}

/** A soft round light, to lay on the ground or on a solid. */
export function haloSprite(r: number, g: number, b: number): HTMLCanvasElement {
  const [canvas, c] = sheet(128, 128), light = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i += 1) { const d = i / 8; light.addColorStop(d, `rgba(${r},${g},${b},${((1 - d * d) ** 2).toFixed(3)})`); }
  c.fillStyle = light; c.fillRect(0, 0, 128, 128);
  return canvas;
}

/** The sprite laid from (x1, y1) to (x2, y2), as wide as each end is near; the lit side stays up. */
export function drawAlong(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, x1: number, y1: number, x2: number, y2: number, wide: number): void {
  const flip = x2 < x1, ax = flip ? x2 : x1, ay = flip ? y2 : y1, dx = flip ? x1 - x2 : x2 - x1, dy = flip ? y1 - y2 : y2 - y1;
  const long = Math.max(1e-3, Math.hypot(dx, dy)), c = dx / long, s = dy / long;
  ctx.setTransform(c, s, -s, c, ax, ay);
  ctx.drawImage(image, 0, -wide / 2, long, wide);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
