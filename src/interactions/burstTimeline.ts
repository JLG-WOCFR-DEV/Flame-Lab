/** Authored, bounded visual events. Tick numbers use the existing 120 Hz clock. */
export const BURST_METHOD='visual-burst-v1' as const;
export const BURST_TICK_RATE=120;
export const BURST_DURATION_TICKS=30;
export const MAX_BURSTS_PER_EMITTER=32;
export interface BurstEvent {method:typeof BURST_METHOD;id:string;tick:number;seed:number}
export function parseBurstEvents(value:unknown):BurstEvent[]|undefined {
 if(value===undefined)return undefined;
 if(!Array.isArray(value)||value.length>MAX_BURSTS_PER_EMITTER)throw Error('Timeline Boum invalide.');
 const ids=new Set<string>(),keys=['method','id','tick','seed'];
 const result=value.map(input=>{
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Événement Boum invalide.');
  const e=input as Record<string,unknown>;
  if(Object.keys(e).length!==keys.length||keys.some(k=>!Object.hasOwn(e,k))||e.method!==BURST_METHOD
   ||typeof e.id!=='string'||!/^[a-zA-Z0-9._-]{1,80}$/.test(e.id)||ids.has(e.id)
   ||!Number.isInteger(e.tick)||(e.tick as number)<1||(e.tick as number)>86400*BURST_TICK_RATE
   ||!Number.isInteger(e.seed)||(e.seed as number)<0||(e.seed as number)>0xffffffff)throw Error('Événement Boum invalide.');
  ids.add(e.id);return{method:BURST_METHOD,id:e.id,tick:e.tick as number,seed:e.seed as number};
 });
 return result.length?result.sort((a,b)=>a.tick-b.tick||(a.id<b.id?-1:a.id>b.id?1:0)):undefined;
}
export function appendBurstEvent(events:readonly BurstEvent[]|undefined,time:number,emitterId:string):BurstEvent[]|null {
 if(!Number.isFinite(time)||time<0||time>=86400||(events?.length??0)>=MAX_BURSTS_PER_EMITTER)return null;
 const tick=Math.round(time*BURST_TICK_RATE)+1;if(tick>86400*BURST_TICK_RATE)return null;
 const ids=new Set(events?.map(e=>e.id));let serial=1;
 while(ids.has('burst-'+serial))serial++;
 const id='burst-'+serial;let seed=0x811c9dc5;for(const c of emitterId+':'+id+':'+tick)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
 return parseBurstEvents([...(events??[]),{method:BURST_METHOD,id,tick,seed}])!;
}
export function burstEmissionGain(events:readonly BurstEvent[]|undefined,time:number):number {
 if(!events?.length)return 1;const tick=Math.round(time*BURST_TICK_RATE);
 return events.some(e=>tick>=e.tick&&tick<e.tick+BURST_DURATION_TICKS)?6:1;
}
export function burstFlash(events:readonly BurstEvent[]|undefined,time:number):number {
 let flash=0;for(const e of events??[]){const age=time-e.tick/BURST_TICK_RATE;if(age>=-1e-9&&age<.25)flash=Math.max(flash,(1-Math.max(0,age)/.25)**2);}return flash;
}
