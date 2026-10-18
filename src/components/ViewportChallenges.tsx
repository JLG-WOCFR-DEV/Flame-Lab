import type {MutableRefObject,KeyboardEvent} from 'react';
import type {VolumeFireViewportHandle} from './VolumeFireViewport';
import type {VolumeSceneWorkspaceActions} from '../hooks/useVolumeSceneWorkspace';
import {CHALLENGES} from '../challenges/challengeModel';
import {useChallengeController,type ChallengeView} from '../challenges/useChallengeController';
import {useChallengePanelHeight} from '../challenges/useChallengePanelHeight';
import type {VolumeInteractionTool} from '../interactions/interactionStroke';
function attemptLabel(view:ChallengeView):string {
 if(view.phase==='running')return`${view.progress}/${view.targetIds.length} · ${(view.elapsedTicks/120).toFixed(1)} s simulées`;
 if(view.phase==='warming')return'Préparation du foyer…';
 return {ready:'Prêt ?',won:'Défi réussi',lost:'À retenter',cancelled:'Tentative interrompue'}[view.phase];
}
function ChallengeAttempt({view,disabled,begin}:{view:ChallengeView;disabled:boolean;begin:()=>boolean}){
 return <div className="viewport-challenges__attempt" data-phase={view.phase}><strong>{CHALLENGES.find(item=>item.id===view.id)?.title}</strong><p>{attemptLabel(view)}</p>
  {view.phase==='ready'&&<button type="button" disabled={disabled} onClick={event=>{if(!begin())return;const details=event.currentTarget.closest('details');if(details){details.open=false;details.querySelector('summary')?.focus({preventScroll:true});}}}>Commencer</button>}
  <p className={view.phase==='won'?'challenge-success':undefined} role="status">{view.message}</p></div>;
}
function closeOnEscape(event:KeyboardEvent<HTMLDetailsElement>){
 if(event.key!=='Escape'||!event.currentTarget.open)return;
 event.preventDefault();event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus({preventScroll:true});
}
export function ViewportChallenges(props:{volumeRef:MutableRefObject<VolumeFireViewportHandle|null>;actions:Pick<VolumeSceneWorkspaceActions,'applyChallenge'|'beginChallenge'>;disabled:boolean;onToolChange:(tool:VolumeInteractionTool)=>void;onBegin:()=>void;hidden?:boolean;}){
 const {progress,view,preparing,notice,prepare,begin}=useChallengeController(props);const {disabled}=props;
 const detailsRef=useChallengePanelHeight();
 const completed=Object.keys(progress.bestTicks).length;
 return <details ref={detailsRef} hidden={props.hidden} className="viewport-challenges" data-phase={view?.phase} onKeyDown={closeOnEscape}>
  <summary>Défis <span>{completed}/3</span>{view?.phase==='warming'&&<span>Attends…</span>}{view?.phase==='running'&&<span>{(view.elapsedTicks/120).toFixed(1)} s</span>}</summary>
  <div className="viewport-challenges__panel" role="region" aria-label="Petits défis du feu">
   <h2>À toi de jouer</h2><p>Trois scènes prêtes à jouer. Charger un défi remplace la scène ; Annuler permet de revenir.</p>
   <ol>{CHALLENGES.map(definition=><li key={definition.id} data-completed={progress.bestTicks[definition.id]!==undefined?'true':'false'}>
    <h3>{definition.title}{progress.bestTicks[definition.id]!==undefined&&<span aria-label="Réussi"> ✓</span>}</h3>
    <p>{definition.instruction}</p>
    <button type="button" disabled={disabled||preparing!==null} onClick={()=>void prepare(definition.id)} aria-label={`Préparer le défi ${definition.title}`}>
     {preparing===definition.id?'Préparation…':view?.id===definition.id?'Recommencer':'Jouer'}
    </button>
    {progress.bestTicks[definition.id]!==undefined&&<small>Meilleur temps : {(progress.bestTicks[definition.id]!/120).toFixed(1)} s simulées</small>}
   </li>)}</ol>
   {view&&<ChallengeAttempt view={view} disabled={disabled||preparing!==null} begin={begin}/>}
   {notice&&<p role="status">{notice}</p>}
   <small>Défis visuels : pas de simulation de combustion physique.</small>
  </div>
 </details>;
}
