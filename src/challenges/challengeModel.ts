/** Small prescribed VFX challenges, observed only at encoded simulation steps. */
export const CHALLENGE_IDS=['three-logs','water-ten','crate-teapot'] as const;
export type ChallengeId=typeof CHALLENGE_IDS[number];
export const CHALLENGES:readonly {id:ChallengeId;title:string;instruction:string}[]=[
 {id:'three-logs',title:'Allume les trois bûches',instruction:'Foyer Bois : utilise Allumer ou l’Allumette sur chacune des trois bûches.'},
 {id:'water-ten',title:'Éteins visuellement le foyer en moins de 10 s',instruction:'Utilise l’Eau sur les trois bûches, puis laisse retomber leur lueur. Le compteur suit les secondes de simulation.'},
 {id:'crate-teapot',title:'Brûle la caisse sans allumer la théière',instruction:'Allume la caisse et laisse sa réserve visuelle se consumer. La théière doit rester froide pendant toute la tentative.'},
];
export interface ChallengeEmitterObservation {id:string;active:boolean;started:boolean;stock:number;initialStock:number;heat:number}
export interface ChallengeObservation {time:number;sceneKey:string;emitters:ChallengeEmitterObservation[]}
export interface ChallengeRun {
 id:ChallengeId;serial:number;phase:'ready'|'warming'|'running'|'won'|'lost'|'cancelled';sceneKey:string;
 targetIds:string[];protectedId:string|null;startedTick:number;lastTick:number;elapsedTicks:number;litIds:string[];waterIds:string[];progress:number;message:string;
}
export const challengeTargetIds=(id:ChallengeId)=>id==='crate-teapot'?['challenge-crate-v1']:['challenge-log-1-v1','challenge-log-2-v1','challenge-log-3-v1'];
export function createChallengeRun(id:ChallengeId,serial:number,observation:ChallengeObservation):ChallengeRun {
 if(!CHALLENGE_IDS.includes(id)||observation.time!==0||!observation.sceneKey)throw Error('Le défi doit être préparé à zéro.');
 const targetIds=challengeTargetIds(id),protectedId=id==='crate-teapot'?'challenge-teapot-v1':null;
 const observed=new Map(observation.emitters.map(r=>[r.id,r]));
 if([...targetIds,...(protectedId?[protectedId]:[])].some(key=>{const r=observed.get(key);return!r||![r.stock,r.initialStock,r.heat].every(Number.isFinite)||r.initialStock<=0||r.stock<0||r.stock>r.initialStock;}))throw Error('La scène du défi est incomplète.');
 return{id,serial,phase:'ready',sceneKey:observation.sceneKey,targetIds,protectedId,startedTick:0,lastTick:0,elapsedTicks:0,litIds:[],waterIds:[],progress:0,message:'Scène prête. Clique sur Commencer.'};
}
export function beginChallenge(run:ChallengeRun,observation:ChallengeObservation):boolean {
 if(run.phase!=='ready'||observation.time!==0||observation.sceneKey!==run.sceneKey)return false;
 const definition=CHALLENGES.find(c=>c.id===run.id);if(!definition)return false;
 run.phase=run.id==='water-ten'?'warming':'running';run.message=run.id==='water-ten'?'Allumage du foyer : attends le départ du compteur.':definition.instruction;return true;
}
export function noteChallengeWater(run:ChallengeRun|null,id:string):void {
 if(run?.phase==='running'&&run.id==='water-ten'&&run.targetIds.includes(id)&&!run.waterIds.includes(id))run.waterIds.push(id);
}
export function advanceChallenge(run:ChallengeRun,observation:ChallengeObservation):void {
 if(!['ready','warming','running'].includes(run.phase))return;
 const tick=Math.round(observation.time*120);
 if(!Number.isFinite(observation.time)||observation.time<0||tick<run.lastTick||observation.sceneKey!==run.sceneKey){run.phase='cancelled';run.message='La scène a changé. Recommence pour une nouvelle tentative.';return;}
 if(run.phase==='ready'){if(tick>0){run.phase='cancelled';run.message='Clique sur Commencer avant de jouer. Recommence cette tentative.';}return;}
 if(tick===run.lastTick)return;run.lastTick=tick;run.elapsedTicks=tick-run.startedTick;
 const byId=new Map(observation.emitters.map(r=>[r.id,r]));
 const targets=run.targetIds.map(id=>byId.get(id));
 if(targets.some(r=>!r||![r.stock,r.initialStock,r.heat].every(Number.isFinite)||r.stock<0||r.initialStock<=0)){run.phase='cancelled';run.message='Les états du défi ne sont plus disponibles. Recommence.';return;}
 if(run.phase==='warming'){
  if(tick<240)return;
  if(!targets.every(r=>r?.active&&r.started&&r.heat>.9)){run.phase='lost';run.message='Le foyer a été modifié avant le départ. Recommence.';return;}
  run.phase='running';run.startedTick=tick;run.elapsedTicks=0;run.message='À toi : étouffe le foyer avec l’Eau en moins de 10 secondes de simulation.';return;
 }
 if(run.protectedId){const protectedEmitter=byId.get(run.protectedId);if(!protectedEmitter||![protectedEmitter.stock,protectedEmitter.initialStock,protectedEmitter.heat].every(Number.isFinite)||protectedEmitter.initialStock<=0){run.phase='cancelled';run.message='Les états de la théière ne sont plus disponibles.';return;}
  if(protectedEmitter.active||protectedEmitter.started||protectedEmitter.stock<protectedEmitter.initialStock-1e-8){run.phase='lost';run.message='La théière s’est allumée. Recommence en visant la caisse.';return;}}
 if(run.id==='water-ten'&&run.elapsedTicks>=1200){run.phase='lost';run.message='Les 10 secondes de simulation sont écoulées. Recommence.';return;}
 if(run.id==='three-logs'){
  const lit=new Set(run.litIds);for(const r of targets)if(r&&r.active&&r.started&&!lit.has(r.id)){run.litIds.push(r.id);lit.add(r.id);}
  run.progress=run.litIds.length;
 }else if(run.id==='water-ten'){const watered=new Set(run.waterIds);run.progress=targets.filter(r=>r&&!r.active&&r.heat<=.03&&watered.has(r.id)).length;}
 else run.progress=targets.filter(r=>r&&r.started&&r.stock<=1e-8).length;
 if(run.progress===run.targetIds.length){run.phase='won';run.message=run.id==='water-ten'?'Foyer étouffé visuellement ! La fumée finit de se dissiper.':run.id==='three-logs'?'Les trois bûches sont allumées !':'Caisse consumée, théière préservée !';}
}
