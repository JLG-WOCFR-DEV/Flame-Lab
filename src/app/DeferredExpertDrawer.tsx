import { useEffect, useState, type ComponentProps, type ComponentType } from 'react';
import type { ExpertDrawer } from './ExpertDrawer.tsx';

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
  if (!props.open) return null;
  return <div className="action-notice" role="status">
    {error ? <>Réglages indisponibles. <button type="button" onClick={() => location.reload()}>Recharger le studio</button></> : 'Préparation des réglages…'}
    <button type="button" onClick={props.onClose}>Fermer</button>
  </div>;
}
