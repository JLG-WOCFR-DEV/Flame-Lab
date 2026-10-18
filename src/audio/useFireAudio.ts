import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {FireAudioPlayer,fireAudioSuppressed,loadFireAudioPreferences,saveFireAudioPreferences,type FireAudioActivity,type FireAudioPreferences,type FireAudioStatus} from './fireAudio';

export function useFireAudio(allowed:boolean,readActivity:()=>FireAudioActivity|null){
 const [preferences,setPreferences]=useState(()=>{try{return loadFireAudioPreferences(window.localStorage);}catch{return loadFireAudioPreferences(undefined);}});
 const [status,setStatus]=useState<FireAudioStatus>(preferences.muted?'muted':'locked');
 const player=useRef<FireAudioPlayer|null>(null);
 const options=useEffectEvent(()=>({allowed:allowed&&!fireAudioSuppressed(window.location.search)&&document.visibilityState==='visible',preferences,activity:readActivity()}));
 useEffect(()=>{
  const audio=new FireAudioPlayer(setStatus);player.current=audio;
  const update=()=>{const o=options();audio.setPreferences(o.preferences);audio.setAllowed(o.allowed&&o.activity!==null);audio.update(o.activity??{fire:0,jet:0});};
  const gesture=(e:Event)=>{if(!e.isTrusted)return;update();void audio.activate();};
  const hide=()=>{audio.setAllowed(false);};
  window.addEventListener('pointerdown',gesture,{capture:true});window.addEventListener('keydown',gesture,{capture:true});
  document.addEventListener('visibilitychange',update);window.addEventListener('pagehide',hide);
  const timer=window.setInterval(update,100);update();
  return()=>{clearInterval(timer);window.removeEventListener('pointerdown',gesture,true);window.removeEventListener('keydown',gesture,true);document.removeEventListener('visibilitychange',update);window.removeEventListener('pagehide',hide);audio.dispose();player.current=null;};
 },[]);
 useEffect(()=>{player.current?.setPreferences(preferences);try{saveFireAudioPreferences(window.localStorage,preferences);}catch{/* Session preference remains available. */}},[preferences]);
 useEffect(()=>{player.current?.setAllowed(allowed&&!fireAudioSuppressed(window.location.search)&&document.visibilityState==='visible');},[allowed]);
 const change=(next:FireAudioPreferences)=>{setPreferences(next);player.current?.setPreferences(next);if(!next.muted)void player.current?.activate();};
 return {preferences,status,toggle:()=>change({...preferences,muted:!preferences.muted}),setVolume:(volume:number)=>change({...preferences,volume})};
}
