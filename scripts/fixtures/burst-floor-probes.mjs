import{prepareGuided}from'./flame-guided-probes.mjs';
import{FLOOR_FILM_GAS_DENSITY_RATE as DENSITY,FLOOR_FILM_GAS_TEMPERATURE_RATE as TEMPERATURE,FLOOR_FILM_GAS_LAYER_MIN as LAYER}from'/src/interactions/floorFilmEmission.ts';
const check=(ok,text)=>{if(!ok)throw Error(text);},smooth=x=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};
/** Real film resolve; a uniform hot floor distinguishes the selected ellipse from its exterior. */
export async function probeBurstFloor(c){
 const e=c.engine;await prepareGuided(c,'nappe','off');Object.assign(c.controls,{emissionEnabled:true,collisionsEnabled:false,paused:true});e.applyControls(c.controls,true);
 const r=[...e.emitters.values()].find(r=>r.settings.floorFilmSource);check(r,'No real floor source');e.igniteEmitter(r.id);check(e.prepareFloorFilmGasEmission(),'No film emission pass');
 e.floorFilmEmissionData.fill(255);e.floorFilmEmissionTexture.needsUpdate=true;e.uCollisionsEnabled.value=0;if(e.uInteractionCapsuleCount)e.uInteractionCapsuleCount.value=0;e.uDt.value=1/120;
 for(const s of e.emitterWindSlots){s.activity.value=0;s.emissionInject.value.set(0,0,0);s.floorBurstGain.value=1;}e.uDirectionalSourceActiveCount.value=0;
 const source=r.settings.floorFilmSource,slot=e.emitterWindSlots[r.slot];slot.floorBurstEllipse.value.set(...source.centerXZ,...source.radiiXZ);const size=e.volumeWorldSize.toArray(),center=e.volumeCenter.toArray(),height=Math.max(LAYER,size[1]/c.grid[1]*2),rows=[];
 for(const gain of[1,6]){
  c.seed(e.dyeA,[0,0,0,0]);c.seed(e.dyeB,[0,0,0,0]);await c.compute(e.clearEmissionPass);slot.floorBurstGain.value=gain;await c.compute(e.floorFilmResolvePass);const data=await c.read(e.dyeResolvedWriteNode.value);let inside=0,outside=0,violations=0,maxRatio=0,maxError=0;
  for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++){
   const uv=[(x+.5)/c.grid[0],(y+.5)/c.grid[1],(z+.5)/c.grid[2]],world=uv.map((v,k)=>(v-.5)*size[k]+center[k]),within=((world[0]-source.centerXZ[0])/source.radiiXZ[0])**2+((world[2]-source.centerXZ[1])/source.radiiXZ[1])**2<=1,vertical=1-smooth(uv[1]*size[1]/height),scale=within?gain:1,dose=vertical/120*scale,index=((z*c.grid[1]+y)*c.grid[0]+x)*4;
   if(vertical>0){if(within)inside++;else outside++;}
   for(let k=0;k<4;k++){const expected=k===0?dose*DENSITY:k===1?Math.min(12,dose*TEMPERATURE):0,error=Math.abs(data[index+k]-expected),tolerance=.0001+Math.abs(expected)/1024;if(!Number.isFinite(data[index+k])||error>tolerance)violations++;maxError=Math.max(maxError,error);maxRatio=Math.max(maxRatio,error/tolerance);}
  }
  check(inside>0&&outside>0,'Vacuous ellipse test');check(violations===0,'Floor shader/oracle mismatch '+violations+' ratio '+maxRatio);rows.push({gain,inside,outside,values:data.length,violations,maxError,maxRatio});
 }slot.floorBurstGain.value=1;return{method:'real-floor-resolve-neutral-and-ellipse-sixfold-v1',tolerance:'pre-existing absolute0.0001 + abs(expected)/1024',rows};
}
