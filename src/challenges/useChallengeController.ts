import {useEffect,useEffectEvent,useRef,useState,type MutableRefObject} from 'react';
import type {VolumeFireViewportHandle} from '../components/VolumeFireViewport';
import type {VolumeSceneWorkspaceActions} from '../hooks/useVolumeSceneWorkspace';
import type {ChallengeId,ChallengeRun} from './challengeModel';
import {loadChallengeProgress,recordChallengeWin,saveChallengeProgress} from './challengeProgress';
import type {VolumeInteractionTool} from '../interactions/interactionStroke';
export type ChallengeView=Pick<ChallengeRun,'id'|'serial'|'phase'|'progress'|'elapsedTicks'|'message'|'targetIds'>;
const viewOf=(run:ChallengeRun):ChallengeView=>({id:run.id,serial:run.serial,phase:run.phase,progress:run.progress,elapsedTicks:run.elapsedTicks,message:run.message,targetIds:run.targetIds});
export function useChallengeController({volumeRef,actions,disabled,onToolChange,onBegin}:{volumeRef:MutableRefObject<VolumeFireViewportHandle|null>;actions:Pick<VolumeSceneWorkspaceActions,'applyChallenge'|'beginChallenge'>;disabled:boolean;onToolChange:(tool:VolumeInteractionTool)=>void;onBegin:()=>void;}){
 const [progress,setProgress]=useState(()=>{try{return loadChallengeProgress(window.localStorage);}catch{return loadChallengeProgress(undefined);}});
 const [view,setView]=useState<ChallengeView|null>(null),[preparing,setPreparing]=useState<ChallengeId|null>(null),[notice,setNotice]=useState('');
 const alive=useRef(false),working=useRef(false),awarded=useRef<string|null>(null);
 const read=useEffectEvent(()=>volumeRef.current?.getChallengeState());
 const award=useEffectEvent((id:ChallengeId,ticks:number)=>{const next=recordChallengeWin(progress,id,ticks);if(next!==progress)setProgress(next);});
 useEffect(()=>{
  alive.current=true;
  const poll=()=>{const run=read();if(run===undefined)return;
   setView(previous=>{const next=run?viewOf(run):null;return JSON.stringify(previous)===JSON.stringify(next)?previous:next;});
   if(run?.phase==='won'){const key=`${run.id}:${run.serial}`;if(awarded.current!==key){awarded.current=key;award(run.id,run.elapsedTicks);}}
   else awarded.current=null;
  };
  const timer=setInterval(poll,200);poll();return()=>{alive.current=false;clearInterval(timer);};
 },[]);
 useEffect(()=>{try{saveChallengeProgress(window.localStorage,progress);}catch{/* Session progress remains visible. */}},[progress]);
 const prepare=async(id:ChallengeId)=>{
  if(disabled||working.current)return;working.current=true;setPreparing(id);setNotice('');
  try{const ready=await actions.applyChallenge(id);if(!alive.current)return;if(ready)onToolChange(id==='water-ten'?'water':'ignition');else setNotice('Le défi n’a pas pu être préparé. Réessaie après le chargement du volume.');}
  catch{if(alive.current)setNotice('La préparation du défi a été interrompue.');}
  finally{working.current=false;if(alive.current)setPreparing(null);}
 };
 return{progress,view,preparing,notice,prepare,begin:()=>{if(actions.beginChallenge()){onBegin();return true;}setNotice('La scène n’est plus prête. Recommence cette tentative.');return false;}};
}
