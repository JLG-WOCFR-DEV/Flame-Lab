import { useMemo, useRef } from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';
import type { TakeComparisonController, TakeView } from '../hooks/useTakeComparison';
import { compareSceneTakes } from '../workbench/takeComparison';

function TakeSlot({slot,take,controller}:{slot:'a'|'b';take:TakeView|null;controller:TakeComparisonController}) {
  const name=slot.toUpperCase();
  return <section className="scene-takes__slot" aria-label={`Prise ${name}`}>
    <header><h3>{take?.metadata.label??`Prise ${name}`}</h3>
      <button type="button" className="secondary-button" disabled={!!controller.disabledReason} onClick={()=>controller.capture(slot)}>{take?`Remplacer ${name}`:`Capturer ${name}`}</button>
    </header>
    {take?<>
      <img src={take.url} alt={`Capture ${take.metadata.label}`} width={640} height={360}/>
      <label>Nom de la prise {name}<input type="text" defaultValue={take.metadata.label} key={take.metadata.capturedAt} maxLength={80} disabled={controller.busy}
        onBlur={event=>{controller.rename(slot,event.currentTarget.value);event.currentTarget.value=event.currentTarget.value.trim()||take.metadata.label;}}/></label>
      <p>{take.metadata.document.simulationTime.toFixed(3)} s simulées · {take.metadata.document.quality} · {take.metadata.document.emitters.length} source(s) · {(take.metadata.document.controls.flowForces?.length??0)} force(s)</p>
      <button type="button" className="text-button" disabled={controller.busy} onClick={()=>controller.clear(slot)}>Effacer {name}</button>
    </>:<p className="scene-takes__empty">Mettez la scène en pause à l’instant choisi, puis capturez {name}. Fermez cette fenêtre pour préparer l’autre variante.</p>}
  </section>;
}
export function TakeComparisonDialog({controller}:{controller:TakeComparisonController}) {
  const ref=useRef<HTMLDialogElement|null>(null);useNativeDialog(ref,'modal');
  const pair=useMemo(()=>controller.a&&controller.b?compareSceneTakes(controller.a.metadata,controller.b.metadata):null,[controller.a,controller.b]);
  const context=pair?[!pair.sameTime?'Instants différents':null,!pair.sameCamera?'Caméras différentes':null,!pair.sameCanvas?'Canvas différents':null,!pair.sameProfile?'Profils différents':null,!pair.sameBuild?'Builds différents':null].filter(Boolean):[];
  return <dialog ref={ref} className="look-image-comparison scene-takes" aria-labelledby="scene-takes-title" aria-describedby="scene-takes-intro"
    onCancel={event=>{event.preventDefault();controller.close();}} onClick={event=>{if(event.target===event.currentTarget)controller.close();}}>
    <article className="look-image-comparison__dialog">
      <header className="look-image-comparison__header"><div><h2 id="scene-takes-title">Comparer les prises</h2>
        <p id="scene-takes-intro">Deux captures indépendantes, avec leurs paramètres et leur temps simulé. 640 × 360 · 96 pas · seed 17996.</p></div>
        <button type="button" className="look-image-comparison__close secondary-button" onClick={controller.close}>{controller.busy?'Annuler et fermer':'Fermer'}</button>
      </header>
      {controller.error&&<p role="alert">{controller.error}</p>}
      {controller.disabledReason&&<p role="status">{controller.disabledReason}</p>}
      <div className="scene-takes__pair"><TakeSlot slot="a" take={controller.a} controller={controller}/><TakeSlot slot="b" take={controller.b} controller={controller}/></div>
      {pair&&<section aria-label="Écarts entre les prises" className="scene-takes__differences">
        <h3>{pair.differences.length} paramètre(s) différent(s)</h3>
        <p>{context.length?context.join(' · '):'Même instant, cadrage, canvas et profil.'}</p>
        <details><summary>Voir les paramètres modifiés</summary>
          <table><thead><tr><th>Paramètre</th><th>A</th><th>B</th></tr></thead><tbody>{pair.differences.map(row=><tr key={row.path}><th scope="row">{row.path}</th><td>{row.a}</td><td>{row.b}</td></tr>)}</tbody></table>
        </details>
      </section>}
      <footer className="look-image-comparison__footer">
        <button type="button" className="secondary-button" disabled={!controller.a||!!controller.disabledReason} onClick={controller.matchCameraA}>Reprendre le cadrage de A</button>
        <button type="button" className="primary-button" disabled={!pair||controller.busy} onClick={controller.download}>Exporter les prises ZIP</button>
      </footer>
      <p className="scene-takes__note">Images conservées pendant cette session. L’export contient les PNG et leurs paramètres ; l’état de simulation et les fichiers de modèles ne sont pas inclus.</p>
    </article>
  </dialog>;
}
