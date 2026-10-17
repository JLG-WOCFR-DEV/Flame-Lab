import { useEffect, useRef, useState } from 'react';
import { FlameCore } from '../core/FlameCore.ts';
import { getPreset, type PresetId } from '../core/presets.ts';
import type { GridTier } from '../core/sim/gridSpec.ts';
import { clearAutosave, createSceneDocument, saveAutosave, validateSceneDocument, type SceneDocument } from '../core/persistence/index.ts';
import { TOOLS, type ToolId } from '../core/tools.ts';
import { createCoreHost } from './coreHost.ts';
import { applyParameter, type ParameterDescriptor } from './parameters.ts';
import { useToolInput } from './useToolInput.ts';
import { parametersFromScene, readStudioScene, sceneWithParameter } from './sceneState.ts';
import { cameraPosesEqual, watchSceneCamera } from './sceneCamera.ts';
import { useStudioFraming } from './useStudioFraming.ts';
import { useStudioAudio } from './audio/useStudioAudio.ts';

type Phase = 'loading' | 'warming' | 'ready' | 'error';
type CoreWindow = Window & { __FLAME_CORE__?: FlameCore };

/** React owns UI values; the effect and refs own the GPU lifetime. */
export function useFlameStudio() {
  const [initial] = useState(() => readStudioScene(location.href));
  const [sceneDocument, setSceneDocument] = useState(initial.document);
  const [notice, setNotice] = useState(initial.message);
  const documentRef = useRef(sceneDocument);
  const { preset: presetId, tier } = sceneDocument;
  const [tool, setTool] = useState<ToolId>('none');
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [expertOpen, setExpertOpen] = useState(false);
  const values = parametersFromScene(sceneDocument);
  const [hud, setHud] = useState<{ fps: number; suggestedTier: GridTier | null }>({ fps: 0, suggestedTier: null });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<FlameCore | null>(null);
  const hostRef = useRef<ReturnType<typeof createCoreHost<FlameCore>> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cameraWatchRef = useRef<ReturnType<typeof watchSceneCamera> | null>(null);
  const preparingRef = useRef(true);
  const expertTrigger = useRef<HTMLButtonElement>(null);
  const preset = getPreset(presetId);
  const ready = phase === 'ready';
  const audio = useStudioAudio(ready);
  const { attachCore: attachAudio } = audio;

  const commitDocument = (next: SceneDocument, persist = true) => {
    const document = validateSceneDocument(next);
    documentRef.current = document;
    setSceneDocument(document);
    if (persist) {
      const result = saveAutosave(document);
      if (!result.ok) setNotice(result.message);
      if (location.hash) history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let unsubscribe: (() => void) | undefined;
    let detachAudio: (() => void) | undefined;
    let lastHudTime = 0;
    let alive = true;
    const fail = (failure: unknown) => {
      if (!alive) return;
      preparingRef.current = false;
      setError(failure instanceof Error ? failure.message : String(failure));
      setPhase('error');
      hostRef.current?.dispose();
    };
    // create() includes warmup; the host waits for cancelled initializations
    // and in-flight rebuilds before a subsequent StrictMode mount can create.
    const host = createCoreHost(
      (signal) => FlameCore.create({ canvas, preset: documentRef.current.preset, tier: documentRef.current.tier,
        signal, onDeviceLost: (message) => fail(new Error(message)) }),
      (core) => {
        core.setCameraPose(documentRef.current.camera);
        core.applyOverrides(documentRef.current);
        coreRef.current = core;
        detachAudio = attachAudio(core);
        (window as CoreWindow).__FLAME_CORE__ = core;
        cameraWatchRef.current = watchSceneCamera(core, (camera) => {
          if (!alive || preparingRef.current || cameraPosesEqual(camera, documentRef.current.camera)) return;
          try { commitDocument({ ...documentRef.current, camera }); }
          catch { setNotice('Caméra hors des limites de sauvegarde. Rapprochez la vue de la scène.'); }
        }, canvas);
        unsubscribe = core.onMetrics((metrics) => {
          if (!alive) return;
          if (preparingRef.current && metrics.simulationTime >= 0.25) {
            preparingRef.current = false;
            setPhase('ready');
          }
          const now = performance.now();
          if (now - lastHudTime < 500) return;
          lastHudTime = now;
          setHud({ fps: Math.round(metrics.fps), suggestedTier: metrics.quality.suggestedTier });
        });
        core.start();
      }, fail,
    );
    hostRef.current = host;
    const dispose = () => {
      cameraWatchRef.current?.flush();
      cameraWatchRef.current?.dispose();
      cameraWatchRef.current = null;
      alive = false;
      unsubscribe?.();
      detachAudio?.();
      if ((window as CoreWindow).__FLAME_CORE__ === coreRef.current) delete (window as CoreWindow).__FLAME_CORE__;
      coreRef.current = null;
      host.dispose();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) { preparingRef.current = true; setPhase('loading'); setAttempt((value) => value + 1); }
    };
    window.addEventListener('pagehide', dispose);
    window.addEventListener('pageshow', restore);
    return () => {
      dispose();
      window.removeEventListener('pagehide', dispose);
      window.removeEventListener('pageshow', restore);
      if (hostRef.current === host) hostRef.current = null;
    };
  }, [attempt, attachAudio]);

  useToolInput(canvasRef, coreRef, tool, ready);
  useStudioFraming(bottomRef, canvasRef, coreRef, ready);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!ready || expertOpen || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest('input, textarea, select') || target.isContentEditable)) return;
      const entry = TOOLS[Number(event.key) - 1];
      if (!/^[1-7]$/.test(event.key) || !entry) return;
      event.preventDefault();
      coreRef.current?.setToolInput(null);
      setTool(entry.id);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [ready, expertOpen]);

  const rebuildDocument = async (next: SceneDocument, persist = true) => {
    const host = hostRef.current;
    if (!host?.current || preparingRef.current || phase === 'error') return false;
    const document = validateSceneDocument(next);
    preparingRef.current = true;
    cameraWatchRef.current?.cancel();
    setPhase('warming');
    setHud({ fps: 0, suggestedTier: null });
    host.current.setToolInput(null);
    const result = await host.rebuild((core) => {
      if (document.preset !== documentRef.current.preset || document.tier === documentRef.current.tier) core.setPreset(document.preset);
      if (document.tier !== core.gridTier) core.setTier(document.tier);
      core.setCameraPose(document.camera);
      core.applyOverrides(document);
    });
    if (result) {
      commitDocument(document, persist);
      const query = new URLSearchParams(location.search);
      query.set('preset', document.preset);
      query.set('tier', document.tier);
      // Once edited, the original shared fragment must not override the autosave.
      history.replaceState(null, '', `${location.pathname}?${query}`);
    }
    return result;
  };
  const rebuild = (nextPreset: PresetId, nextTier: GridTier, reset = false) => {
    cameraWatchRef.current?.flush();
    const next = nextPreset !== presetId || reset ? createSceneDocument(nextPreset, nextTier)
      : { ...documentRef.current, tier: nextTier };
    return rebuildDocument(next);
  };
  const resetStudio = async () => {
    if (!ready || !window.confirm('Réinitialiser le studio et supprimer la sauvegarde locale ?')) return;
    if (await rebuildDocument(createSceneDocument(), false)) {
      const result = clearAutosave();
      setNotice(result.ok ? 'Studio réinitialisé. Sauvegarde locale supprimée.' : result.message);
    }
  };
  const selectTool = (nextTool: ToolId) => {
    coreRef.current?.setToolInput(null);
    setTool(nextTool);
  };
  const changeParameter = (descriptor: ParameterDescriptor, value: number) => {
    const core = coreRef.current;
    if (!core || !ready) return;
    const bounded = applyParameter(core, descriptor, value);
    commitDocument(sceneWithParameter(documentRef.current, descriptor, bounded));
  };
  const closeExpert = () => { setExpertOpen(false); expertTrigger.current?.focus(); };

  const openExpert = () => setExpertOpen(true);
  const retry = () => {
    preparingRef.current = true;
    setPhase('loading');
    setError('');
    setAttempt((value) => value + 1);
  };
  const snapshotDocument = () => {
    cameraWatchRef.current?.flush();
    return documentRef.current;
  };
  return { presetId, tier, tool, phase, error, notice, expertOpen, values, hud, canvasRef, coreRef, bottomRef, audio,
    snapshotDocument, resetStudio, expertTrigger, ready, preset, rebuild, selectTool, changeParameter, closeExpert, openExpert, retry };
}
