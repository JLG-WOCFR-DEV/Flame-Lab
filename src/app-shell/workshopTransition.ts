import { useCallback, useRef, useState, type SetStateAction } from 'react';
import type { PlanarLabMode } from '../components/LiquidLab';
import type { BackendMode, RuntimeStatus, VolumeFieldMigrationMode } from '../types';

export type WorkshopId = 'flame' | 'volume' | 'liquid';

export interface WorkshopChoice {
  id: WorkshopId;
  label: string;
  accessibleName: string;
}

export const WORKSHOP_CHOICES: readonly WorkshopChoice[] = [
  { id: 'flame', label: 'Flamme 2D', accessibleName: 'Atelier Flamme 2D' },
  { id: 'volume', label: 'Volume 3D', accessibleName: 'Atelier Volume 3D' },
  { id: 'liquid', label: 'Liquides expérimentaux', accessibleName: 'Atelier Liquides expérimentaux' },
];

export function currentWorkshop(backend: BackendMode, planarLabMode: PlanarLabMode): WorkshopId {
  if (backend === 'volume3d') return 'volume';
  return planarLabMode === 'liquid' ? 'liquid' : 'flame';
}

function volumeFieldSentence(mode: VolumeFieldMigrationMode, direction: 'leave' | 'return'): string {
  if (mode === 'stretch') {
    return direction === 'leave'
      ? 'Les champs GPU du volume sont inclus dans l’instantané (migration étirée, plus proche voisin).'
      : 'Les champs GPU du volume reprennent l’instantané étiré (plus proche voisin).';
  }
  if (mode === 'conservative') {
    return direction === 'leave'
      ? 'Les champs GPU du volume sont inclus dans l’instantané (masse de fumée, migration conservative).'
      : 'Les champs GPU du volume reprennent l’instantané de masse de fumée (migration conservative).';
  }
  return direction === 'leave'
    ? 'Les champs GPU du volume ne sont pas dans l’instantané et redémarrent au retour.'
    : 'Les champs GPU du volume redémarrent depuis la scène restaurée.';
}

const VOLUME_DOCUMENT_KEPT = 'Le document logique Volume est conservé pour le retour.';
const VOLUME_DOCUMENT_RESTORED = 'Le document Volume en cache est restauré, ou la scène par défaut s’il n’y a pas de cache.';
const LIQUID_SCENE_KEPT = 'La scène liquide logique est conservée. Ses champs GPU repartent de cette scène.';
const LIQUID_SCENE_UNMOUNTED = 'La scène liquide logique est conservée. Le laboratoire est démonté : le pas en cours et les commandes tenues sont annulés, et les champs GPU repartiront de cette scène au retour.';
const FLAME_FIELDS = 'Le viewport flamme 2D ne conserve pas de document de champs.';

export function workshopStatusMessage(
  from: WorkshopId,
  to: WorkshopId,
  fieldMigrationMode: VolumeFieldMigrationMode,
): string {
  const name = WORKSHOP_CHOICES.find((choice) => choice.id === to)?.accessibleName ?? 'Atelier';
  const parts = [`${name}.`];
  if (from === 'volume') {
    parts.push(VOLUME_DOCUMENT_KEPT, volumeFieldSentence(fieldMigrationMode, 'leave'));
  }
  if (to === 'volume') {
    parts.push(VOLUME_DOCUMENT_RESTORED, volumeFieldSentence(fieldMigrationMode, 'return'));
  }
  if (to === 'liquid') parts.push(LIQUID_SCENE_KEPT);
  if (from === 'liquid') parts.push(LIQUID_SCENE_UNMOUNTED);
  if (from === 'flame' || to === 'flame') parts.push(FLAME_FIELDS);
  return parts.join(' ');
}

/** Keeps the workshop sentence ahead of the next runtime status, then lets later messages through. */
export function reduceStatusWithWorkshopNotice(
  previous: RuntimeStatus,
  update: SetStateAction<RuntimeStatus>,
  noticeRef: { current: string | null },
): RuntimeStatus {
  const next = typeof update === 'function' ? update(previous) : update;
  const notice = noticeRef.current;
  if (!notice) return next;
  if (next.message === notice || next.message.startsWith(`${notice} `)) return next;
  if (next.phase === 'error') {
    noticeRef.current = null;
    return next;
  }
  const message = `${notice} ${next.message}`;
  if (next.phase === 'ready') noticeRef.current = null;
  return { phase: next.phase, message };
}

const INITIAL_RUNTIME_STATUS: RuntimeStatus = {
  phase: 'initializing',
  message: 'Initialisation du GPU…',
};

export function useAnnouncedRuntimeStatus(initial: RuntimeStatus = INITIAL_RUNTIME_STATUS) {
  const [status, setStatusState] = useState(initial);
  const workshopNoticeRef = useRef<string | null>(null);
  const setStatus = useCallback((update: SetStateAction<RuntimeStatus>) => {
    setStatusState((previous) => reduceStatusWithWorkshopNotice(previous, update, workshopNoticeRef));
  }, []);
  const holdWorkshopNotice = useCallback((message: string) => {
    workshopNoticeRef.current = message;
  }, []);
  return { status, setStatus, holdWorkshopNotice };
}
