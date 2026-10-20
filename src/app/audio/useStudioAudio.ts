import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FireAudioPreferences, FireAudioStatus } from '../../audio/fireAudio.ts';
import type { FlameCore } from '../../core/FlameCore.ts';
import type { StudioAudioAdapter } from './studioAudio.ts';
import { audioSuppressed, loadPreferences, savePreferences } from './preferences.ts';

export function useStudioAudio(ready: boolean) {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [status, setStatus] = useState<FireAudioStatus>(preferences.muted ? 'muted' : 'locked');
  const adapter = useRef<StudioAudioAdapter | null>(null);
  const binding = useRef<{ core: FlameCore; detach?: () => void } | null>(null);
  const connect = useRef<((core: FlameCore, audio: StudioAudioAdapter) => () => void) | null>(null);
  const pageHidden = useRef(false);
  const options = useEffectEvent(() => ({ preferences, enabled: ready && !pageHidden.current
    && document.visibilityState === 'visible' && !audioSuppressed(location.search) }));

  useEffect(() => {
    let active = true;
    let pending = false;
    let failed = false;
    let gestured = false;
    // Load only once the scene is ready. An early gesture is retained, just as
    // by the original adapter; a late import cannot attach to a disposed core.
    const update = () => {
      if (adapter.current) { adapter.current.tick(performance.now(), options().enabled); return; }
      if (pending || failed || !options().enabled) return;
      pending = true;
      void import('./studioAudio.ts').then((module) => {
        if (!active) return;
        const audio = new module.StudioAudioAdapter(options().preferences, setStatus);
        adapter.current = audio;
        connect.current = module.attachStudioAudio;
        if (binding.current) binding.current.detach = module.attachStudioAudio(binding.current.core, audio);
        audio.tick(performance.now(), options().enabled);
        if (gestured) audio.gesture(true);
      }, () => { if (active) { pending = false; failed = true; setStatus('unavailable'); } });
    };
    const gesture = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.repeat || event.metaKey || event.ctrlKey || event.altKey)) return;
      if (event.isTrusted) { gestured = true; failed = false; }
      update();
      adapter.current?.gesture(event.isTrusted);
    };
    const hide = () => { pageHidden.current = true; adapter.current?.pause(); };
    const show = () => { pageHidden.current = false; update(); };
    window.addEventListener('pointerdown', gesture, { capture: true });
    window.addEventListener('keydown', gesture, { capture: true });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    const timer = window.setInterval(update, 100);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', gesture, true);
      window.removeEventListener('keydown', gesture, true);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      binding.current?.detach?.();
      if (binding.current) binding.current.detach = undefined;
      connect.current = null;
      adapter.current?.dispose();
      adapter.current = null;
    };
  }, []);

  useEffect(() => {
    adapter.current?.setPreferences(preferences);
    savePreferences(preferences);
  }, [preferences]);
  useEffect(() => { adapter.current?.tick(performance.now(), options().enabled); }, [ready]);

  const attachCore = useCallback((core: FlameCore) => {
    binding.current?.detach?.();
    const current = { core, detach: adapter.current && connect.current ? connect.current(core, adapter.current) : undefined };
    binding.current = current;
    return () => {
      current.detach?.();
      if (binding.current === current) binding.current = null;
    };
  }, []);
  const change = (next: FireAudioPreferences) => {
    adapter.current?.setPreferences(next);
    setPreferences(next);
    adapter.current?.tick(performance.now(), ready && !pageHidden.current && document.visibilityState === 'visible' && !audioSuppressed(location.search));
  };
  return { preferences, status, attachCore,
    toggle: () => change({ ...preferences, muted: !preferences.muted }),
    setVolume: (volume: number) => change({ ...preferences, volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0 }) };
}
