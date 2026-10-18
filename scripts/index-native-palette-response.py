"""Contact sheets from received PNGs; fixed crops, no colour transform."""
import hashlib,json,pathlib
from PIL import Image,ImageDraw
base=pathlib.Path('artifacts/native-palette-response-2026-10-13');out=base/'visual-review';out.mkdir(exist_ok=False)
index={'method':'native-palette-response-crops-v1','colourTransform':False,'visualApproval':False,'sources':[],'sheets':[]}
for run in ['campaign-r1','light-pilot-r1']:
 report=json.loads((base/run/'report.json').read_text())
 for c in report['cases']:
  recipe=c['recipe'];crop=(200,0,680,779) if recipe=='torche' else (100,120,820,540) if recipe=='fumee-froide' else (40,250,820,610)
  thumb=(210,341) if recipe=='torche' else (260,152) if recipe=='fumee-froide' else (260,120)
  for s in c['series']:
   count=len(report['variants'])-1;rows=(count+2)//3
   sheet=Image.new('RGB',(thumb[0]*6,(thumb[1]+42)*rows),'#171b20');draw=ImageDraw.Draw(sheet)
   for ci,context in enumerate(s['contexts']):
    for i,shot in enumerate(context['shots'][:-1]):
     src=base/run/(c['quality']+'-'+recipe)/shot['images'][0]['file'];sha=hashlib.sha256(src.read_bytes()).hexdigest();assert sha==shot['images'][0]['sha256']
     im=Image.open(src).convert('RGB');assert im.size==(879,779)
     x=(ci*3+i%3)*thumb[0];y=(i//3)*(thumb[1]+42)
     sheet.paste(im.crop(crop).resize(thumb,Image.Resampling.LANCZOS),(x,y+42))
     draw.text((x+4,y+3),f"{context['mode']} | {shot['id']}",fill='#fafafa')
     draw.text((x+4,y+20),f"{c['quality']} {recipe} {s['warm']['simulationTime']:.3f}s",fill='#cbd5e1')
     index['sources'].append({'path':str(src),'sha256':sha,'crop':crop,'thumbnailSize':thumb,'variant':shot['id'],'context':context['mode'],'run':run,'quality':c['quality'],'recipe':recipe,'target':s['target'],'actualTime':s['warm']['simulationTime']})
   dest=out/f"{run}-{c['quality']}-{recipe}-{s['target']}.png";sheet.save(dest)
   index['sheets'].append({'path':str(dest),'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'size':sheet.size})
assert len(index['sources'])==172 and len(index['sheets'])==10
(out/'index.json').write_text(json.dumps(index,indent=2)+'\n');print(json.dumps({'sources':len(index['sources']),'sheets':len(index['sheets'])}))
