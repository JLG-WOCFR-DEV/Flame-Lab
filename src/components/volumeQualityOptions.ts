import type { VolumeQuality } from '../types';

export interface VolumeQualityOption {
  id: VolumeQuality;
  label: string;
  compactLabel: string;
  title: string;
}

/**
 * Outcome-first labels shared by the app bar and the persistent panel switcher.
 * The stable serialized ids remain low / safe / balanced / reference / high.
 */
export const VOLUME_QUALITY_OPTIONS: readonly VolumeQualityOption[] = [
  {
    id: 'low',
    label: 'Économe',
    compactLabel: 'Économe',
    title: 'Économe · petite grille, sans IBL ni film TSL au sol, taches CPU, pour machines limitées',
  },
  {
    id: 'safe',
    label: 'Fluide',
    compactLabel: 'Fluide',
    title: 'Fluide · priorité à l’interaction, ombres volumétriques simplifiées',
  },
  {
    id: 'balanced',
    label: 'Équilibré',
    compactLabel: 'Équil.',
    title: 'Équilibré · meilleur corps de flamme, coût GPU intermédiaire',
  },
  {
    id: 'reference',
    label: 'Détaillé',
    compactLabel: 'Détail',
    title: 'Détaillé · haute fidélité, plutôt pour inspection ou capture',
  },
  {
    id: 'high',
    label: 'Cinéma',
    compactLabel: 'Cinéma',
    title: 'Cinéma · qualité maximale, coût GPU très élevé',
  },
] as const;
