import { useEffect, useState } from 'react';
import { getConsoleDiagnostics } from '../diagnostics/consoleDiagnostics';
import { getRuntimeEvents } from '../diagnostics/runtimeProfiler';

/**
 * Read-only CPU journal for the profiler drawer.
 * Polls only while mounted (drawer open). No GPU, no readback.
 */
export function ProfilerJournal() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const events = getRuntimeEvents({ limit: 24 });
  const logs = getConsoleDiagnostics({ limit: 16 });
  void now;

  return (
    <div className="profiler-journal">
      <section aria-label="Événements runtime">
        <h3>Événements</h3>
        {events.length === 0 ? (
          <p className="control-note">Aucun événement runtime dans cette session.</p>
        ) : (
          <ol>
            {events.slice().reverse().map((event) => (
              <li key={event.id}>
                <span>{event.capturedAt.slice(11, 19)}</span>
                <strong>{event.kind}</strong>
                <small>{event.message}</small>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section aria-label="Console filtrée">
        <h3>Journal</h3>
        {logs.length === 0 ? (
          <p className="control-note">Aucune erreur ou avertissement Flame Lab.</p>
        ) : (
          <ol>
            {logs.slice().reverse().map((entry) => (
              <li key={entry.id} data-level={entry.level}>
                <span>{entry.capturedAt.slice(11, 19)}</span>
                <strong>{entry.level}</strong>
                <small>{entry.message}</small>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
