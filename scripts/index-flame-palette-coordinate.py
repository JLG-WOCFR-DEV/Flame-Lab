from pathlib import Path
from PIL import Image,ImageDraw
import hashlib,json
base=Path('artifacts/flame-palette-coordinate-2026-10-13'); out=base/'visual-review'; out.mkdir(exist_ok=False)
files=sorted((base/'campaign-r1').glob('*-lifetime-historical.png'))
assert len(files)==9
sources={}; sheets=[]
for context in ['lifetime','compensated']:
 for group in range(3):
  sheet=Image.new('RGB',(1080,1040),'#151515'); draw=ImageDraw.Draw(sheet)
  for row,p in enumerate(files[group*3:group*3+3]):
   key=p.name.removesuffix('-lifetime-historical.png')
   draw.text((12,row*345+6),key+' / '+context,fill='white')
   for col,mode in enumerate(['historical','hybrid','glow']):
    source=p.parent/(key+'-'+context+'-'+mode+'.png'); raw=source.read_bytes(); im=Image.open(source).convert('RGB'); dims=im.size
    im.thumbnail((350,310)); x=col*360+5; y=row*345+25
    sheet.paste(im,(x,y)); draw.text((x,y+312),mode,fill='white')
    sources[str(source)]={'path':str(source),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'dimensions':dims}
  path=out/(context+'-'+str(group+1)+'.png'); sheet.save(path); raw=path.read_bytes()
  sheets.append({'path':str(path),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
(out/'index.json').write_text(json.dumps({'method':'received-palette-coordinate-contact-sheets-v1','originalPixelsModified':False,'displayResizeOnly':True,'sources':list(sources.values()),'sheets':sheets},indent=2)+'\n')
print(json.dumps({'sources':len(sources),'sheets':len(sheets)}))
