import type {VolumeEmitterInstanceInfo,VolumeEmitterSettings} from '../../types';
import {materialVfxProfile,MATERIAL_VFX_SOURCE_METHOD} from '../../interactions/woodVfxSource';

export function VolumeMaterialConsumption({emitter,disabled,onChange}:{
  emitter:VolumeEmitterInstanceInfo;disabled:boolean;onChange(patch:Partial<VolumeEmitterSettings>):void;
}){
  const source=emitter.settings.woodVfxSource;
  const profile=materialVfxProfile(emitter.material,emitter.model.boundsSize.map((size,i)=>Math.abs(size*emitter.transform.scale[i])));
  const compatible=Boolean(profile)&&!emitter.settings.directionalSource&&!emitter.settings.floorFilmSource&&emitter.model.selectedPrimitiveIds.length>0;
  const object=source?.method===MATERIAL_VFX_SOURCE_METHOD,legacy=Boolean(source)&&!object;
  const duration=(source??profile)?.burnSeconds??0;
  const prepare=()=>{if(profile)onChange({woodVfxSource:profile,timelineEnabled:false});};
  return <div className="selection-inspector__consumption">
    {!legacy&&<label className="toggle-row">
      <span>Consommation visuelle</span>
      <input type="checkbox" checked={object} disabled={disabled||!compatible} aria-describedby="selection-consumption-note"
        onChange={event=>event.currentTarget.checked?prepare():onChange({woodVfxSource:undefined})}/>
    </label>}
    {source&&<p className="selection-inspector__runtime-note" data-consumption-stock="true">
      Combustible visuel : {Math.round((emitter.woodVfxStockFraction??0)*100)} %
    </p>}
    {source&&<button type="button" className="text-button" disabled={disabled||!compatible} onClick={prepare}>
      {legacy?'Préparer une réserve pour l’objet':'Repréparer la consommation'}
    </button>}
    <p id="selection-consumption-note" className="selection-inspector__description">
      {compatible
        ? `${duration.toLocaleString('fr-FR',{maximumFractionDigits:1})} s de réserve visuelle selon la matière et la taille à la préparation. Repréparer remet l’objet froid à sa charge initiale.`
        : 'Sélectionnez des surfaces en bois, tissu ou plastique simplifié, sans source directionnelle ni film au sol.'}
      {' '}Noircissement et braises prescrits, sans transfert de chaleur simulé.
    </p>
  </div>;
}
