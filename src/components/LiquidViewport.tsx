import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { createGpuRuntime } from '../gpu/createGpuRuntime';
import { DisposableScope } from '../gpu/DisposableScope';
import { LiquidGpuSolver, type LiquidVelocityAdvection } from '../liquids/LiquidGpuSolver';
import { LiquidCommands, type LiquidCommand, type LiquidTool } from '../liquids/commands';
import type { LiquidDisplayMode } from '../liquids/LiquidVisualRenderer';
import type { LiquidScene } from '../liquids/scene';
import type { RuntimeStatus } from '../types';

export interface LiquidViewportHandle {
  isReady(): boolean;
  waitUntilReady(): Promise<void>;
  setHeldCommands(commands: readonly LiquidCommand[]): void;
  clearHeldCommands(): void;
  step(commands?: readonly LiquidCommand[]): Promise<void>;
  cancelStep(): void;
  invalidateForReset(): void;
  snapshot(): ReturnType<LiquidGpuSolver['snapshot']>;
}

interface Props {
  scene: LiquidScene;
  resetToken: number;
  paused: boolean;
  tool: LiquidTool;
  litresPerSecond: number;
  ignitionWatts: number;
  radius: number;
  zoom: number;
  simulationSpeed: number;
  displayMode: LiquidDisplayMode;
  velocityAdvection: LiquidVelocityAdvection;
  onStatus(status: RuntimeStatus): void;
}

const STEP_MS = 1000 / 120;
const MAX_SUBSTEPS = 4;
const KEYBOARD_POINTER_ID = -1;
const AIM_INSET_PX = 14;

// Grok Expert proposal, reviewed locally: validate/copy ephemeral commands with
// the existing bus, never storing them in the live held-command bus.
function snapshotIsolatedCommands(commands: readonly LiquidCommand[]): LiquidCommand[] {
  if (!Array.isArray(commands)) throw new Error('Liste de commandes liquide invalide.');
  const bus = new LiquidCommands();
  for (const command of commands) {
    if (!bus.set(command)) throw new Error('Commande liquide isolée refusée (capacité).');
  }
  return bus.snapshot();
}

function fittedBasin(width: number, height: number, aspect: number) {
  const fittedWidth = Math.min(width, height * aspect);
  const fittedHeight = Math.min(height, width / aspect);
  return { fittedWidth, fittedHeight, offsetX: (width - fittedWidth) / 2, offsetY: (height - fittedHeight) / 2 };
}

