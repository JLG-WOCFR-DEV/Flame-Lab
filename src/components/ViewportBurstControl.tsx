import {useEffect,useEffectEvent} from 'react';
import type {BurstEvent} from '../interactions/burstTimeline';
import {interactionKeyboardBlocked} from '../workbench/interactionKeyboard';
export function ViewportBurstControl({label,events,disabled,preparing,notice,onBurst,onClear}:{
 label:string|null;events:readonly BurstEvent[];disabled:boolean;preparing:boolean;notice:string;onBurst():void;onClear():void;
}){
 const onBurstKey=useEffectEvent((event:KeyboardEvent)=>{
   if(disabled||preparing||!label||event.repeat||event.key.toLowerCase()!=='b'||event.metaKey||event.ctrlKey||event.altKey
    ||interactionKeyboardBlocked(event,null,false)||document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'))return;
   event.preventDefault();onBurst();
 });
 useEffect(()=>{
  const keydown=(event:KeyboardEvent)=>onBurstKey(event);
  window.addEventListener('keydown',keydown);return()=>window.removeEventListener('keydown',keydown);
 },[]);
 return <div className="viewport-burst-control"><div className="viewport-burst-control__row">
  <button type="button" disabled={disabled||preparing||!label} onClick={onBurst} aria-keyshortcuts="B"
   aria-label={label?`Boum sur ${label}`:'Boum — sélectionnez un émetteur'} data-tip="Explosion visuelle brève · B">
   {preparing?'Préparation…':'Boum'} <kbd aria-hidden="true">B</kbd>
  </button>
  {events.length>0&&<details><summary>{events.length} Boum enregistrés</summary><div className="viewport-burst-control__timeline">
   <p>Rejoués au redémarrage et à l’export animé.</p><ol>{events.map(e=><li key={e.id}>À {(e.tick/120).toFixed(3)} s</li>)}</ol>
   <button type="button" onClick={onClear} disabled={disabled||preparing} aria-label={`Effacer les Boum de ${label}`}>Effacer les Boum</button>
  </div></details>}
 </div>{notice&&<p className="viewport-burst-control__notice" role="status" aria-live="polite">{notice}</p>}</div>;
}
