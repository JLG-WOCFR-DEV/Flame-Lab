"""Derive illustrative stills from unchanged QA video, without retiming it."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
out = Path(parser.parse_args().out)
index = json.loads((out / 'index.json').read_text())
assert index['status'] == 'pass-derived-segments'
sha = lambda b: hashlib.sha256(b).hexdigest()
ffmpeg = '/Users/legoussejerome/Library/Caches/ms-playwright/ffmpeg-1011/ffmpeg-mac'
font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 14)
cells, derived = [], []
for item in index['items']:
    source = Path(item['source'])
    assert sha(source.read_bytes()) == item['sourceSha256']
    case = json.loads((source.parent / 'report.json').read_text())
    rect = case['shape']['rect']
    width, height = case['shape']['canvas'][:2]
    times = [item['startPts'] + 3 + k * .12 for k in range(5)] + [
        item['cutPts'] + .2, item['cutPts'] + 2, item['cutPts'] + 5]
    images = []
    for number, pts in enumerate(times):
        assert item['startPts'] < pts < item['endPts']
        target = out / (item['case'] + '-' + item['mode'] + '-' + str(number) + '.png')
        subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-ss', str(pts),
                        '-i', str(source), '-frames:v', '1', str(target)], check=True)
        image = Image.open(target).convert('RGB')
        assert image.size == (1280, 900)
        images.append({'path': str(target), 'requestedPtsSeconds': pts,
                       'actualDecodedPtsSeconds': None, 'sha256': sha(target.read_bytes())})
        if number in [0, 2, 4, 5, 6, 7]:
            crop = image.crop((round(rect['x']), round(rect['y']),
                               round(rect['x']) + width, round(rect['y']) + height))
            cell = Image.new('RGB', (240, 260), '#171719')
            cell.paste(ImageOps.contain(crop, (240, 212)), (0, 42))
            caption = item['mode'] + ' | ' + ('source' if number < 5 else 'apres coupure')
            draw = ImageDraw.Draw(cell)
            draw.text((5, 4), caption, fill='white', font=font)
            draw.text((5, 22), f'video cible {pts:.2f} s', fill='white', font=font)
            cells.append(cell)
    assert sha(source.read_bytes()) == item['sourceSha256']
    derived.append({'case': item['case'], 'mode': item['mode'], 'frames': images})
canvas = Image.new('RGB', (1440, len(index['items']) * 260), '#171719')
for i, cell in enumerate(cells):
    canvas.paste(cell, ((i % 6) * 240, (i // 6) * 260))
canvas.save(out / 'temporal-samples.png')
result = {'method': 'engine-loop-warp-qa-video-illustrative-stills-v1', 'status': 'pass-derived-images',
          'producerSha256': sha(Path(__file__).read_bytes()),
          'videoIndexSha256': sha((out / 'index.json').read_bytes()),
          'videoReencoded': False, 'retimed': False, 'exactDecodedFramePtsClaimed': False,
          'images': sum(len(c['frames']) for c in derived), 'cases': derived}
(out / 'image-review.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'status': result['status'], 'images': result['images'],
                  'segments': len(index['items'])}))