export const LiquidViewport = forwardRef<LiquidViewportHandle, Props>(function LiquidViewport(
  { scene, resetToken, paused, tool, litresPerSecond, ignitionWatts, radius, zoom, simulationSpeed, displayMode, velocityAdvection, onStatus }, ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [keyAim, setKeyAim] = useState({ x: scene.domain.width / 2, y: scene.domain.height * 0.7 });
  const commandRef = useRef(new LiquidCommands());
  const activePointerIdsRef = useRef(new Set<number>());
  const solverRef = useRef<LiquidGpuSolver | null>(null);
  const readyRef = useRef(false);
  const resettingRef = useRef(false);
  const mountedRef = useRef(false);
  const errorRef = useRef<Error | null>(null);
  const readyWaitersRef = useRef<Array<{ resolve(): void; reject(error: Error): void }>>([]);
  const onStatusRef = useRef(onStatus);
  const toolRef = useRef(tool);
  const rateRef = useRef(litresPerSecond);
  const ignitionWattsRef = useRef(ignitionWatts);
  const radiusRef = useRef(radius);
  const zoomRef = useRef(zoom);
  const pausedRef = useRef(paused);
  const speedRef = useRef(simulationSpeed);
  const displayModeRef = useRef(displayMode);
  const keyAimRef = useRef(keyAim);
  const stepRequestRef = useRef<{ resolve(): void; reject(error: Error): void; commands: readonly LiquidCommand[] } | null>(null);

  onStatusRef.current = onStatus;
  toolRef.current = tool;
  rateRef.current = litresPerSecond;
  ignitionWattsRef.current = ignitionWatts;
  radiusRef.current = radius;
  zoomRef.current = zoom;
  pausedRef.current = paused;
  speedRef.current = simulationSpeed;
  displayModeRef.current = displayMode;
  commandRef.current.setPaused(paused);

  const clearHeld = () => {
    commandRef.current.cancelAll();
    const canvas = canvasRef.current;
    for (const pointerId of activePointerIdsRef.current) {
      if (canvas?.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    }
    activePointerIdsRef.current.clear();
  };
  const cancelStep = () => {
    const request = stepRequestRef.current;
    stepRequestRef.current = null;
    request?.reject(new Error('Pas liquide annulé.'));
  };

  useEffect(() => {
    if (paused) clearHeld();
    else cancelStep();
  }, [paused]);

  const visibleAimBounds = () => {
    const { width, height } = viewportSize;
    if (width <= 0 || height <= 0) return { minX: 0, maxX: scene.domain.width, minY: 0, maxY: scene.domain.height };
    const { fittedWidth, fittedHeight, offsetX, offsetY } = fittedBasin(width, height, scene.domain.width / scene.domain.height);
    const insetX = Math.min(AIM_INSET_PX, width / 2);
    const insetY = Math.min(AIM_INSET_PX, height / 2);
    const unzoom = (screen: number, centre: number) => centre + (screen - centre) / zoom;
    const worldX = (screen: number) => (unzoom(screen, width / 2) - offsetX) / fittedWidth * scene.domain.width;
    const worldY = (screen: number) => (1 - (unzoom(screen, height / 2) - offsetY) / fittedHeight) * scene.domain.height;
    return {
      minX: Math.max(0, worldX(insetX)), maxX: Math.min(scene.domain.width, worldX(width - insetX)),
      minY: Math.max(0, worldY(height - insetY)), maxY: Math.min(scene.domain.height, worldY(insetY)),
    };
  };

  useEffect(() => {
    const next = { x: scene.domain.width / 2, y: scene.domain.height * 0.7 };
    keyAimRef.current = next;
    setKeyAim(next);
  }, [scene.domain.width, scene.domain.height]);

  useEffect(() => {
    const bounds = visibleAimBounds();
    const next = {
      x: Math.max(bounds.minX, Math.min(bounds.maxX, keyAimRef.current.x)),
      y: Math.max(bounds.minY, Math.min(bounds.maxY, keyAimRef.current.y)),
    };
    if (next.x !== keyAimRef.current.x || next.y !== keyAimRef.current.y) {
      keyAimRef.current = next;
      setKeyAim(next);
      if (commandRef.current.snapshot().some(item => item.pointerId === KEYBOARD_POINTER_ID)) {
        commandRef.current.set(command(KEYBOARD_POINTER_ID, next.x, next.y));
      }
    }
  }, [scene, viewportSize, zoom]);

  useImperativeHandle(ref, () => ({
    isReady: () => readyRef.current,
    waitUntilReady: () => {
      if (readyRef.current) return Promise.resolve();
      if (errorRef.current) return Promise.reject(errorRef.current);
      if (!mountedRef.current) return Promise.reject(new Error('Laboratoire liquide démonté.'));
      return new Promise<void>((resolve, reject) => readyWaitersRef.current.push({ resolve, reject }));
    },
    setHeldCommands: (commands) => {
      if (!mountedRef.current || !readyRef.current) throw new Error('Le viewport liquide n’est pas actif.');
      clearHeld();
      for (const command of commands) commandRef.current.set(command);
    },
    clearHeldCommands: clearHeld,
    step: (commands = []) => {
      if (!mountedRef.current || !readyRef.current) return Promise.reject(new Error('Le solveur liquide n’est pas prêt.'));
      if (!pausedRef.current) return Promise.reject(new Error('Mettre le liquide en pause avant un pas isolé.'));
      if (stepRequestRef.current) return Promise.reject(new Error('Un pas liquide est déjà demandé.'));
      if (document.hidden) return Promise.reject(new Error('Onglet liquide masqué.'));
      try {
        const isolated = snapshotIsolatedCommands(commands);
        return new Promise<void>((resolve, reject) => {
          stepRequestRef.current = { resolve, reject, commands: isolated };
        });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    cancelStep,
    invalidateForReset: () => {
      resettingRef.current = true;
      readyRef.current = false;
      errorRef.current = new Error('Réinitialisation demandée ; attendre la nouvelle disponibilité.');
      clearHeld();
      cancelStep();
    },
    snapshot: async () => {
      const solver = solverRef.current;
      if (!readyRef.current || !solver) throw new Error('Le solveur liquide n’est pas prêt.');
      return solver.snapshot();
    },
  }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scope = new DisposableScope();
    mountedRef.current = true;
    cancelStep();
    readyRef.current = false;
    errorRef.current = null;
    resettingRef.current = false;
    let raf = 0;
    let previous = 0;
    let accumulator = 0;
    let resizeObserver: ResizeObserver | null = null;
    let deviceFailed = false;
    const report = (status: RuntimeStatus) => {
      if (!scope.isDisposed) onStatusRef.current(status);
    };
    const settleWaiters = (error?: Error) => {
      for (const waiter of readyWaitersRef.current.splice(0)) {
        if (error) waiter.reject(error);
        else waiter.resolve();
      }
    };
    const fail = (error: Error) => {
      if (scope.isDisposed) return;
      deviceFailed = true;
      readyRef.current = false;
      errorRef.current = error;
      clearHeld();
      cancelStep();
      report({ phase: 'error', message: error.message });
      settleWaiters(error);
    };
    const initialize = async () => {
      report({ phase: 'initializing', message: 'Préparation du solveur liquide WebGPU…' });
      const runtime = await createGpuRuntime({
        onUnexpectedDeviceLoss: (message) => fail(new Error(`GPUDevice perdu : ${message}`)),
        onUncapturedError: (message) => fail(new Error(`Erreur WebGPU : ${message}`)),
      });
      const { device } = runtime;
      scope.add(() => {
        void device.queue.onSubmittedWorkDone().catch(() => undefined).finally(() => device.destroy());
      });
      if (scope.isDisposed) return;
      const context = canvas.getContext('webgpu');
      if (!context) throw new Error('Le contexte canvas WebGPU est indisponible.');
      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: 'opaque' });
      scope.add(() => context.unconfigure());
      const solver = await LiquidGpuSolver.create(device, scene, format, { velocityAdvection });
      scope.add(() => solver.dispose());
      if (scope.isDisposed) return;
      solverRef.current = solver;
      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(height * dpr));
        setViewportSize(current => current.width === width && current.height === height ? current : { width, height });
      };
      resize();
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
      const frame = (now: number) => {
        if (scope.isDisposed || deviceFailed || resettingRef.current) return;
        const elapsed = previous === 0 ? 0 : Math.min(100, now - previous);
        previous = now;
        const isolatedStep = pausedRef.current ? stepRequestRef.current : null;
        if (isolatedStep) stepRequestRef.current = null;
        let substeps = 0;
        if (pausedRef.current) {
          accumulator = 0;
          substeps = isolatedStep ? 1 : 0;
        } else {
          accumulator = Math.min(MAX_SUBSTEPS * STEP_MS, accumulator + elapsed * speedRef.current);
          substeps = Math.min(MAX_SUBSTEPS, Math.floor(accumulator / STEP_MS));
          if (substeps > 0) accumulator -= substeps * STEP_MS;
        }
        try {
          const encoder = device.createCommandEncoder({ label: 'Liquid frame' });
          solver.encodeFrame(encoder, isolatedStep ? isolatedStep.commands : commandRef.current.snapshot(), {
            paused: pausedRef.current && !isolatedStep, substeps,
          });
          solver.render(encoder, context.getCurrentTexture().createView(), canvas.width, canvas.height, displayModeRef.current);
          device.queue.submit([encoder.finish()]);
          isolatedStep?.resolve();
          if (!readyRef.current) {
            readyRef.current = true;
            report({ phase: 'ready', message: scene.thermalMode === 'cold'
              ? `Liquides froids prêts · bac ${scene.domain.width} × ${scene.domain.height} m`
              : `Liquides thermiques expérimentaux prêts · bac ${scene.domain.width} × ${scene.domain.height} m` });
            settleWaiters();
          }
        } catch (error) {
          const failure = error instanceof Error ? error : new Error(String(error));
          isolatedStep?.reject(failure);
          fail(failure);
          return;
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };
    void initialize().catch(error => fail(error instanceof Error ? error : new Error(String(error))));
    const onVisibility = () => { if (document.hidden) { clearHeld(); cancelStep(); } };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', clearHeld);
    return () => {
      mountedRef.current = false;
      readyRef.current = false;
      clearHeld();
      cancelStep();
      solverRef.current = null;
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', clearHeld);
      settleWaiters(new Error('Laboratoire liquide démonté.'));
      scope.dispose();
    };
  }, [scene, resetToken, velocityAdvection]);

  const pointForPointer = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const aspect = scene.domain.width / scene.domain.height;
    const fittedWidth = Math.min(rect.width, rect.height * aspect);
    const fittedHeight = Math.min(rect.height, rect.width / aspect);
    const u = (event.clientX - rect.left - (rect.width - fittedWidth) / 2) / fittedWidth;
    const v = 1 - (event.clientY - rect.top - (rect.height - fittedHeight) / 2) / fittedHeight;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return {
      x: u * scene.domain.width,
      y: v * scene.domain.height,
    };
  };
  const command = (pointerId: number, x: number, y: number): LiquidCommand => {
    const activeTool = scene.thermalMode === 'cold' && toolRef.current === 'ignite' ? 'water' : toolRef.current;
    return {
      pointerId, tool: activeTool, x, y, radius: radiusRef.current,
      litresPerSecond: activeTool === 'ignite' ? 0 : rateRef.current,
      ignitionWatts: activeTool === 'ignite' ? ignitionWattsRef.current : 0,
    };
  };
  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || pausedRef.current || !readyRef.current
      || activePointerIdsRef.current.has(event.pointerId)) return;
    const point = pointForPointer(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerIdsRef.current.add(event.pointerId);
    commandRef.current.set(command(event.pointerId, point.x, point.y));
  };
  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!activePointerIdsRef.current.has(event.pointerId)
      || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if ((event.buttons & 1) === 0) {
      activePointerIdsRef.current.delete(event.pointerId);
      commandRef.current.release(event.pointerId);
      event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    const point = pointForPointer(event);
    if (point) commandRef.current.set(command(event.pointerId, point.x, point.y));
    else commandRef.current.release(event.pointerId);
  };
  const releasePointer = (event: PointerEvent<HTMLCanvasElement>) => {
    activePointerIdsRef.current.delete(event.pointerId);
    commandRef.current.release(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const aim = keyAimRef.current;
    const delta = scene.domain.width * 0.02;
    const bounds = visibleAimBounds();
    const next = { ...aim };
    if (event.key === 'ArrowLeft') next.x = Math.max(bounds.minX, aim.x - delta);
    else if (event.key === 'ArrowRight') next.x = Math.min(bounds.maxX, aim.x + delta);
    else if (event.key === 'ArrowUp') next.y = Math.min(bounds.maxY, aim.y + delta);
    else if (event.key === 'ArrowDown') next.y = Math.max(bounds.minY, aim.y - delta);
    else if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    if (next.x !== aim.x || next.y !== aim.y) {
      keyAimRef.current = next;
      setKeyAim(next);
    }
    if (!pausedRef.current && readyRef.current && (event.key === ' ' || event.key === 'Enter' || commandRef.current.snapshot().some(item => item.pointerId === KEYBOARD_POINTER_ID))) {
      commandRef.current.set(command(KEYBOARD_POINTER_ID, next.x, next.y));
    }
  };
  const onKeyUp = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      commandRef.current.release(KEYBOARD_POINTER_ID);
    }
  };

  const { width, height } = viewportSize;
  const { fittedWidth, fittedHeight, offsetX, offsetY } = fittedBasin(width, height, scene.domain.width / scene.domain.height);
  const screenX = offsetX + keyAim.x / scene.domain.width * fittedWidth;
  const screenY = offsetY + (1 - keyAim.y / scene.domain.height) * fittedHeight;
  const markerX = width / 2 + (screenX - width / 2) * zoom;
  const markerY = height / 2 + (screenY - height / 2) * zoom;
  const markerRadius = radius / scene.domain.width * fittedWidth * zoom;

  return <div className="liquid-viewport">
    <canvas
    ref={canvasRef}
    className="flame-canvas liquid-canvas"
    style={{ '--liquid-zoom': zoomRef.current } as CSSProperties}
    tabIndex={0}
    role="application"
    aria-label="Bac liquide. Choisissez une action puis maintenez le pointeur ou Espace pour agir. Les flèches déplacent la cible clavier."
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={releasePointer}
    onPointerCancel={releasePointer}
    onLostPointerCapture={(event) => {
      activePointerIdsRef.current.delete(event.pointerId);
      commandRef.current.release(event.pointerId);
    }}
    onKeyDown={onKeyDown}
    onKeyUp={onKeyUp}
    onBlur={clearHeld}
    />
    {width > 0 && height > 0 && <div className="liquid-keyboard-target" style={{ left: markerX, top: markerY, '--liquid-radius-px': `${markerRadius}px` } as CSSProperties} aria-hidden="true">
      <span className="liquid-keyboard-target__radius" />
      <span className="liquid-keyboard-target__cross" />
    </div>}
    <div className="liquid-keyboard-target__label" aria-live="polite">Cible clavier · x {keyAim.x.toFixed(2)} m · y {keyAim.y.toFixed(2)} m</div>
  </div>;
});
