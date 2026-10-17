import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { fireAudioSuppressed, loadFireAudioPreferences, saveFireAudioPreferences, type FireAudioPreferences, type FireAudioStatus } from '../../audio/fireAudio.ts';
import type { FlameCore } from '../../core/FlameCore.ts';
import { AUDIO_SAMPLE_MS, attachStudioAudio, StudioAudioAdapter } from './studioAudio.ts';

export function useStudioAudio(ready: boolean) {
  const [preferences, setPreferences] = useState(() => {
    try { return loadFireAudioPreferences(window.localStorage); }
    catch { return loadFireAudioPreferences(undefined); }
  });
  const [status, setStatus] = useState<FireAudioStatus>(preferences.muted ? 'muted' : 'locked');
  const adapter = useRef<StudioAudioAdapter | null>(null);
  const pageHidden = useRef(false);
  const options = useEffectEvent(() => ({ preferences, enabled: ready && !pageHidden.current
    && document.visibilityState === 'visible' && !fireAudioSuppressed(location.search) }));

  useEffect(() => {
    const audio = new StudioAudioAdapter(options().preferences, setStatus);
    adapter.current = audio;
    const update = () => audio.tick(performance.now(), options().enabled);
    const gesture = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.repeat || event.metaKey || event.ctrlKey || event.altKey)) return;
      update();
      audio.gesture(event.isTrusted);
    };
    const hide = () => { pageHidden.current = true; audio.pause(); };
    const show = () => { pageHidden.current = false; update(); };
    window.addEventListener('pointerdown', gesture, { capture: true });
    window.addEventListener('keydown', gesture, { capture: true });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    const timer = window.setInterval(update, AUDIO_SAMPLE_MS);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', gesture, true);
      window.removeEventListener('keydown', gesture, true);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      audio.dispose();
      if (adapter.current === audio) adapter.current = null;
    };
  }, []);

  useEffect(() => {
    adapter.current?.setPreferences(preferences);
    try { saveFireAudioPreferences(window.localStorage, preferences); }
    catch { /* Session controls remain usable when the storage getter throws. */ }
  }, [preferences]);
  useEffect(() => { adapter.current?.tick(performance.now(), options().enabled); }, [ready]);

  const attachCore = useCallback((core: FlameCore) => adapter.current ? attachStudioAudio(core, adapter.current) : () => {}, []);
  const change = (next: FireAudioPreferences) => {
    adapter.current?.setPreferences(next);
    setPreferences(next);
    adapter.current?.tick(performance.now(), ready && !pageHidden.current && document.visibilityState === 'visible' && !fireAudioSuppressed(location.search));
  };
  return { preferences, status, attachCore,
    toggle: () => change({ ...preferences, muted: !preferences.muted }),
    setVolume: (volume: number) => change({ ...preferences, volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0 }) };
}
