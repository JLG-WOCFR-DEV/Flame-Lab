import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from '../recipes/analysis.mjs';
import { DISTANCE_RELATIVE, DIRECTION_TOLERANCE, HALF_FLOAT_STEP, STORED_RELATIVE, TIE_SHARE } from './c125-decor-light-verdict.mjs';
const root='artifacts/refonte/C138';

function difference(a,b) { return Int16Array.from(a,(v,i)=>i%4===3?0:v-b[i]); }
// Seuils C138 (ca2d55b) : MAE RGB8 ≤ 8, énergie ±25 %, barycentre ≤ 0,10.
// Ajouté après la relecture Astra, choisi APRÈS capture : corrélation de Pearson
// des différences RVB signées champ − point ≥ CORRELATION_MIN. Elle ignore
// l'amplitude (jugée par l'énergie) mais pas le signe : un effet inversé vaut
// ≈ −0,9, un effet décalé ≈ 0, un effet coupé n'a pas de corrélation.
// L'erreur signée relative Σ|Δnatif−ΔTSL| / Σ|ΔTSL| est rapportée sans seuil.
// Chaque contre-témoin ci-dessous doit échouer pour l'un de ses motifs.
const CORRELATION_MIN=0.5, W=1280, H=900;
const region=id=>id==='piece'?0:450;
function moment(data,top) {
  let mass=0,sx=0,sy=0;
  for(let y=top;y<H;y++) for(let x=0;x<W;x++){
    const i=4*(W*y+x),e=Math.abs(data[i])+Math.abs(data[i+1])+Math.abs(data[i+2]);
    mass+=e; sx+=e*x; sy+=e*(y-top);
  }
  return {mass,x:mass>0?sx/mass/W:0.5,y:mass>0?sy/mass/(H-top):0.5};
}
function verdict(id,a,b) {
  const top=region(id), height=H-top;
  let mae=0, signed=0, reference=0, count=0, ma=0, mb=0;
  for(let i=4*W*top;i<a.length;i++){ if(i%4===3) continue; const d=Math.abs(a[i]-b[i]); mae+=d; signed+=d; reference+=Math.abs(b[i]); ma+=a[i]; mb+=b[i]; count++; }
  ma/=count; mb/=count;
  let ab=0, aa=0, bb=0;
  for(let i=4*W*top;i<a.length;i++){ if(i%4===3) continue; const x=a[i]-ma, y=b[i]-mb; ab+=x*y; aa+=x*x; bb+=y*y; }
  const correlation=aa>0 && bb>0 ? ab/Math.sqrt(aa*bb) : 0;
  mae/=3*W*height;
  assert.ok(reference>0,'Signal TSL champ moins point nul');
  const n=moment(a,top), r=moment(b,top);
  const energy=n.mass/r.mass-1, centroid=[n.x-r.x,n.y-r.y], signedError=signed/reference;
  const failed=[];
  if(!(n.mass>0)) failed.push('null');
  if(!(mae<=8)) failed.push('mae');
  if(!(Math.abs(energy)<=0.25)) failed.push('energy');
  if(!centroid.every(v=>Math.abs(v)<=0.1)) failed.push('centroid');
  if(!(correlation>=CORRELATION_MIN)) failed.push('correlation');
  return {mae,energy,centroid,correlation,signedError,failed,pass:failed.length===0};
}
function shifted(id,a) {
  const top=region(id), height=H-top, out=new Int16Array(a.length), row=4*W;
  for(let y=top;y<H;y++) out.set(a.subarray(row*y,row*(y+1)),row*(top+(y-top+Math.floor(height/2))%height));
  return out;
}
// Chaque témoin passe par le verdict de production et doit échouer sur chacun de ses
// critères attendus : retirer un critère du verdict fait donc échouer la porte.
const WITNESSES={
  inverted:{make:(id,a)=>a.map((v,i)=>i%4===3?0:-v),expect:['correlation']},
  off:{make:(id,a)=>new Int16Array(a.length),expect:['null']},
  // Sur la Pièce, l'effet occupe toute la hauteur : un décalage d'une demi-hauteur
  // ne déplace le barycentre que de 0,039 ; seule la corrélation le rejette.
  displaced:{make:shifted,expect:id=>id==='piece'?['correlation']:['correlation','centroid']},
  amplified:{make:(id,a)=>a.map((v,i)=>i%4===3?0:2*v),expect:['energy']},
  offset:{make:(id,a)=>a.map((v,i)=>i%4===3?0:v+9),expect:['mae']},
};
function compareImages(id, field, point, refField, refPoint) {
  for(const x of [field,point,refField,refPoint]) assert.equal(x.length,4*W*H);
  const a=difference(field,point), b=difference(refField,refPoint);
  const candidate=verdict(id,a,b), witnesses={};
  for(const [name,{make,expect}] of Object.entries(WITNESSES)){
    const v=verdict(id,make(id,a),b), wanted=typeof expect==='function'?expect(id):expect;
    witnesses[name]={...v,rejected:!v.pass && wanted.every(f=>v.failed.includes(f))};
  }
  return {...candidate,witnesses,witnessesRejected:Object.values(witnesses).every(w=>w.rejected)};
}
function texture(dir,name) {
  const data=readFileSync(join(dir,name+'.bin'));
  return new Float16Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.length));
}
// Both GPU implementations consume the same fine fields. Half-float stages
// are compared before any ranking, so downstream cancellation cannot hide an error.
function compareStages(native, tsl) {
  const max={};
  for (const name of ['emission','clusterPower','clusterCentre']) {
    const a=texture(native,name), b=texture(tsl,name);
    assert.equal(a.length,b.length);
    let largest=0;
    for(let i=0;i<a.length;i++){
      assert.ok(Number.isFinite(a[i]) && Number.isFinite(b[i]));
      const absolute=Math.abs(a[i]-b[i]);
      const unit=name==='clusterCentre' || (name==='emission' && i%4===3);
      const error=unit ? absolute : absolute<=2*HALF_FLOAT_STEP ? 0 : absolute/Math.max(1e-6,Math.abs(a[i]),Math.abs(b[i]));
      assert.ok(error<=(unit ? DIRECTION_TOLERANCE : STORED_RELATIVE),name+' component '+i);
      largest=Math.max(largest,error);
    }
    max[name]=largest;
  }
  return max;
}

