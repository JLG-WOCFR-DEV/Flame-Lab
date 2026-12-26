import { useEffect, useRef } from 'react';
import type { ClipFormat } from './clipFrame.ts';
import { Icon } from './Icon.tsx';
import type { useClipRecording } from './useClipRecording.ts';

const FORMATS: readonly { id: ClipFormat; label: string }[] = [{ id: 'large', label: 'Clip large, 16:9' }, { id: 'vertical', label: 'Clip vertical, 9:16' }];
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** C232a: the keys under the viewfinder: shape, record, close. During a take, only the stop and the time. */
export function ClipFinder({ clip, muted, onClose }: { clip: ReturnType<typeof useClipRecording>; muted: boolean; onClose: () => void }) {
  const record = useRef<HTMLButtonElement>(null);
  const open = clip.format !== null, taking = clip.phase !== 'cadre';
  useEffect(() => { if (open) record.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => {
    if (!open || taking) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!open) return null;
  return <div className="clip-keys surface" role="group" aria-label="Clip">
    {!taking && FORMATS.map(({ id, label }) => <button key={id} type="button" aria-pressed={clip.format === id} aria-label={label} title={label} onClick={() => clip.shape(id)}>
      <span className={`clip-shape clip-shape--${id}`} aria-hidden="true" /></button>)}
    <button ref={record} type="button" className="clip-record" data-on={taking || undefined} disabled={clip.phase === 'fin'} aria-label={taking ? 'Arrêter le clip' : 'Filmer'} title={taking ? 'Arrêter et garder le clip' : 'Filmer, avec le son'}
      onClick={taking ? clip.stop : clip.start}><span aria-hidden="true" /></button>
    {taking && <output className="clip-time" aria-label="Durée du clip">{clock(clip.seconds)}</output>}
    {muted && <span className="clip-muted" role="img" aria-label="Le son du studio est coupé : le clip sera muet" title="Le son du studio est coupé : le clip sera muet"><Icon name="muted" size={18} /></span>}
    {!taking && clip.keep && <button type="button" aria-label="Enregistrer le dernier clip" title="Enregistrer le dernier clip" onClick={clip.keep}><Icon name="save" size={18} /></button>}
    {!taking && <button type="button" aria-label="Fermer le viseur" title="Fermer le viseur (Échap)" onClick={onClose}><Icon name="close" size={18} /></button>}
    <span className="sr-only" role="status">{taking ? 'Clip en cours.' : ''}</span>
  </div>;
}
