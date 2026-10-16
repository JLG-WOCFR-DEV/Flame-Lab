"""Compare only received development PNGs; no colour correction."""
import pathlib,json,hashlib
from PIL import Image,ImageDraw
b=pathlib.Path('artifacts/native-ramp-luminance-2026-10-13');o=b/'visual-review';o.mkdir(exist_ok=False)
r=json.loads((b/'pilot-r2/report.json').read_text());s=r['cases'][0]['series'][0]
index={'method':'held-ramp-luminance-comparison-crops-v1','scope':'Chrome development Safe Jet at 3 simulated seconds','colourTransform':False,'visualApproval':False,'sources':[],'sheets':[]}
for context in ['current','compensated']:
 sheet=Image.new('RGB',(1170,880),'#171b20');d=ImageDraw.Draw(sheet)
 for row,palette in enumerate(['source','stock','warm','clear']):
  for col,mode in enumerate(['off','unit','unit-cooling']):
   p=next(v for v in s['records'] if v['context']==context and v['palette']==palette and v['mode']==mode);src=b/'pilot-r2'/p['png']['file'];sha=hashlib.sha256(src.read_bytes()).hexdigest();assert sha==p['png']['sha256'];im=Image.open(src).convert('RGB');assert im.size==(879,779)
   x=col*390;y=row*220;sheet.paste(im.crop((40,250,820,610)).resize((390,180),Image.Resampling.LANCZOS),(x,y+40));d.text((x+4,y+3),f'{context} | {palette} | {mode}',fill='#fafafa');d.text((x+4,y+20),'Safe Jet | 3.000 s | 128 rays | development',fill='#cbd5e1')
   index['sources'].append({'path':str(src),'sha256':sha,'crop':[40,250,820,610],'thumbnailSize':[390,180],'context':context,'palette':palette,'mode':mode})
 dest=o/f'{context}.png';sheet.save(dest);index['sheets'].append({'path':str(dest),'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'size':sheet.size})
assert len(index['sources'])==24 and len(index['sheets'])==2
(o/'index.json').write_text(json.dumps(index,indent=2)+'\n');print('24 original PNGs, two contact sheets received')
