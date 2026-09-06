import { useState, type ReactNode } from 'react';
import { ProfilerJournal } from './ProfilerJournal';

export interface WorkbenchProfilerDrawerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

type DrawerTab = 'sessions' | 'journal';

export function WorkbenchProfilerDrawer({
  open,
  onClose,
  children,
}: WorkbenchProfilerDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('sessions');
  return (
    <section
      className="workbench-drawer"
      data-open={open ? 'true' : 'false'}
      aria-label="Drawer profiler"
      hidden={!open}
    >
      <div className="workbench-drawer__chrome">
        <div>
          <p className="workbench-drawer__kicker">Workbench</p>
          <h2>Profiler</h2>
        </div>
        <div className="workbench-drawer__actions">
          <div className="workbench-drawer__tabs" role="tablist" aria-label="Sections profiler">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sessions'}
              data-active={tab === 'sessions' ? 'true' : 'false'}
              onClick={() => setTab('sessions')}
            >
              Sessions
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'journal'}
              data-active={tab === 'journal' ? 'true' : 'false'}
              onClick={() => setTab('journal')}
            >
              Journal
            </button>
          </div>
          <p className="workbench-drawer__hint">
            Hors du viewport · aucun readback ajouté.
          </p>
          <button type="button" className="secondary-button" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
      <div className="workbench-drawer__body">
        <div
          className="workbench-drawer__session"
          id="workbench-profiler-slot"
          hidden={tab !== 'sessions'}
        >
          {children}
        </div>
        {tab === 'journal' && <ProfilerJournal />}
      </div>
    </section>
  );
}
