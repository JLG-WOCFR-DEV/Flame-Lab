import { useCallback, useEffect, useRef, useState } from 'react';
import type { RuntimeStatus } from '../types';
import { sceneAssetStore } from '../scene/SceneAssetStore';
import { recordRuntimeEvent } from '../diagnostics/runtimeProfiler';
import { activeSceneLibraryEntry } from '../workbench/sceneLibrary';
import { isCaptureChromeBlocking, PRESENTATION_EXIT_EVENT } from '../workbench/presentationMode';
import { hasSeenVolumeWelcome, markVolumeWelcomeSeen, volumeWelcomeSuppressed } from '../workbench/workbenchPreferences';
import type { VolumeSceneWorkspace } from './useVolumeSceneWorkspace';

type WelcomePhase = 'waiting' | 'returning' | 'loading' | 'prepared' | 'active' | 'idle';
export interface VolumeWelcomeController {
  active: boolean;
  pending: boolean;
  replay(): void;
  explore(): void;
}
interface VolumeWelcomeOptions {
  isVolume: boolean;
  status: RuntimeStatus;
  busy: boolean;
  workspace: VolumeSceneWorkspace;
  presentationActive: boolean;
  enterPresentation(): void;
  exitPresentation(): void;
  dismissOnboarding(): void;
  closeHelp(): void;
}

export function useVolumeWelcome(options: VolumeWelcomeOptions): VolumeWelcomeController {
  const [phase, setPhase] = useState<WelcomePhase>(() => {
    if (typeof window === 'undefined' || volumeWelcomeSuppressed(window.location.search)) return 'idle';
    return hasSeenVolumeWelcome() ? 'returning' : 'waiting';
  });
  const alive = useRef(false);
  const generation = useRef(0);
  const claimed = useRef(false);
  const ignitionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(options);
  useEffect(() => { live.current = options; });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current += 1;
      clearTimeout(ignitionTimer.current);
    };
  }, []);

  const begin = useCallback(async (restore: boolean) => {
    const request = ++generation.current;
    setPhase('loading');
    const current = live.current;
    current.dismissOnboarding();
    if (restore) {
      if (sceneAssetStore.hasAutosave()) await current.workspace.actions.restoreSceneLocally();
      if (alive.current && generation.current === request) setPhase('idle');
      return;
    }
    const loaded = await current.workspace.actions.applySceneLibrary('bois');
    if (!alive.current || generation.current !== request) return;
    setPhase(loaded ? 'prepared' : 'idle');
  }, []);

  const activate = useCallback(() => {
    const current = live.current;
    if (activeSceneLibraryEntry(current.workspace.state.emitterScene)?.id !== 'bois') {
      setPhase('idle');
      return;
    }
    current.enterPresentation();
    markVolumeWelcomeSeen();
    setPhase('active');
    const request = generation.current;
    ignitionTimer.current = setTimeout(() => {
      if (!alive.current || generation.current !== request) return;
      const next = live.current;
      if (!next.isVolume || next.busy || next.status.phase !== 'ready') return;
      if (activeSceneLibraryEntry(next.workspace.state.emitterScene)?.id !== 'bois') return;
      next.workspace.actions.startSceneLibrary();
      recordRuntimeEvent({ kind: 'session', scope: 'volume-welcome', message: 'Foyer de bois · allumage visuel automatique' });
    }, 500);
  }, []);

  const dismiss = useCallback(() => {
    setPhase('idle');
  }, []);
  const explore = useCallback(() => {
    dismiss();
    live.current.exitPresentation();
  }, [dismiss]);
  const replay = useCallback(() => {
    const current = live.current;
    if (!current.isVolume || current.busy || current.status.phase !== 'ready' || isCaptureChromeBlocking()) return;
    generation.current += 1;
    clearTimeout(ignitionTimer.current);
    dismiss();
    current.closeHelp();
    current.exitPresentation();
    claimed.current = false;
    setPhase('waiting');
  }, [dismiss]);

  useEffect(() => {
    if (!options.isVolume || options.busy || options.status.phase !== 'ready') return;
    if ((phase === 'waiting' || phase === 'returning') && !claimed.current) {
      const frame = requestAnimationFrame(() => {
        if (!alive.current || claimed.current || live.current.busy || !live.current.isVolume) return;
        claimed.current = true;
        void begin(phase === 'returning');
      });
      return () => cancelAnimationFrame(frame);
    }
    if (phase === 'prepared') {
      const frame = requestAnimationFrame(() => {
        if (alive.current && !live.current.busy && live.current.isVolume) activate();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [phase, options.isVolume, options.busy, options.status.phase, begin, activate]);
  useEffect(() => {
    window.addEventListener(PRESENTATION_EXIT_EVENT, dismiss);
    return () => window.removeEventListener(PRESENTATION_EXIT_EVENT, dismiss);
  }, [dismiss]);

  return { active: phase === 'active' && options.isVolume && options.presentationActive,
    pending: phase !== 'idle' && phase !== 'active', replay, explore };
}
