import type { PanelIconName } from './ControlPrimitives';

export type PanelCategoryId =
  | 'principal'
  | 'emitters'
  | 'simulation'
  | 'look'
  | 'solids'
  | 'lab';

export interface PanelCategory {
  id: PanelCategoryId;
  label: string;
  hint: string;
  icon: PanelIconName;
}

export const VOLUME_PANEL_CATEGORIES: readonly PanelCategory[] = [
  { id: 'principal', label: 'Scène', hint: 'Fichier · qualité', icon: 'scene' },
  { id: 'emitters', label: 'Émetteurs', hint: 'Sources · allumage', icon: 'flame' },
  { id: 'simulation', label: 'Fluide', hint: 'Physique', icon: 'wind' },
  { id: 'look', label: 'Rendu', hint: 'Feu · lumière', icon: 'eye' },
  { id: 'solids', label: 'Solides', hint: 'Collisions', icon: 'shield' },
  { id: 'lab', label: 'Labo', hint: 'Diagnostics', icon: 'beaker' },
] as const;

export const PLANAR_PANEL_CATEGORIES: readonly PanelCategory[] = [
  { id: 'principal', label: 'Source', hint: 'Obstacle', icon: 'flame' },
  { id: 'simulation', label: 'Fluide', hint: 'Physique', icon: 'wind' },
  { id: 'look', label: 'Rendu', hint: 'Exposition', icon: 'eye' },
  { id: 'lab', label: 'Solveur', hint: 'Multigrille', icon: 'speed' },
] as const;
