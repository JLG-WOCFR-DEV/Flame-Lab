import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from '../recipes/analysis.mjs';
import { DISTANCE_RELATIVE, DIRECTION_TOLERANCE, HALF_FLOAT_STEP, STORED_RELATIVE, TIE_SHARE } from './c125-decor-light-verdict.mjs';
const root='artifacts/refonte/C138';

function difference(a,b) { return Int16Array.from(a,(v,i)=>i%4===3?0:v-b[i]); }
function compareImages(id, field, point, refField, refPoint) {
  const [w,h]=[1280,900], top=id==='piece'?0:450, height=h-top;
  for(const a of [field,point,refField,refPoint]) assert.equal(a.length,4*w*h);
  const a=difference(field,point), b=difference(refField,refPoint);
  let mae=0;
  function moment(data,shift=0,compress=false) {
    let mass=0,sx=0,sy=0;
    for(let y=top;y<h;y++) for(let x=0;x<w;x++){
      const i=4*(w*y+x),e=Math.abs(data[i])+Math.abs(data[i+1])+Math.abs(data[i+2]);
      mass+=e; sx+=e*x;sy+=e*(compress ? Math.floor((height+y-top)/2) : (y-top+shift)%height);
    }
    assert.ok(mass>0,'Signal champ moins point nul');
    return {mass,x:sx/mass/w,y:sy/mass/height};
  }
  for(let i=4*w*top;i<a.length;i++) mae+=Math.abs(a[i]-b[i]);
  mae/=3*w*height;
  const n=moment(a), r=moment(b), displaced=moment(b,height/2);
  const energy=n.mass/r.mass-1, centroid=[n.x-r.x,n.y-r.y], displacedY=displaced.y-r.y;
  const compressedY=moment(b,0,true).y-r.y;
  assert.ok(compressedY>0.1);
  return {mae,energy,centroid,displacedY,compressedY,negativeDetected:Math.abs(displacedY)>0.1,
    pass:mae<=8 && Math.abs(energy)<=0.25 && centroid.every(v=>Math.abs(v)<=0.1)};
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
assert.ok(result.every(r=>r.images.pass && r.fields.pass),'Porte C138');
