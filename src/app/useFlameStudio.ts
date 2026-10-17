import { useEffect, useRef, useState } from 'react';
import { FlameCore } from '../core/FlameCore.ts';
import { getPreset, PRESETS, type PresetId } from '../core/presets.ts';
import { GRID_TIERS, type GridTier } from '../core/sim/gridSpec.ts';
import { TOOLS, type ToolId } from '../core/tools.ts';
import { createCoreHost } from './coreHost.ts';
import { applyParameter, parameterId, parametersFromPreset, type ParameterDescriptor } from './parameters.ts';
import { useToolInput } from './useToolInput.ts';

type Phase = 'loading' | 'warming' | 'ready' | 'error';
type CoreWindow = Window & { __FLAME_CORE__?: FlameCore };

function initialSelection(): { preset: PresetId; tier: GridTier } {
  const query = new URLSearchParams(location.search);
  return {
    preset: PRESETS.find((preset) => preset.id === query.get('preset'))?.id ?? 'bois',
    tier: GRID_TIERS.find((tier) => tier === query.get('tier')) ?? 'M',
  };
}

/** React owns UI values; the effect and refs own the GPU lifetime. */
export function useFlameStudio() {
  const [initial] = useState(initialSelection);
  const [presetId, setPresetId] = useState(initial.preset);
  const [tier, setTier] = useState(initial.tier);
  const [tool, setTool] = useState<ToolId>('none');
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [expertOpen, setExpertOpen] = useState(false);
  const [values, setValues] = useState(() => parametersFromPreset(getPreset(initial.preset)));
  const [hud, setHud] = useState<{ fps: number; suggestedTier: GridTier | null }>({ fps: 0, suggestedTier: null });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<FlameCore | null>(null);
  const hostRef = useRef<ReturnType<typeof createCoreHost<FlameCore>> | null>(null);
  const selectionRef = useRef(initial);
  const preparingRef = useRef(true);
  const expertTrigger = useRef<HTMLButtonElement>(null);
  const preset = getPreset(presetId);
  const ready = phase === 'ready';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let unsubscribe: (() => void) | undefined;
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
      (signal) => FlameCore.create({ canvas, ...selectionRef.current, signal, onDeviceLost: (message) => fail(new Error(message)) }),
      (core) => {
        coreRef.current = core;
        (window as CoreWindow).__FLAME_CORE__ = core;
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
      alive = false;
      unsubscribe?.();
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
  }, [attempt]);

  useToolInput(canvasRef, coreRef, tool, ready);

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

  const rebuild = async (nextPreset: PresetId, nextTier: GridTier, reset = false) => {
    const host = hostRef.current;
    if (!host?.current || preparingRef.current || phase === 'error') return;
    preparingRef.current = true;
    setPhase('warming');
    setHud({ fps: 0, suggestedTier: null });
    host.current.setToolInput(null);
    const result = await host.rebuild((core) => {
      if (nextPreset !== selectionRef.current.preset || reset) core.setPreset(nextPreset);
      else core.setTier(nextTier);
      selectionRef.current = { preset: nextPreset, tier: nextTier };
      setPresetId(nextPreset);
      setTier(nextTier);
      setValues(parametersFromPreset(getPreset(nextPreset)));
    });
    if (result) {
      const query = new URLSearchParams(location.search);
      query.set('preset', nextPreset);
      query.set('tier', nextTier);
      history.replaceState(null, '', `${location.pathname}?${query}${location.hash}`);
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
    setValues((previous) => ({ ...previous, [parameterId(descriptor)]: bounded }));
  };
  const closeExpert = () => { setExpertOpen(false); expertTrigger.current?.focus(); };

  const openExpert = () => setExpertOpen(true);
  const retry = () => {
    preparingRef.current = true;
    setPhase('loading');
    setError('');
    setAttempt((value) => value + 1);
  };
  return { presetId, tier, tool, phase, error, expertOpen, values, hud, canvasRef,
    expertTrigger, ready, preset, rebuild, selectTool, changeParameter, closeExpert, openExpert, retry };
}
