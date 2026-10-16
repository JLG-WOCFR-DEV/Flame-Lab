"""Identical crops per case, no colour transforms; hashes refer to received native PNGs."""
import hashlib,json,pathlib
from PIL import Image,ImageDraw
base=pathlib.Path('artifacts/native-optical-calibration-2026-10-13');out=base/'visual-review';out.mkdir(exist_ok=False)
first=json.loads((base/'campaign-r1/report.json').read_text());follow=json.loads((base/'continuation-r3/report.json').read_text())
cases=[(c,base/'campaign-r1') for c in first['cases'][:5]]+[(c,base/'continuation-r3') for c in follow['cases']]
index={'method':'native-compensated-optical-crops-v1','colourTransform':False,'visualApproval':False,'neutralReceiverQualification':False,
       'fixedPixelCornerRegions':[[0,0,24,24],[855,0,879,24],[0,755,24,779],[855,755,879,779]],'sources':[],'sheets':[]}
for c,root in cases:
 recipe=c['recipe'];cold=recipe.startswith('fumee-')
 crop=(200,0,680,779) if recipe=='torche' else (100,120,820,540) if cold else (40,250,820,610)
 thumb=(260,422) if recipe=='torche' else (390,228) if cold else (390,180)
 ids=['current','lifetime','eighth-compensated','brightness-2','no-radiance','no-flame-extinction'] if cold else ['current','lifetime','half-compensated','quarter-compensated','eighth-compensated','brightness-2']
 for s in c['series']:
  sheet=Image.new('RGB',(thumb[0]*3,(thumb[1]+40)*2),'#171b20');draw=ImageDraw.Draw(sheet)
  current=s['shots'][0];ref=Image.open(root/(c['quality']+'-'+recipe)/current['images'][0]['file']).convert('RGBA')
  for i,vid in enumerate(ids):
   shot=next(p for p in s['shots'] if p['id']==vid);src=root/(c['quality']+'-'+recipe)/shot['images'][0]['file'];data=src.read_bytes();sha=hashlib.sha256(data).hexdigest();assert sha==shot['images'][0]['sha256']
   im=Image.open(src).convert('RGBA');assert im.size==(879,779)
   x=(i%3)*thumb[0];y=(i//3)*(thumb[1]+40);sheet.paste(im.convert('RGB').crop(crop).resize(thumb,Image.Resampling.LANCZOS),(x,y+40))
   draw.text((x+5,y+3),f"{c['quality']} {recipe} {s['warm']['simulationTime']:.3f}s | {vid}",fill='#fafafa')
   o=shot['options'];draw.text((x+5,y+20),f"optical {'on' if o['enabled'] else 'off'} / opacity {o['opacity']} / brightness {o['brightness']}",fill='#cbd5e1')
   corner=[]
   for rect in index['fixedPixelCornerRegions']:
    a=list(ref.crop(tuple(rect)).getdata());b=list(im.crop(tuple(rect)).getdata());ds=[abs(v-w) for p,q in zip(a,b) for v,w in zip(p,q)]
    corner.append({'rect':rect,'maxCodeDelta':max(ds),'changedCodes':sum(v!=0 for v in ds)})
   index['sources'].append({'path':str(src),'sha256':sha,'quality':c['quality'],'recipe':recipe,'target':s['target'],'actualTime':s['warm']['simulationTime'],'variant':vid,'crop':crop,'cornerComparisonsToCurrent':corner})
  dest=out/f"{c['quality']}-{recipe}-{s['target']}.png";sheet.save(dest);index['sheets'].append({'path':str(dest),'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'size':sheet.size})
assert len(index['sources'])==60 and len(index['sheets'])==10
(out/'index.json').write_text(json.dumps(index,indent=2)+'\n');print(json.dumps({'sources':60,'sheets':10,'allCornerRegionsExact':all(all(v['maxCodeDelta']==0 for v in p['cornerComparisonsToCurrent']) for p in index['sources'])}))
