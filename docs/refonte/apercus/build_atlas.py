"""Build a seamless 48-frame preview atlas (8x6) from one still flame image.

Animation is a looping domain warp: waves travel along the flow direction
(upward for flames, rightward for the jet), weighted by a luminous-gas mask and
by distance from the source, plus a gentle brightness flicker. Every temporal
frequency is an integer number of cycles per loop, so frame 48 == frame 0.
"""
import json, subprocess, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

COLS, ROWS, N = 8, 6, 48
WORK = 1024

def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def build(src, out_png, cfg, tile):
    img = Image.open(src).convert('RGB')
    w, h = img.size
    s = min(w, h)
    img = img.crop(((w - s) // 2, (h - s) // 2, (w + s) // 2, (h + s) // 2))
    # Shrink (zoom < 1) and shift so the subject fits the preview's radial mask.
    zoom, shift = cfg.get('zoom', 1.0), cfg.get('shift', [0, 0])
    size = round(WORK * zoom)
    canvas = Image.new('RGB', (WORK, WORK), img.getpixel((2, 2)))
    canvas.paste(img.resize((size, size), Image.LANCZOS), (round((WORK - size) / 2 + shift[0] * WORK), round((WORK - size) / 2 + shift[1] * WORK)))
    a = np.asarray(canvas, dtype=np.float32) / 255.0
    # Map the image's own black to the preview background (#0b0b0e) without touching highlights.
    bg = np.array([11, 11, 14], dtype=np.float32) / 255.0
    src = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), axis=0)
    a = bg + np.clip(a - src, 0, None) * (1 - bg) / (1 - src)
    tr = lambda p: [0.5 + (p[0] - 0.5) * zoom + shift[0], 0.5 + (p[1] - 0.5) * zoom + shift[1]]
    lum = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    warm = a[..., 0] - a[..., 2]
    if cfg.get('mask') == 'smoke':
        gas = smooth(lum, cfg.get('lumLo', 0.06), cfg.get('lumHi', 0.25))
    else:
        gas = smooth(lum, cfg.get('lumLo', 0.15), cfg.get('lumHi', 0.45)) * smooth(warm, cfg.get('warmLo', 0.12), cfg.get('warmHi', 0.35))
    gas = np.clip(gaussian_filter(gas, 10) * 1.8, 0, 1)

    yy, xx = np.mgrid[0:WORK, 0:WORK].astype(np.float32) / WORK
    d = np.array(cfg.get('flow', [0, -1]), dtype=np.float32)
    d /= np.linalg.norm(d)
    perp = np.array([-d[1], d[0]], dtype=np.float32)
    along = xx * d[0] + yy * d[1]
    across = xx * perp[0] + yy * perp[1]
    o = tr(cfg['origin'])
    ramp = np.clip((along - (o[0] * d[0] + o[1] * d[1])) / (cfg.get('length', 0.4) * zoom), 0, 1) ** cfg.get('rampGamma', 0.8)
    # Solid props (wax, logs, handle) stay still below the source line.
    weight = gas * ramp
    if 'freeze' in cfg:
        (fx0, fy0), (fx1, fy1) = tr(cfg['freeze'][:2]), tr(cfg['freeze'][2:])
        box = smooth(xx, fx0 - 0.02, fx0) * (1 - smooth(xx, fx1, fx1 + 0.02)) * smooth(yy, fy0 - 0.02, fy0) * (1 - smooth(yy, fy1, fy1 + 0.02))
        weight *= 1 - box
    weight = gaussian_filter(weight, 6)

    rng = np.random.default_rng(cfg.get('seed', 7))
    waves = []
    for k, n, amp in cfg['waves']:
        waves.append((k, n, amp, rng.uniform(0, 2 * np.pi), rng.uniform(-0.35, 0.35) * k, rng.uniform(0, 2 * np.pi)))
    A = cfg['amp'] / WORK
    stretch = cfg.get('stretch', 0.35)
    flick = [(m, c, rng.uniform(0, 2 * np.pi)) for m, c in cfg.get('flicker', [(3, 0.05), (5, 0.03), (11, 0.015)])]

    frames = []
    for f in range(N):
        tau = 2 * np.pi * f / N
        da = np.zeros_like(xx)
        dc = np.zeros_like(xx)
        for k, n, amp, ph, kc, ph2 in waves:
            arg = 2 * np.pi * (k * along + kc * across) - n * tau + ph
            dc += amp * np.sin(arg)
            da += amp * stretch * np.sin(arg * 0.5 + ph2 - 0.5 * n * tau)
        dx = A * weight * (dc * perp[0] + da * d[0])
        dy = A * weight * (dc * perp[1] + da * d[1])
        sx = (xx + dx) * WORK
        sy = (yy + dy) * WORK
        warped = np.stack([map_coordinates(a[..., c], [sy, sx], order=1, mode='nearest') for c in range(3)], -1)
        g = sum(c * np.sin(m * tau + p) for m, c, p in flick)
        warped *= 1 + g * (0.35 + 0.65 * gas[..., None])
        frames.append(Image.fromarray((np.clip(warped, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((tile, tile), Image.LANCZOS))

    atlas = Image.new('RGB', (COLS * tile, ROWS * tile))
    for i, fr in enumerate(frames):
        atlas.paste(fr, ((i % COLS) * tile, (i // COLS) * tile))
    atlas.save(out_png)
    return atlas

if __name__ == '__main__':
    src, out, preset, tile, q = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5]
    cfg = json.load(open(sys.argv[6]))[preset]
    png = out.replace('.webp', '.png')
    build(src, png, cfg, tile)
    subprocess.run(['cwebp', '-quiet', '-q', q, '-m', '6', '-sharp_yuv', png, '-o', out], check=True)
