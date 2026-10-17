import {INTERACTION_PARTICLE_KIND_CODE,removeInteractionParticle,type InteractionParticlePoolModel} from './interactionParticlePool.ts';
export const BURST_SPARK_COUNT=120;
/** A seeded spherical VFX spray in the existing bounded CPU particle pool. */
export function spawnBurstParticles(pool:InteractionParticlePoolModel,point:readonly number[],radius:number,seed:number):number {
 if(point.length!==3||!point.every(Number.isFinite)||!Number.isFinite(radius)||radius<=0)return 0;
 let state=seed>>>0;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/0x100000000;};
 const scale=Math.min(1.5,Math.max(.25,radius));
 for(let n=0;n<BURST_SPARK_COUNT;n++){
  const full=pool.count>=pool.capacity,slot=full?pool.writeSerial%pool.capacity:pool.count++;
  if(full)pool.recycledCount++;
  if(pool.ambient[slot])pool.ambientCount--;
  const angle=random()*Math.PI*2,y=random()*1.35-.35,horizontal=Math.sqrt(Math.max(0,1-y*y)),speed=(2.5+random()*4)*scale,spread=random()*.08*scale;
  const axis=[Math.cos(angle)*horizontal,y,Math.sin(angle)*horizontal],offset=slot*3;
  for(let k=0;k<3;k++){pool.positions[offset+k]=point[k]+axis[k]*spread;pool.velocities[offset+k]=axis[k]*speed;}
  pool.baseColors[offset]=pool.colors[offset]=3.2;pool.baseColors[offset+1]=pool.colors[offset+1]=2.2;pool.baseColors[offset+2]=pool.colors[offset+2]=.7;
  pool.ages[slot]=0;pool.lifetimes[slot]=.45+random()*.65;pool.kinds[slot]=INTERACTION_PARTICLE_KIND_CODE.burst;pool.ambient[slot]=0;pool.sizesPx[slot]=0;
  pool.writeSerial++;pool.spawnedCount++;
 }
 return BURST_SPARK_COUNT;
}
/** Fixed steps only. The legacy frame integrator skips these particles. */
export function stepBurstParticles(pool:InteractionParticlePoolModel,dt:number,floorY=-Infinity):void {
 if(!Number.isFinite(dt)||dt<=0)return;const delta=Math.min(dt,1/30);let i=0;
 while(i<pool.count){
  if(pool.kinds[i]!==INTERACTION_PARTICLE_KIND_CODE.burst){i++;continue;}
  pool.ages[i]+=delta;if(pool.ages[i]>=pool.lifetimes[i]){removeInteractionParticle(pool,i);continue;}
  const p=i*3,drag=Math.exp(-delta*1.3);for(let k=0;k<3;k++){pool.velocities[p+k]*=drag;if(k===1)pool.velocities[p+k]-=1.8*delta;pool.positions[p+k]+=pool.velocities[p+k]*delta;}
  if(pool.positions[p+1]<floorY){removeInteractionParticle(pool,i);continue;}
  const brightness=Math.sqrt(Math.max(0,1-pool.ages[i]/pool.lifetimes[i]));for(let k=0;k<3;k++)pool.colors[p+k]=pool.baseColors[p+k]*brightness;i++;
 }
}
