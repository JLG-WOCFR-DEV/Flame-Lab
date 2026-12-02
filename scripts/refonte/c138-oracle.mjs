// Inputs and expected values from the live TS mirror, consumed by cargo test.
import { getPreset } from '../../src/core/presets.ts';
import { DEFAULT_RENDER } from '../../src/core/render/flameShading.ts';
import { decorCluster, decorEmissionCell, decorFieldRead, decorGather, decorLightList, decorSurfaceLight, decorVisibility } from '../../src/core/render/decorLight.ts';
const params={...DEFAULT_RENDER,...getPreset('bois').render};
const fine=[[0,0,0],[1.1,0.6,0],[2.4,0.05,0],[0.85,0,0],[2,1,1]];
const emissions=[[],fine,[...fine,...fine]].map(cells=>({cells,value:decorEmissionCell(cells.map(([heat,soot,solid])=>({heat,soot,solid})),0.08,params)}));
const rgb=(x,y,z)=>[x,y,z].map((v,a)=>v===a+1?0.25*(a+1):0);
const cluster=decorCluster(rgb);
const dims=[16,32,16], block=4, cellSize=0.02;
const clusters=Array.from({length:128},(_,i)=>({...cluster,luma:i%5, rgb:cluster.rgb.map(v=>v*(i%5))}));
const list=decorLightList(clusters.length,i=>clusters[i]);
const wall=(x)=>x===8?0.25:0;
const gathers=[[2,3,7],[8,11,1],[9,20,8],[15,31,15]].map(cell=>({cell,value:decorGather(cell,dims,block,cellSize,i=>clusters[i],wall,list)}));
const paths=[[[2.5,3.5,3.5],[12.5,20.5,9.5]],[[13.5,20.5,9.5],[2.2,3.1,3.1]],[[2.5,3.5,3.5],[6.2,20.1,9.9]]].map(([from,to])=>({from,to,value:decorVisibility(wall,from,to,dims,block)}));
const low=[0.04,0.04,0.04], high=dims.map(v=>(v-0.5)*0.08);
const read=at=>({fluence:at.map(x=>1+x),direction:[0.6,0.2,-0.1],distance:0.7});
const surfaces=[[0.4,0.4,0.4],[-1,0.4,0.4],[2,2,2]].map(position=>{
  const biased=position.map((v,a)=>v+(a===1?1.5*0.08:0));
  const {at,sample}=decorFieldRead(biased,low,high,read);
  return {position,value:decorSurfaceLight(sample,biased,at,2)};
});
const gains=Object.fromEntries(['bois','bougie','torche','brasier','lance','fumee','cabane','festival','couloir','arene'].map(id=>[id,getPreset(id).decorLight??1]));
console.log(JSON.stringify({emissions,cluster,list,gathers,paths,surfaces,gains}));
