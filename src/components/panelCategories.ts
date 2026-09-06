import type { PanelIconName } from './ControlPrimitives';

export type PanelCategoryId =
  | 'principal'
  | 'view'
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
  { id: 'principal', label: 'Qualité', hint: 'Profil 3D · domaine · fichiers', icon: 'speed' },
  { id: 'view', label: 'Vue', hint: 'Fond · aides de scène', icon: 'eye' },
  { id: 'emitters', label: 'Sélection', hint: 'Matière · source VFX', icon: 'flame' },
  { id: 'simulation', label: 'Fluide', hint: 'Physique', icon: 'wind' },
  { id: 'look', label: 'Rendu', hint: 'Raymarch · feu · lumière', icon: 'spark' },
  { id: 'solids', label: 'Solides', hint: 'Collisions', icon: 'cube' },
  { id: 'lab', label: 'Labo', hint: 'Diagnostics', icon: 'beaker' },
] as const;

export const PLANAR_PANEL_CATEGORIES: readonly PanelCategory[] = [
  { id: 'principal', label: 'Source', hint: 'Obstacle', icon: 'flame' },
  { id: 'view', label: 'Vue', hint: 'Fond du viewport', icon: 'eye' },
  { id: 'simulation', label: 'Fluide', hint: 'Physique', icon: 'wind' },
  { id: 'look', label: 'Rendu', hint: 'Exposition', icon: 'spark' },
  { id: 'lab', label: 'Solveur', hint: 'Multigrille', icon: 'speed' },
] as const;
