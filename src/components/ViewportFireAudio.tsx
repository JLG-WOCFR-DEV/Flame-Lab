import type {useFireAudio} from '../audio/useFireAudio';
export function ViewportFireAudio({audio}:{audio:ReturnType<typeof useFireAudio>}){
 const {preferences,status}=audio;
 return <div className="viewport-fire-audio" role="group" aria-label="Son du feu" data-audio-state={status}>
  <button type="button" onClick={audio.toggle} aria-pressed={!preferences.muted} aria-label={preferences.muted?'Activer le son du feu':'Couper le son du feu'}
   title={status==='unavailable'?'Son indisponible dans ce navigateur':status==='locked'?'Le son démarre après un geste':'Accompagnement sonore du feu'}>
   Son {preferences.muted?'coupé':'activé'}
  </button>
  <details><summary aria-label="Régler le volume du feu">Volume</summary><label>Volume du feu<input type="range" min="0" max="1" step="0.05" value={preferences.volume} onChange={e=>audio.setVolume(Number(e.target.value))}/></label></details>
  {status==='unavailable'&&<span role="status">Son indisponible</span>}
 </div>;
}
