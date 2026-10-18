"""Crop received native PNGs with identical bounds; no colour/contrast transforms."""
import hashlib,json,pathlib
from PIL import Image,ImageDraw
base=pathlib.Path('artifacts/native-ray-budget-2026-10-13/campaign-r1')
out=base/'visual-review';out.mkdir(exist_ok=False)
r=json.loads((base/'report.json').read_text())
index={'method':'native-ray-budget-identical-crops-v1','crop':[40,250,820,610],'thumbnailSize':[390,180],
       'colourTransform':False,'visualApproval':False,'sources':[],'sheets':[]}
variants=['default','rays-80','rays-128','scale-1']
for c in r['cases']:
 for target in r['targets']:
  sheet=Image.new('RGB',(1560,660),'#171b20');d=ImageDraw.Draw(sheet)
  rows=[s for s in c['series'] if s['target']==target]
  for y,s in enumerate(rows):
   for x,v in enumerate(variants):
    shot=next(p for p in s['shots'] if p['id']==v);src=base/c['quality']/shot['images'][0]['file']
    data=src.read_bytes();sha=hashlib.sha256(data).hexdigest();assert sha==shot['images'][0]['sha256']
    im=Image.open(src);assert im.size==(879,779)
    thumb=im.convert('RGB').crop(tuple(index['crop'])).resize((390,180),Image.Resampling.LANCZOS)
    sheet.paste(thumb,(x*390,y*220+40))
    label=f"{c['quality']} {s['mode']} {s['warm']['simulationTime']:.3f}s | {v}"
    d.text((x*390+8,y*220+4),label,fill='#fafafa')
    d.text((x*390+8,y*220+20),f"{shot['budget']['raySteps']} rays / scale {shot['budget']['renderScale']}",fill='#cbd5e1')
    index['sources'].append({'path':str(src),'sha256':sha,'pixelSha256':shot['images'][0]['pixelSha256'],
      'quality':c['quality'],'mode':s['mode'],'target':target,'actualTime':s['warm']['simulationTime'],'variant':v})
  dest=out/f"{c['quality']}-{target}.png";sheet.save(dest)
  index['sheets'].append({'path':str(dest),'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'size':sheet.size})
assert len(index['sources'])==48 and len(index['sheets'])==4
(out/'index.json').write_text(json.dumps(index,indent=2)+'\n')
print(json.dumps({'sources':48,'sheets':4}))
