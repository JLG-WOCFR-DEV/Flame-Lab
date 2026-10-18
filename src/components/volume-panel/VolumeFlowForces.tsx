import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createAuthoredFlowForce, MAX_AUTHORED_FLOW_FORCES, parseAuthoredFlowForces } from '../../volume/authoredFlowForces';
import type { AuthoredFlowForce, FlowForceKind } from '../../volume/authoredFlowForces';
import type { VolumeControls } from '../../types';
import type { VolumeControlChange } from '../volumePanelShared';
const AXES = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]] as const;
const AXIS_LABELS = ['Droite','Gauche','Haut','Bas','Avant','Arrière'];
export function VolumeFlowForces({controls,onChange,disabled=false}:{controls:VolumeControls;onChange:VolumeControlChange;disabled?:boolean}) {
  const forces=controls.flowForces ?? [];
  const [selected,setSelected]=useState('');
  const [kind,setKind]=useState<FlowForceKind>('vortex');
  const [error,setError]=useState('');
  const help=useId(),errorId=useId();
  const addButton=useRef<HTMLButtonElement>(null);
  const focusAfterDelete=useRef(false);
  useLayoutEffect(()=>{
    if(!focusAfterDelete.current)return;
    focusAfterDelete.current=false;
    if(!disabled)addButton.current?.focus();
  },[forces.length,disabled]);
  const force=forces.find(f=>f.id===selected) ?? forces[0];
  const commit=(next:AuthoredFlowForce[])=>{
    if(disabled)return false;
    try {onChange('flowForces',parseAuthoredFlowForces(next));setError('');return true;}
    catch {setError('Valeur hors limites. La force conserve ses réglages précédents.');return false;}
  };
  const patch=(change:Partial<AuthoredFlowForce>)=>{
    if(force)commit(forces.map(f=>f.id===force.id?{...f,...change}:f));
  };
  const number=(label:string,key:'radius'|'strength'|'start'|'duration',minimum:number,maximum:number)=>force && (
    <label className="select-row" key={key}><span>{label}</span>
      <input type="number" value={force[key]} min={minimum} max={maximum} step={(key==='start'||key==='duration') ? 0.05 : 0.1}
        aria-describedby={`${help} ${errorId}`} onChange={e=>patch({[key]:e.currentTarget.valueAsNumber})} />
    </label>
  );
  return <fieldset disabled={disabled} className="flow-forces" aria-describedby={help}>
    <legend>Forces</legend>
    <div className="flow-force-add">
      <label><select aria-label="Type de force à ajouter" value={kind} onChange={e=>setKind(e.currentTarget.value as FlowForceKind)}>
        <option value="wind">Vent</option><option value="vortex">Vortex</option><option value="impulse">Impulsion</option>
      </select></label>
      <button ref={addButton} type="button" disabled={forces.length>=MAX_AUTHORED_FLOW_FORCES} onClick={()=>{
        const next=createAuthoredFlowForce(kind,`force-${crypto.randomUUID()}`);
        if(commit([...forces,next]))setSelected(next.id);
      }}>Ajouter une force</button>
    </div>
    <p id={help} className="control-note control-note--compact">{forces.length ? 'Forces VFX en coordonnées monde. Leur calendrier suit le temps simulé ; la pause le suspend.' : 'Vent, rotation ou souffle ponctuel pour façonner le panache.'} {forces.length>=8 && 'Limite de huit forces atteinte.'}</p>
    {force && <>
      <label className="select-row"><span>Force sélectionnée</span><select value={force.id} onChange={e=>setSelected(e.currentTarget.value)}>
        {forces.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
      </select></label>
      <label className="select-row"><span>Nom de la force</span><input value={force.name} maxLength={80} aria-describedby={errorId} onChange={e=>patch({name:e.currentTarget.value})} /></label>
      <label className="select-row"><span>Force activée</span><input type="checkbox" checked={force.enabled} onChange={e=>patch({enabled:e.currentTarget.checked})} /></label>
      <div className="flow-force-vector" role="group" aria-label="Centre de la force en mètres">
        {['X','Y','Z'].map((axis,k)=><label key={axis}><span>{axis}</span><input type="number" min={-10000} max={10000} step={.1} value={force.center[k]} aria-label={`Centre ${axis} de la force`} aria-describedby={errorId} onChange={e=>{
          const center:[number,number,number]=[...force.center];center[k]=e.currentTarget.valueAsNumber;patch({center});
        }} /></label>)}
      </div>
      {force.kind!=='impulse' && <label className="select-row"><span>{force.kind==='vortex'?'Axe de rotation':'Direction du vent'}</span><select value={String(AXES.findIndex(axis=>axis.every((v,k)=>Math.abs(v-force.axis[k])<1e-6)))} onChange={e=>patch({axis:[...AXES[Number(e.currentTarget.value)]]})}>
        <option value="-1" disabled>Direction de la scène</option>{AXIS_LABELS.map((label,k)=><option key={label} value={k}>{label}</option>)}
      </select></label>}
      {number('Rayon (m)','radius',.1,100)}
      {number(force.kind==='vortex'?'Rotation (s⁻²)':force.kind==='wind'?'Accélération (m/s²)':'Souffle (m/s)','strength',-20,20)}
      {number(force.kind==='impulse'?'À (s simulées)':'Début (s simulées)','start',0,86400)}
      {force.kind!=='impulse' && number('Durée (s)','duration',.01,3600)}
      <button type="button" className="secondary-button" onClick={()=>{focusAfterDelete.current=true;if(!commit(forces.filter(f=>f.id!==force.id)))focusAfterDelete.current=false;}}>Supprimer la force</button>
    </>}
    <p id={errorId} role="status" className="control-note control-note--compact">{error}</p>
  </fieldset>;
}
