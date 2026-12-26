import assert from 'node:assert/strict';
import { getPreset } from '../../src/core/presets.ts';
import { createNoiseVolumeData, sampleNoiseTexture, NOISE_SIZE } from '../../src/core/noise.ts';
import { birthEmber, birthWindow, deadEmber, emberCapacity, emberTraits, emberRadiance, emberTransmittance,
  packEmberSources, resolveEmbers, stepEmber } from '../../src/core/embers/emberModel.ts';
// Portage Rust gelé (25 nov. 2026) : l’oracle C137 vérifie les formules sur le profil C77 figé de Bois.
const recipe=getPreset('bois'), params=resolveEmbers({ rate: 36 }), sources=packEmberSources(recipe.brushes);
const capacity=emberCapacity(params), dt=1/60, h=recipe.worldHeight;
const domain={min:[-h/2,0,-h/2],size:[h,h,h]}, noise=createNoiseVolumeData();
const gas=[1,2,-1];
let reaction=3;
const fields={velocity:()=>gas,heat:()=>1,reaction:()=>reaction,solid:p=>Number(p[0]>0),
  noise:uv=>sampleNoiseTexture(noise,NOISE_SIZE,uv).map(x=>x-0.5)};
const cases=[];
function add(name,slot,step,input){
  const {start,count}=birthWindow(step,params.rate,dt,capacity);
  const spawn=(slot+capacity-start)%capacity<count;
  const output=spawn?birthEmber(slot,step,params,sources,null,domain,fields):stepEmber(input,slot,params,domain,fields,dt);
  const traits=emberTraits(slot,params);
  cases.push({name,slot,step,input,output,spawn,start,count,reaction,radiance:emberRadiance(output,traits,params)});
  return output;
}
for(const step of [1,3,6,9,33,119,999,3123456789]){
  const {start,count}=birthWindow(step,params.rate,dt,capacity);
  if(count) assert.equal(add('birth-'+step,start,step,deadEmber()).age,0);
}
reaction=0;
assert.equal(add('no reaction',0,1,deadEmber()).age,-1);
const live={position:[-0.1,0.5,0],velocity:[0,0,0],temperature:1500,age:0.3};
for(const [name,patch] of [
  ['gas',{}], ['floor',{position:[-0.1,0.001,0],velocity:[0,-2,0]}],
  ['wall',{position:[-0.005,0.5,0],velocity:[3,0,0]}],['inside solid',{position:[0.1,0.5,0]}],
  ['old',{age:3}],['cold',{temperature:800}],['outside',{position:[-h,0.5,0]}],
  ['speed cap',{velocity:[-100,200,30]}],
]) add(name,7,0,{...live,...patch});
const smoke=[[-0.2,0.5,-1],[-0.2,0.5,0.2],[-0.2,0.5,0.9]].map(position=>({
  position,t:emberTransmittance([-0.2,0.5,-2],position,domain,p=>p[2]>0 && p[2]<0.6?1:0,3),
}));
const cabin = getPreset('cabane');
const cabinParams = resolveEmbers(cabin.embers);
const cabinSources = packEmberSources(cabin.brushes);
const wood = { origin:domain.min, offset:[2,3,4], dims:[4,5,6], h:h/16 };
const litWood = {...fields, wood: () => 1, reaction: () => 3};
const cabinSlots = Array.from({length:32}, (_,slot) => {
  const birth = birthEmber(slot, 3, cabinParams, cabinSources, wood, domain, litWood);
  const next = stepEmber(birth,slot,cabinParams,domain,litWood,dt);
  const radiance = emberRadiance(next,emberTraits(slot,cabinParams),cabinParams);
  return {birth,next,radiance};
});
console.log(JSON.stringify({height:h,rate:params.rate,capacity,cases,smoke,cabinSlots,cabinCapacity:emberCapacity(cabinParams)}));
