import { useEffect, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { whereIsFire, type RescueView } from '../core/rescue.ts';
import { Icon } from './Icon.tsx';
import { useActionKey } from './PyroPanel.tsx';

/** How often the page looks at the rescue (ms); the core counts the house less often than that. */
const LOOK_MS = 200;
/** The rule of the game stays on screen for the first seconds of the fire (simulated s). */
const RULE_SECONDS = 4.5;
/** Height of the eaves of the house (m). */
const EAVES = 0.62;

export function rescueMessage(view: RescueView, camera: readonly [number, number, number]): string {
  if (view.phase === 'won') return 'Cabane sauvée !';
  if (view.phase === 'lost') return 'La cabane est perdue';
  if (view.empty) return 'Arrosoir vide : relâchez';
  if (view.seconds < RULE_SECONDS) return 'Éteignez tout, des brandons arrivent';
  const where = view.hottest && whereIsFire(view.hottest, [...camera], EAVES);
  return where?.endsWith('derrière') ? `Feu ${where}` : '';
}

/** C203: the button that starts the rescue, then what is left of the house, then the result. */
export function RescuePanel({ coreRef, shortcutsEnabled, onStart }: {
  coreRef: RefObject<FlameEngine | null>; shortcutsEnabled: boolean; onStart: () => void;
}) {
  const [view, setView] = useState<RescueView | null>(null);
  const [message, setMessage] = useState('');
  const running = view?.phase === 'running';
  useEffect(() => {
    const timer = setInterval(() => {
      const core = coreRef.current;
      if (!core) return;
      // Asked here, between two frames; a lost device or a closed studio simply gives no answer.
      // C209: without a rescue too, the count says when a part of the house falls (its sound).
      void core.countHouse?.().catch(() => undefined);
      const next = core.rescue ?? null;
      setView(next);
      if (!next) return;
      const p = core.camera.position;
      setMessage(rescueMessage(next, [p.x, p.y, p.z]));
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [coreRef]);
  const start = () => {
    const core = coreRef.current;
    if (!core?.startRescue?.()) return;
    onStart();
    setView(core.rescue ?? null);
    setMessage(core.rescue ? rescueMessage(core.rescue, [0, 0, 1]) : '');
  };
  useActionKey('b', shortcutsEnabled && !running, start);
  const percent = view ? Math.round(view.sound * 100) : 100;
  return <div className="rescue" data-phase={view?.phase}>
    {view && <div className="rescue-state surface">
      <Icon name="house" size={20} />
      <span className="rescue-gauge" role="meter" aria-label="Cabane intacte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></span>
      <strong>{percent} %</strong>
      <span className="rescue-message" role="status" aria-live="polite">{message}</span>
    </div>}
    {!running && <button type="button" className="detonate-cta" aria-keyshortcuts="B" onClick={start}>{view ? 'Rejouer' : 'Sauver la cabane'} <kbd>B</kbd></button>}
  </div>;
}
