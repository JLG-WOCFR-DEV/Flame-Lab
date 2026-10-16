"""Derive PNG witnesses from unchanged source WebM at the indexed native PTS."""
import hashlib,json,subprocess
from pathlib import Path
from PIL import Image,ImageOps,ImageDraw
base=Path('artifacts/native-option-motion-2026-10-13');out=base/'video-review-r2';index=json.loads((out/'index.json').read_text())
assert index['status']=='pass-derived-segments';sha=lambda b:hashlib.sha256(b).hexdigest()
ffmpeg='/Users/legoussejerome/Library/Caches/ms-playwright/ffmpeg-1011/ffmpeg-mac';cells=[];derived=[]
for item in index['items']:
 source=Path(item['source']);assert sha(source.read_bytes())==item['sourceSha256']
 case=json.loads((source.parent/'report.json').read_text());rect=case['shape']['rect'];width,height=case['shape']['canvas'][:2]
 times=[item['startPts']+3+k*.12 for k in range(5)]+[item['cutPts']+.2,item['cutPts']+2,item['cutPts']+5]
 images=[]
 for number,pts in enumerate(times):
  assert pts<item['endPts'];file=item['case']+'-'+item['mode']+'-'+str(number)+'.png';target=out/file
  subprocess.run([ffmpeg,'-hide_banner','-loglevel','error','-ss',str(pts),'-i',str(source),'-frames:v','1',str(target)],check=True)
  image=Image.open(target).convert('RGB');assert image.size==(1280,900)
  images.append({'path':str(target),'ptsSeconds':pts,'sha256':sha(target.read_bytes())})
  if number in [0,2,4,5,6,7]:
   crop=image.crop((round(rect['x']),round(rect['y']),round(rect['x'])+width,round(rect['y'])+height))
   cell=Image.new('RGB',(240,250),'#171719');cell.paste(ImageOps.contain(crop,(240,220)),(0,30))
   ImageDraw.Draw(cell).text((4,5),item['case']+' / '+item['mode']+' / '+str(number),fill='white');cells.append(cell)
 derived.append({'case':item['case'],'mode':item['mode'],'frames':images})
canvas=Image.new('RGB',(1440,3000),'#171719')
for i,c in enumerate(cells):canvas.paste(c,((i%6)*240,(i//6)*250))
canvas.save(out/'temporal-samples.png')
r={'method':'native-video-still-witnesses-v1','status':'pass-derived-images','producerSha256':sha(Path(__file__).read_bytes()),
 'videoIndexSha256':sha((out/'index.json').read_bytes()),'videoReencoded':False,'retimed':False,'images':96,'cases':derived}
(out/'image-review.json').write_text(json.dumps(r,indent=2)+'\n');print(json.dumps({'status':r['status'],'images':96,'videos':4,'segments':12}))
