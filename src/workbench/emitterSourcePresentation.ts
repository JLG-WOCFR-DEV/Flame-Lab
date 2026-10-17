import type { VolumeEmitterInstanceInfo } from '../types';
import {MATERIAL_VFX_SOURCE_METHOD} from '../interactions/woodVfxSource';

const LIFECYCLE_LABELS = {
  off: 'Éteint', igniting: 'Allumage', burning: 'Actif', extinguishing: 'Décroissance',
} as const;

/** Present the finite film's observed stock state independently of its safety timeline. */
export function emitterSourcePresentation(item: VolumeEmitterInstanceInfo) {
  if (item.settings.directionalSource) {
    const source = item.settings.directionalSource;
    const burning = item.lifecycle === 'burning' || item.lifecycle === 'igniting';
    return { burning, state: item.lifecycle, label: burning ? 'Source active' : item.lifecycle === 'extinguishing' ? 'Source en décroissance' : 'Source arrêtée',
      meta: `${source.speed.toLocaleString('fr-FR')} m/s · ${source.sweep ? 'balayage' : 'direction fixe'}`,
      action: burning ? 'Couper la source VFX' : 'Activer la source VFX', ignitionUnavailable: false };
  }
  if (item.settings.woodVfxSource) {
    const phase = item.woodVfxPhase ?? 'unavailable';
    const burning = phase === 'burning';
    if(item.settings.woodVfxSource.method===MATERIAL_VFX_SOURCE_METHOD){
      const labels={cold:'Objet froid',burning:'Consommation visuelle',embers:'Braises',spent:'Objet refroidi',stopped:'Consommation arrêtée',unavailable:'Préparation requise'};
      return {burning,state:burning?item.lifecycle:'off',label:labels[phase],
        meta:`Combustible visuel : ${Math.round((item.woodVfxStockFraction??0)*100)} %`,
        action:burning?'Arrêter la consommation':'Allumer',ignitionUnavailable:phase==='unavailable'||!burning&&(item.woodVfxStockFraction??0)<=1e-8};
    }
    const labels = { cold: 'Bois froid', burning: 'Chauffe progressive', embers: 'Braises',
      spent: 'Bois refroidi', stopped: 'Chauffe arrêtée', unavailable: 'Bois indisponible' } as const;
    return { burning, state: burning ? item.lifecycle : 'off', label: labels[phase],
      meta: `Réserve VFX ${Math.round((item.woodVfxStockFraction ?? 0) * 100)} %`,
      action: burning ? 'Arrêter la chauffe' : 'Allumer', ignitionUnavailable: phase !== 'cold' && !burning };
  }
  if (!item.settings.floorFilmSource) {
    const burning = item.lifecycle === 'burning' || item.lifecycle === 'igniting';
    return { burning, state: item.lifecycle, label: LIFECYCLE_LABELS[item.lifecycle],
      meta: `${item.allocatedSampleCount.toLocaleString('fr-FR')} pts`,
      action: burning ? 'Couper la source VFX' : 'Allumer', ignitionUnavailable: false };
  }
  const unavailable = item.floorFilmSourceState === 'unavailable' || item.floorFilmSourceState === undefined;
  const burning = !unavailable && item.floorFilmSourceState === 'active';
  const cold = !unavailable && !burning && !item.timelineIgniteTriggered && item.lifecycle === 'off';
  return { burning, state: burning ? item.lifecycle === 'igniting' ? 'igniting' : 'burning' : 'off',
    label: unavailable ? 'Film indisponible' : cold ? 'Stock froid' : burning ? 'Front actif' : 'Front arrêté',
    meta: item.floorFilmStockFraction === undefined ? 'Film fini · sol fixe' : `Réserve VFX ${Math.round(item.floorFilmStockFraction * 100)} %`,
    action: burning ? 'Arrêter le front' : 'Allumer localement',
    ignitionUnavailable: unavailable || (!burning && !cold) };
}