function compareFields(n,t) {
  const dims=texture(t,'irradiance').length/4;
  const errors={rgb:0,direction:0,distance:0},max={rgb:0,direction:0,distance:0};
  const get=(dir)=>['irradiance','direction'].map(k=>texture(dir,k));
  const [[a,d],[b,e]]=[get(n),get(t)];
  for(const values of [a,b,d,e]) assert.ok(values.every(Number.isFinite) && values.length===dims*4);
  const relative=(x,y)=>Math.abs(x-y)/Math.max(1e-6,Math.abs(x),Math.abs(y));
  let lit=0;
  for(let i=0;i<dims;i++){
    const j=i*4;
    if(Math.max(b[j],b[j+1],b[j+2])>2*HALF_FLOAT_STEP)lit++;
    const rgb=Math.max(...[0,1,2].map(c=>Math.abs(a[j+c]-b[j+c])<=2*HALF_FLOAT_STEP?0:relative(a[j+c],b[j+c])));
    const direction=Math.max(...[0,1,2].map(c=>Math.abs(d[j+c]-e[j+c])));
    const distance=relative(a[j+3],b[j+3]);
    for(const [key,value,limit] of [['rgb',rgb,STORED_RELATIVE],['direction',direction,DIRECTION_TOLERANCE],['distance',distance,DISTANCE_RELATIVE]]){
      if(value>limit)errors[key]++;max[key]=Math.max(max[key],value);
    }
  }
  const slots=dir=>texture(dir,'lightList').filter((_,i)=>i%4===0);
  const slotsA=slots(n),slotsB=slots(t);
  const listed=slotsB[0]; const sameList=listed>0 && slotsA[0]===listed && slotsA.slice(1,listed+1).every((v,i)=>v===slotsB[i+1]);
  const budget=Math.ceil(lit*TIE_SHARE*10);
  return {stages:compareStages(n,t),receivers:dims,lit,listed,sameList,budget,errors,max,pass:lit>0 && sameList && Object.values(errors).every(v=>v<=budget)};
}
const result=[];
for(const id of ['bois','piece','brasier']) {
  const n=join(root,'native',id),t=join(root,'tsl',id);
  const png=m=>{const p=PNG.sync.read(readFileSync(join(t,m+'.png')));assert.deepEqual([p.width,p.height],[1280,900]);return p.data;};
  const images=compareImages(id,...['field','point'].map(m=>readFileSync(join(n,m+'.rgba'))),png('field'),png('point'));
  const fields=compareFields(n,t);
  result.push({id,images,fields});
}
writeFileSync(join(root,'comparison.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
assert.ok(result.every(r=>r.images.witnessesRejected),'Contre-témoins C138 acceptés');
assert.ok(result.every(r=>r.images.pass && r.fields.pass),'Porte C138');
