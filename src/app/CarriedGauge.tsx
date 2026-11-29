import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';

/**
 * C66 visual tank of the carried tool. The bar follows the core's CPU state on
 * every metrics notification through a DOM ref (no React render per frame, no
 * readback); the accessible value and the status change at most four times a
 * second. All effects are visual.
 */
export function CarriedGauge({ coreRef, ready, onEdit }: { coreRef: RefObject<FlameEngine | null>; ready: boolean; onEdit: (lit: boolean) => void }) {
  const fill = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Veilleuse allumée');
  const [lit, setLit] = useState(true);
  useEffect(() => {
    const core = coreRef.current;
    if (!core || !ready) return;
    let last = 0, percent = -1, text = '', pilot = core.carriedPilot ?? true;
    setLit(pilot);
    return core.onMetrics((metrics) => {
      const state = metrics.carried;
      if (!state) return;
      fill.current?.style.setProperty('transform', `scaleX(${Math.max(0, Math.min(1, state.tank))})`);
      const now = performance.now();
      if (now - last < 250) return;
      last = now;
      const next = Math.round(state.tank * 100);
      if (next !== percent) {
        percent = next;
        meter.current?.setAttribute('aria-valuenow', String(next));
        meter.current?.setAttribute('aria-valuetext', `${next} %`);
      }
      const nextText = state.blocked ? 'Buse contre un obstacle' : state.dry ? 'Réservoir vide · veilleuse seule'
        : state.firing ? (state.pilot ? 'Jet allumé à la veilleuse' : 'Gaz froid, veilleuse éteinte')
          : state.pilot ? 'Veilleuse allumée' : 'Veilleuse éteinte';
      if (nextText !== text) { text = nextText; setStatus(nextText); }
      const nextPilot = core.carriedPilot ?? true;
      if (nextPilot !== pilot) { pilot = nextPilot; setLit(nextPilot); }
    });
  }, [coreRef, ready]);
  const toggle = () => {
    const core = coreRef.current;
    if (!core?.setCarriedPilot) return;
    const next = !(core.carriedPilot ?? true);
    core.setCarriedPilot(next);
    setLit(next);
    onEdit(next);
  };
  return <div className="carried-gauge surface" role="group" aria-label="Lance porté">
    <div ref={meter} className="carried-gauge-meter" role="meter" aria-label="Réservoir visuel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={100} aria-valuetext="100 %">
      <span ref={fill} className="carried-gauge-fill" />
    </div>
    <span className="carried-gauge-status" aria-live="polite">{status}</span>
    <button type="button" disabled={!ready} aria-pressed={lit} aria-keyshortcuts="V" onClick={toggle}>Veilleuse<kbd>V</kbd></button>
  </div>;
}
