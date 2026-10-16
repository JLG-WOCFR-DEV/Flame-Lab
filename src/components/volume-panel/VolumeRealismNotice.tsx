import { volumeRealismOption, type VolumeRealismResolution } from '../../interactions/realism';

/** A saved request remains visible even when only its visual fallback can run. */
export function VolumeRealismNotice({ realism }: { realism?: VolumeRealismResolution }) {
  if (!realism?.fallbackReason) return null;
  return (
    <p className="panel-realism-notice" role="status" aria-label="Modèle demandé et modèle actif">
      Demandé : <strong>{volumeRealismOption(realism.requested).label}</strong>.
      {' '}Actif : <strong>{volumeRealismOption(realism.active).label}</strong>.
      {' '}Le modèle demandé est en préparation ; la scène conserve ce choix.
    </p>
  );
}
