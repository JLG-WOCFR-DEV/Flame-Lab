import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const w=256, h=192;
const read=name=>readFileSync(new URL(name+'.rgba', import.meta.url));
const luma=(pixels,i)=>0.2126*pixels[i]+0.7152*pixels[i+1]+0.0722*pixels[i+2];
function compare(candidate, reference, bare) {
  let a=0,b=0,aa=0,bb=0,ab=0,na=0,nb=0,ax=0,ay=0,bx=0,by=0,decor=0,error=0,signal=0;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=4*(y*w+x), p=luma(candidate,i), q=luma(reference,i);
    a+=p;b+=q;aa+=p*p;bb+=q*q;ab+=p*q;
    if(p>=80){na++;ax+=x;ay+=y;}
    if(q>=80){nb++;bx+=x;by+=y;}
    const decorSignal=Math.abs(q-luma(bare,i));
    if(decorSignal>=12){
      decor++;
      signal+=decorSignal;
      error+=Math.abs(p-q);
    }
  }
  const metrics = {
    correlation:(ab-a*b/(w*h))/Math.sqrt((aa-a*a/(w*h))*(bb-b*b/(w*h))),
    hot:[na,nb],
    areaError:Math.abs(na/nb-1),
    centroidPx:Math.hypot(ax/na-bx/nb,ay/na-by/nb),
    decorPixels:decor,
    decorError:error/signal,
  };
  // Seuils choisis après mesure. À confirmer sur une campagne indépendante.
  const pass = metrics.correlation >= 0.95 && metrics.areaError <= 0.10
    && metrics.centroidPx <= 2 && metrics.decorError <= 0.8;
  return {...metrics,pass};
}
const ids=['bois','torche','brasier'];
const results=[];
for(const [i,id] of ids.entries()) for(const step of [60,180]){
  const reference=read(`${id}-${step}-canvas`), bare=read(`${id}-${step}-sans-decor-canvas`);
  const native=read(`${id}-${step}`);
  const shifted=Buffer.concat([native.subarray(4*w*48),native.subarray(0,4*w*48)]);
  const cases={native,permute:read(`${ids[(i+1)%3]}-${step}`),shifted,bare};
  results.push({id,step,...Object.fromEntries(Object.entries(cases).map(([name,data])=>[name,compare(data,reference,bare)]))});
}
console.log(JSON.stringify(results,null,2));
for (const row of results) {
  assert.ok(row.native.pass, `${row.id} ${row.step}: natif`);
  for (const name of ['permute','shifted','bare']) {
    assert.equal(row[name].pass,false,`${row.id} ${row.step}: ${name}`);
  }
}
