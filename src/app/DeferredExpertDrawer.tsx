import { useEffect, useState, type ComponentProps, type ComponentType } from 'react';
import type { ExpertDrawer } from './ExpertDrawer.tsx';
import { useStudioDialog } from './useStudioDialog.ts';

type Props = ComponentProps<typeof ExpertDrawer>;

/** Keep the drawer mounted after first use, including its selected group. */
export function DeferredExpertDrawer(props: Props) {
  const [Drawer, setDrawer] = useState<ComponentType<Props> | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!props.open || Drawer) return;
    let active = true;
    void import('./ExpertDrawer.tsx').then(
      (module) => { if (active) setDrawer(() => module.ExpertDrawer); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [props.open, Drawer]);
  if (Drawer) return <Drawer {...props} />;
  return <ExpertDrawerFallback open={props.open} error={error} onClose={props.onClose} />;
}

/**
 * Same modal semantics and focus handling as the real drawer while its chunk
 * loads or after the import failed. Closed, it still carries the id that the
 * Expert button's aria-controls points to.
 */
function ExpertDrawerFallback({ open, error, onClose }: { open: boolean; error: boolean; onClose: () => void }) {
  const dialog = useStudioDialog(open);
  return <dialog ref={dialog} id="expert-drawer" className="expert-drawer" aria-labelledby="expert-fallback-title"
    aria-busy={!error} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><div><h2 id="expert-fallback-title">Réglages Expert</h2>
      <p role="status">{error ? 'Réglages indisponibles.' : 'Préparation des réglages…'}</p></div>
    </header>
    <footer className="expert-footer">
      {error && <button type="button" onClick={() => location.reload()}>Recharger le studio</button>}
      <button type="button" onClick={onClose} autoFocus>Fermer</button>
    </footer>
  </dialog>;
}
