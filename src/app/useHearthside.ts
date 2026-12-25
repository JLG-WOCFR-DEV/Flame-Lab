import { useEffect, useRef, useState, type RefObject } from 'react';
import { LIGHTING } from '../core/lighting.ts';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';

/** How long the way out stays written, at the start and whenever the pointer moves (ms). */
const HINT_MS = 3500;
/** The click that opens the mode is over after this (ms): what comes next gives the hand back. */
const ARMING_MS = 400;

/**
 * C177: the fireplace to watch. Full screen when the browser allows it, no button, the sound on, the screen
 * kept awake. Any key, click, touch or wheel gives the hand back, and does nothing else.
 */
export function useHearthside(coreRef: RefObject<FlameEngine | null>, ready: boolean, sound: { readonly muted: boolean; readonly toggle: () => void }) {
  const [on, setOn] = useState(false);
  const [hint, setHint] = useState(false);
  const unmuted = useRef(false);
  const active = on && ready;

  const enter = () => {
    const core = coreRef.current;
    if (!core?.setHearthside || !ready) return;
    // The fire is lit on purpose, never behind the back of whoever watches.
    const phase = core.hearthLighting?.phase ?? 'feu';
    if (phase === 'froid') core.lightHearth?.();
    else if (phase === 'feu' && core.logFeed?.lit === false && core.layHearth?.()) core.lightHearth?.(LIGHTING.look);
    if (!core.setHearthside(true)) return;
    if (core.isPaused) core.setPaused(false);
    unmuted.current = sound.muted;
    if (sound.muted) sound.toggle();
    // Refused in some frames and on some phones: the mode then fills the page.
    void document.documentElement.requestFullscreen?.().catch(() => {});
    setOn(true);
  };

  const leave = () => {
    setOn(false);
    coreRef.current?.setHearthside?.(false);
    if (unmuted.current) { unmuted.current = false; sound.toggle(); }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  const latest = useRef(leave);
  useEffect(() => { latest.current = leave; });
  // A scene rebuilt under the mode has a core that knows nothing of it.
  useEffect(() => { if (on && !ready) latest.current(); }, [on, ready]);

  useEffect(() => {
    if (!active) return;
    const started = performance.now();
    let timer = 0, full = false, awake: WakeLockSentinel | null = null, over = false;
    const show = () => { setHint(true); window.clearTimeout(timer); timer = window.setTimeout(() => setHint(false), HINT_MS); };
    const stop = (event: Event) => {
      if (event instanceof KeyboardEvent && ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (performance.now() - started > ARMING_MS) latest.current();
    };
    const screen = () => { if (document.fullscreenElement) full = true; else if (full) latest.current(); };
    const wake = () => { if (document.visibilityState === 'visible') void navigator.wakeLock?.request('screen').then((lock) => { if (over) void lock.release(); else awake = lock; }, () => {}); };
    const gestures = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const type of gestures) window.addEventListener(type, stop, { capture: true, passive: false });
    window.addEventListener('pointermove', show);
    document.addEventListener('fullscreenchange', screen);
    document.addEventListener('visibilitychange', wake);
    show(); wake();
    return () => {
      over = true;
      window.clearTimeout(timer);
      for (const type of gestures) window.removeEventListener(type, stop, { capture: true });
      window.removeEventListener('pointermove', show);
      document.removeEventListener('fullscreenchange', screen);
      document.removeEventListener('visibilitychange', wake);
      void awake?.release().catch(() => {});
      setHint(false);
    };
  }, [active]);

  return { on: active, hint: active && hint, enter };
}
