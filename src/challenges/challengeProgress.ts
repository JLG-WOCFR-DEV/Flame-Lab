import {CHALLENGE_IDS,type ChallengeId} from './challengeModel.ts';
export const CHALLENGE_PROGRESS_KEY='flame-lab:challenge-progress:v1';
export interface ChallengeProgress {version:1;bestTicks:Partial<Record<ChallengeId,number>>}
export function loadChallengeProgress(storage:Pick<Storage,'getItem'>|undefined):ChallengeProgress {
 try{const raw=JSON.parse(storage?.getItem(CHALLENGE_PROGRESS_KEY)??'null');
  if(raw?.version===1&&raw.bestTicks&&typeof raw.bestTicks==='object'&&!Array.isArray(raw.bestTicks)
   &&Object.entries(raw.bestTicks).every(([id,tick])=>CHALLENGE_IDS.includes(id as ChallengeId)&&Number.isInteger(tick)&&Number(tick)>0&&Number(tick)<=10368000))return{version:1,bestTicks:{...raw.bestTicks}};
 }catch{/* Private or corrupt storage keeps this session usable. */}return{version:1,bestTicks:{}};
}
export function recordChallengeWin(progress:ChallengeProgress,id:ChallengeId,ticks:number):ChallengeProgress {
 if(!CHALLENGE_IDS.includes(id)||!Number.isInteger(ticks)||ticks<=0||ticks>10368000)return progress;
 const previous=progress.bestTicks[id];if(previous!==undefined&&previous<=ticks)return progress;
 return {version:1,bestTicks:{...progress.bestTicks,[id]:ticks}};
}
export function saveChallengeProgress(storage:Pick<Storage,'setItem'>|undefined,progress:ChallengeProgress):boolean {
 try{storage?.setItem(CHALLENGE_PROGRESS_KEY,JSON.stringify(progress));return Boolean(storage);}catch{return false;}
}
