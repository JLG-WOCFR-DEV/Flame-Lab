import type { DebugView, VolumeDebugView } from '../types';
import { VOLUME_DEBUG_VIEW_LABELS } from './volumeControlConfig';
import { debugViewShortcutHint } from './debugViewCycle';

interface DebugLegendDefinition {
  label: string;
  unit: string;
  range: string;
  zero: string;
  saturation: string;
  source: string;
  scale: 'sequential' | 'signed' | 'direction' | 'categorical';
}

const PLANAR_LABELS: Record<DebugView, string> = {
  beauty: 'Rendu final',
  velocity: 'Vitesse MAC',
  fuel: 'Fuel',
  temperature: 'Température',
  oxygen: 'Oxygène',
  soot: 'Suie',
  pressure: 'Pression',
  divergence: 'Divergence',
  obstacle: 'SDF obstacle',
  cfl: 'Vitesse max CFL',
};

const PLANAR_LEGENDS: Record<Exclude<DebugView, 'beauty'>, Omit<DebugLegendDefinition, 'label'>> = {
  velocity: { unit: 'cellules/s', range: 'direction RGB · norme relative', zero: 'sombre', saturation: '≈ cible CFL', source: 'faces U/V centrées', scale: 'direction' },
  fuel: { unit: 'fraction', range: '0 → 1', zero: 'noir', saturation: '1', source: 'scalaire fuel BFECC', scale: 'sequential' },
  temperature: { unit: 'unité modèle', range: '0 → 2,4', zero: 'noir', saturation: '≥ 2,4', source: 'scalaire température', scale: 'sequential' },
  oxygen: { unit: 'fraction', range: '0 → 1', zero: 'noir', saturation: '1', source: 'scalaire oxygène', scale: 'sequential' },
  soot: { unit: 'fraction', range: '0 → 1', zero: 'noir', saturation: '1', source: 'scalaire suie', scale: 'sequential' },
  pressure: { unit: 'unité solveur', range: '−8,3 → +8,3', zero: 'sombre', saturation: '|p| ≥ 8,3', source: 'pression multigrille', scale: 'signed' },
  divergence: { unit: 's⁻¹ relatif', range: '−5,6 → +5,6', zero: 'sombre', saturation: '|div| ≥ 5,6', source: 'divergence pré-projection', scale: 'signed' },
  obstacle: { unit: 'UV domaine', range: 'intérieur / frontière / fluide', zero: 'frontière', saturation: 'catégories', source: 'SDF analytique', scale: 'categorical' },
  cfl: { unit: 'Courant', range: '0 → 1+', zero: 'bleu', saturation: '≥ 1', source: 'maximum GPU 1 × 1', scale: 'sequential' },
};

