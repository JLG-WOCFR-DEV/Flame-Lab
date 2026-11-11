import { useEffect, useRef, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { SPELLS, type SpellId } from '../core/spells/grimoire.ts';
import { SPELL_KEYS } from './spellAim.ts';

/** The core's fixed simulation step (FlameCore SIMULATION_DT); display only. */
const STEP = 1 / 60;
const KEY_OF = Object.fromEntries(Object.entries(SPELL_KEYS).map(([key, id]) => [id, key])) as Record<SpellId, string>;

/**
 * C73 spells: six buttons, nothing else. A button casts its spell at the
 * target. While a spell recharges, its button shows the seconds left and
 * fills up again. The state comes from the core's CPU metrics through DOM
 * refs a few times a second: no React render per frame, no readback.
 */
export function GrimoirePanel({ coreRef, ready, message, onCast }: {
  coreRef: RefObject<FlameEngine | null>; ready: boolean; message: string; onCast: (id: SpellId) => void;
}) {
  const buttons = useRef<Partial<Record<SpellId, HTMLButtonElement | null>>>({});
  useEffect(() => {
    const core = coreRef.current;
    if (!core || !ready) return;
    let last = 0;
    const shown: Partial<Record<SpellId, string>> = {};
    return core.onMetrics((metrics) => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      const state = metrics.spells;
      if (!state) return;
      // The spell counter trails the solver's clock by the warmup's seed step at most: count one step less.
      const step = Math.max(0, Math.round(metrics.simulationTime / STEP) - 1);
      for (const spell of SPELLS) {
        const left = Math.max(0, (state.readyAt[spell.id] - step) * STEP);
        const label = left > 0.05 ? `${Math.ceil(left)} s` : '';
        const button = buttons.current[spell.id];
        if (!button) continue;
        button.style.setProperty('--wait', String(Math.min(1, left / spell.cooldown)));
        if (shown[spell.id] === label) continue;
        shown[spell.id] = label;
        button.toggleAttribute('data-wait', label !== '');
        button.setAttribute('aria-disabled', label !== '' ? 'true' : 'false');
        const wait = button.querySelector('.spell-wait');
        if (wait) wait.textContent = label;
      }
    });
  }, [coreRef, ready]);
  return <section id="grimoire-panel" className="spells surface" aria-label="Sorts">
    <div className="spells-row">
      {SPELLS.map((spell) => <button key={spell.id} type="button" ref={(button) => { buttons.current[spell.id] = button; }}
        disabled={!ready} aria-keyshortcuts={KEY_OF[spell.id]} title={spell.hint}
        onClick={() => onCast(spell.id)}>
        <span className="spell-name">{spell.label}</span>
        <span className="spell-wait" aria-live="off" />
      </button>)}
    </div>
    {message && <p className="spells-message" role="status">{message}</p>}
  </section>;
}
