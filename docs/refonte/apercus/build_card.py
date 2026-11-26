"""Crop a 3:1 recipe-card thumbnail from one generated still."""
import json, subprocess, sys
from PIL import Image

if __name__ == '__main__':
    src, out, preset = sys.argv[1], sys.argv[2], sys.argv[3]
    cx, cy, w = json.load(open(sys.argv[4]))[preset]['card']
    img = Image.open(src).convert('RGB')
    s = min(img.size)
    # A crop wider than the still (w > 1) is padded with its own background.
    pad = s
    canvas = Image.new('RGB', (s + 2 * pad, s + 2 * pad), img.getpixel((2, 2)))
    canvas.paste(img, (pad, pad))
    box = [round(v * s) + pad for v in (cx - w / 2, cy - w / 6, cx + w / 2, cy + w / 6)]
    png = out.replace('.webp', '.png')
    canvas.crop(box).resize((480, 160), Image.LANCZOS).save(png)
    subprocess.run(['cwebp', '-quiet', '-q', '78', '-m', '6', '-sharp_yuv', png, '-o', out], check=True)
