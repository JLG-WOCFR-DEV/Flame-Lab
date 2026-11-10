import { useEffect, useRef, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { getPreset, type PresetId } from '../core/presets.ts';
import { MAX_BRUSHES } from '../core/sim/emitters.ts';
import { MAX_ACTIVE_SPELLS, scoreOccupancy } from '../core/spells/book.ts';
import { SPELLS, type SpellId } from '../core/spells/grimoire.ts';
import { SPELL_KEYS } from './gestures.ts';

/** The core's fixed simulation step (FlameCore SIMULATION_DT); display only. */
const STEP = 1 / 60;
const KEY_OF = Object.fromEntries(Object.entries(SPELL_KEYS).map(([key, id]) => [id, key])) as Record<SpellId, string>;
const GESTURE_OF: Record<SpellId, string> = {
  boule: 'appui maintenu', mur: 'trait', cercle: 'boucle', tourbillon: 'spirale', souffle: 'balayage court', etouffement: 'double appui',
};

/**
 * C68 « Grimoire » panel: the six spells with their key, gesture, slots and
 * cooldown, the free slots and the active spells. It follows the core's CPU
 * state (metrics.spells, borrowed) through DOM refs at most four times a
 * second: no React render per frame, no readback. The cooldown shown is an
 * estimate from the simulated time; the core alone decides a refusal.
 */
export function GrimoirePanel({ coreRef, ready, presetId, message, onCast }: {
  coreRef: RefObject<FlameEngine | null>; ready: boolean; presetId: PresetId; message: string; onCast: (id: SpellId) => void;
}) {
  const status = useRef<HTMLSpanElement>(null);
  const waits = useRef<Partial<Record<SpellId, HTMLSpanElement | null>>>({});
  useEffect(() => {
    const core = coreRef.current;
    if (!core || !ready) return;
    const preset = getPreset(presetId);
    const show = preset.show ? scoreOccupancy(preset.show, STEP) : null;
    let last = 0, text = '';
    const shown: Partial<Record<SpellId, string>> = {};
    return core.onMetrics((metrics) => {
      const now = performance.now();
      if (now - last < 250) return;
      last = now;
      const state = metrics.spells;
      if (!state) return;
      // The spell counter trails the solver's clock by the warmup's seed step at most: count one step less.
      const step = Math.max(0, Math.round(metrics.simulationTime / STEP) - 1);
      const score = show && metrics.show ? show[Math.min(show.length - 1, metrics.show.step)] ?? 0 : 0;
      const free = Math.max(0, MAX_BRUSHES - preset.brushes.length - score - state.slots);
      const nextText = `Places libres : ${free} sur ${MAX_BRUSHES} · sorts actifs : ${state.active} sur ${MAX_ACTIVE_SPELLS}`;
      if (nextText !== text) { text = nextText; if (status.current) status.current.textContent = nextText; }
      for (const { id } of SPELLS) {
        const left = (state.readyAt[id] - step) * STEP;
        const label = left > 0.05 ? `${left.toFixed(1).replace('.', ',')} s` : 'prêt';
        if (shown[id] !== label) { shown[id] = label; const span = waits.current[id]; if (span) span.textContent = label; }
      }
    });
  }, [coreRef, ready, presetId]);
  return <section id="grimoire-panel" className="grimoire surface" aria-label="Grimoire">
    <header className="grimoire-header">
      <h2>Grimoire</h2>
      <span ref={status} className="grimoire-status">Places libres : — · sorts actifs : —</span>
    </header>
    <ul className="grimoire-spells">
      {SPELLS.map((spell) => <li key={spell.id}>
        <button type="button" disabled={!ready} aria-keyshortcuts={KEY_OF[spell.id]} title={`${spell.label} · ${KEY_OF[spell.id]} — ${spell.hint}`}
          onClick={() => onCast(spell.id)}>
          <span className="grimoire-name">{spell.label}</span>
          <kbd>{KEY_OF[spell.id]}</kbd>
          <span className="grimoire-meta">{GESTURE_OF[spell.id]} · {spell.slots} {spell.slots > 1 ? 'places' : 'place'} · <span ref={(span) => { waits.current[spell.id] = span; }}>prêt</span></span>
        </button>
      </li>)}
    </ul>
    <p className="grimoire-message">{message}</p>
  </section>;
}