const VOLUME_LEGENDS: Record<Exclude<VolumeDebugView, 'beauty'>, Omit<DebugLegendDefinition, 'label'>> = {
  density: { unit: 'densité modèle', range: '0 → 1/gain', zero: 'noir', saturation: 'densité × gain ≥ 1', source: 'dye.r', scale: 'sequential' },
  temperature: { unit: 'température modèle', range: '0 → 1/gain', zero: 'noir', saturation: 'température × gain ≥ 1', source: 'dye.g', scale: 'sequential' },
  fuel: { unit: 'scalaire visuel', range: '0 → 8/gain', zero: 'noir', saturation: 'fuel × gain / 8 ≥ 1', source: 'dye.a · réaction visuelle v1', scale: 'sequential' },
  age: { unit: 'âge normalisé', range: '0 → 5,6/gain', zero: 'bleu sombre', saturation: 'âge × gain × 0,18 ≥ 1', source: 'dye.b', scale: 'sequential' },
  velocity: { unit: 'unités monde/s', range: 'direction RGB · norme', zero: 'noir', saturation: '≈ 5,6/gain', source: 'velocityA.xyz', scale: 'direction' },
  pressure: { unit: 'unité solveur', range: 'signé · gain × 6', zero: 'sombre', saturation: '|p| × gain × 6 ≥ 1', source: 'pressureA.r', scale: 'signed' },
  divergence: { unit: 's⁻¹ relatif', range: 'signé · gain × 12', zero: 'sombre', saturation: '|div| × gain × 12 ≥ 1', source: 'divergence.r', scale: 'signed' },
  curl: { unit: 'bruit vectoriel', range: 'direction RGB · norme', zero: 'noir', saturation: 'norme × gain × 0,08', source: 'curlNoise.xyz', scale: 'direction' },
  solid: { unit: 'fraction RGBA8', range: 'intérieur / frontière', zero: 'fluide', saturation: '1', source: 'occupation + SDF', scale: 'categorical' },
  'solid-surface': { unit: 'masque RGBA8', range: '0 → 1', zero: 'hors surface', saturation: 'surface', source: 'solid.g', scale: 'sequential' },
  'solid-interior': { unit: 'masque RGBA8', range: '0 → 1', zero: 'fluide/surface', saturation: 'intérieur', source: 'solid.r − solid.g', scale: 'sequential' },
  'solid-distance': { unit: 'bande normalisée', range: '−1 → +1', zero: 'surface blanche', saturation: 'bord de bande', source: 'solid.b décodé', scale: 'signed' },
  'solid-normal': { unit: 'vecteur unitaire', range: 'XYZ → RGB', zero: 'non valide', saturation: 'composante ±1', source: 'geometry.rgb + validité.a', scale: 'direction' },
  'solid-aperture': { unit: 'fraction ouverte', range: '+X/+Y/+Z → RGB', zero: 'face fermée', saturation: 'face ouverte', source: 'apertures.rgb', scale: 'direction' },
  'solid-volume': { unit: 'fraction fluide', range: '0 solide → 1 fluide', zero: 'orange', saturation: 'bleu', source: 'apertures.a', scale: 'categorical' },
};

function definitionFor(
  backend: 'planar2d' | 'volume3d',
  planarView: DebugView,
  volumeView: VolumeDebugView,
): DebugLegendDefinition | null {
  if (backend === 'planar2d') {
    if (planarView === 'beauty') return null;
    return { label: PLANAR_LABELS[planarView], ...PLANAR_LEGENDS[planarView] };
  }
  if (volumeView === 'beauty') return null;
  return { label: VOLUME_DEBUG_VIEW_LABELS[volumeView], ...VOLUME_LEGENDS[volumeView] };
}

export function DebugViewLegend({
  backend,
  planarView,
  volumeView,
  slice,
  visible = true,
  onHide,
  onShow,
}: {
  backend: 'planar2d' | 'volume3d';
  planarView: DebugView;
  volumeView: VolumeDebugView;
  slice?: string;
  visible?: boolean;
  onHide?: () => void;
  onShow?: () => void;
}) {
  const definition = definitionFor(backend, planarView, volumeView);
  const shortcutHint = debugViewShortcutHint(backend);
  if (!definition) return null;
  if (!visible) {
    return (
      <button
        type="button"
        className="diagnostic-hud-restore"
        data-tip={`${shortcutHint} · la vue est sauvée avec la scène / les prefs 2D`}
        aria-label="Afficher la légende diagnostic"
        onClick={onShow}
      >
        Légende · {shortcutHint}
      </button>
    );
  }
  return (
    <aside className="diagnostic-hud" data-scale={definition.scale} aria-label={`Légende : ${definition.label}`}>
      <div className="diagnostic-hud__title">
        <span className="diagnostic-hud__kicker">Vue diagnostic</span>
        <strong>{definition.label}</strong>
        {slice && <small>{slice}</small>}
        <small className="diagnostic-hud__shortcut">{shortcutHint}</small>
        {onHide && (
          <button
            type="button"
            className="diagnostic-hud__hide"
            data-tip="Masquer la légende (préférences workbench)"
            aria-label="Masquer la légende"
            onClick={onHide}
          >
            ×
          </button>
        )}
      </div>
      <div className="diagnostic-hud__scale" aria-hidden="true" />
      <dl>
        <div><dt>Unité</dt><dd>{definition.unit}</dd></div>
        <div><dt>Plage</dt><dd>{definition.range}</dd></div>
        <div><dt>Zéro</dt><dd>{definition.zero}</dd></div>
        <div><dt>Saturation</dt><dd>{definition.saturation}</dd></div>
        <div><dt>Source</dt><dd>{definition.source}</dd></div>
      </dl>
    </aside>
  );
}
