import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type Ref,
} from 'react';
import * as THREE from 'three/webgpu';
import { createGpuRuntime } from '../gpu/createGpuRuntime';
import { DisposableScope } from '../gpu/DisposableScope';
import { FlameMacSolver } from '../simulation/FlameMacSolver';
import { measureRuntimeScope } from '../diagnostics/runtimeProfiler';
import {
  noteFrameIntervalGap,
  recordRenderedFrameInterval,
  resumeFrameIntervalRecording,
} from '../diagnostics/frameIntervalSession';
import { createGpuResourceTelemetryTracker } from '../diagnostics/gpuResourceTelemetry';
import { PlanarGpuTimestampSampler } from '../diagnostics/planarGpuTimestampSampler';
import {
  applyPlanarRoiToDisplayTexture,
  copySolverOutputToDisplay,
  createPlanarDisplayTarget,
  isPlanarMacDensifyEnabled,
  PLANAR_DENSIFY_FIELD_POLICY,
} from '../simulation/planarDisplayBlit';
import {
  clampPlanarRoi,
  DEFAULT_PLANAR_ROI,
  panPlanarRoi,
  planarResolutionForRoiScale,
  planarRoiSpan,
  type PlanarRoi,
  PLANAR_BASE_RESOLUTION,
  PLANAR_ROI_MIN_SCALE,
  zoomPlanarRoiAt,
} from '../simulation/planarViewRoi';
import { viewportColorToLinearRgb } from '../viewport/viewportAppearance';
import { downloadBlob } from '../utils/downloadBlob';
import type { CaptureGpuPassProfileOptions, GpuPassProfileReport } from '../diagnostics/gpuPassProfiler';
import {
  buildPlanarGpuPassProfile,
  planarGpuPassSampleCountFromOptions,
  type PlanarGpuPassSample,
} from '../diagnostics/planarGpuPassProfile';
import type {
  FlameControls,
  GpuTimingStatus,
  RuntimeStatus,
  SimulationMetrics,
} from '../types';

const FIXED_TIME_STEP = 1 / 60;
const MAX_SUBSTEPS = 3;
const GPU_TIMESTAMP_RESOLVE_INTERVAL_MS = 500;

/** THREE.GPUTimer (r188): GPU time of the passes issued between begin() and end(). */
interface GpuRenderTimer {
  begin(): void;
  end(): Promise<{ start: number | null; end: number | null; delta: number } | null>;
}

const INITIAL_BACKGROUND_RGB = [0, 0, 0] as const;
const PLANAR_ZOOM_STEP = 1.2;
/** Longer debounce avoids thrashing create/dispose while the wheel spins. */
const RESOLUTION_REBUILD_DEBOUNCE_MS = 420;
/** Base MAC grid (full-domain placement). Keep literals for numerics:check. */
const SIMULATION_WIDTH = 768;
const SIMULATION_HEIGHT = 768;

export interface FlameViewportHandle {
  isReady: () => boolean;
  getZoom: () => number;
  zoomBy: (factor: number) => number;
  zoomIn: () => number;
  zoomOut: () => number;
  resetView: () => void;
  getRoi: () => { centerU: number; centerV: number; scale: number };
  setRoi: (roi: { centerU: number; centerV: number; scale: number }) => void;
  /** Canvas PNG of the current UV crop. Not a HQ / densify capture. */
  capturePng: () => Promise<string>;
  /** User-triggered native GPU timestamp capture (not per-frame). */
  captureGpuPassProfile: (options?: CaptureGpuPassProfileOptions) => Promise<GpuPassProfileReport>;
}

export interface FlameViewportProps {
  showGrid?: boolean;
  controls: FlameControls;
  backgroundColor: string;
  resetToken: number;
  onStatus: (status: RuntimeStatus) => void;
  onMetrics: (metrics: SimulationMetrics) => void;
  onViewChange?: (view: { zoom: number; resolution: number }) => void;
}

interface PlanarViewController {
  getZoom: () => number;
  getRoi: () => PlanarRoi;
  setRoi: (next: PlanarRoi) => PlanarRoi;
  zoomBy: (factor: number, cursorClient?: { x: number; y: number }) => number;
  resetView: () => void;
  /** Fit orthographic camera to the canvas; UV placement is independent. */
  applyCamera: () => void;
  applyTextureRoi: () => void;
  dispose: () => void;
}

/**
 * Placement controller: crops the sim domain in UV space (nouveau cadrage).
 * Optical camera zoom is avoided — we re-place the window on the field and
 * densify the MAC grid when the window is tight.
 */
function createPlanarViewController(
  canvas: HTMLCanvasElement,
  camera: THREE.OrthographicCamera,
  getTexture: () => THREE.Texture | null | undefined,
  getSolverResolution: () => number,
  onChange?: (view: { zoom: number; resolution: number; roi: PlanarRoi }) => void,
): PlanarViewController {
  let roi: PlanarRoi = { ...DEFAULT_PLANAR_ROI };
  let dragging = false;
  let lastClientX = 0;
  let lastClientY = 0;

  const notify = () => {
    onChange?.({
      zoom: roi.scale,
      resolution: planarResolutionForRoiScale(roi.scale),
      roi: { ...roi },
    });
  };

  const applyTextureRoi = () => {
    const texture = getTexture();
    if (!texture) return;
    applyPlanarRoiToDisplayTexture(texture, DEFAULT_PLANAR_ROI, getSolverResolution());
  };

  const applyCamera = () => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const aspect = width / height;
    // Fixed full-frame camera: placement is UV, not frustum zoom.
    if (aspect >= 1) {
      camera.left = -aspect;
      camera.right = aspect;
      camera.top = 1;
      camera.bottom = -1;
    } else {
      camera.left = -1;
      camera.right = 1;
      camera.top = 1 / aspect;
      camera.bottom = -1 / aspect;
    }
    camera.updateProjectionMatrix();
  };

  /** Map client pixel → domain UV under the current ROI. */
  const clientToDomainUv = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const side = Math.max(1, Math.min(rect.width, rect.height));
    const nx = 0.5 + (clientX - rect.left - rect.width / 2) / side;
    const ny = 0.5 - (clientY - rect.top - rect.height / 2) / side;
    const r = clampPlanarRoi(roi);
    const span = planarRoiSpan(r.scale);
    return {
      u: r.centerU - span * 0.5 + nx * span,
      v: r.centerV - span * 0.5 + ny * span,
    };
  };

  const zoomBy = (factor: number, cursorClient?: { x: number; y: number }) => {
    if (cursorClient) {
      const uv = clientToDomainUv(cursorClient.x, cursorClient.y);
      roi = zoomPlanarRoiAt(roi, factor, uv.u, uv.v);
    } else {
      roi = zoomPlanarRoiAt(roi, factor, roi.centerU, roi.centerV);
    }
    applyTextureRoi();
    notify();
    return roi.scale;
  };

  const resetView = () => {
    roi = { ...DEFAULT_PLANAR_ROI };
    applyTextureRoi();
    applyCamera();
    notify();
  };

  const setRoi = (next: PlanarRoi) => {
    roi = clampPlanarRoi(next);
    applyTextureRoi();
    notify();
    return roi;
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const r = clampPlanarRoi(roi);
    // Trackpad horizontal pan when focused.
    if (r.scale > PLANAR_ROI_MIN_SCALE + 1e-6 && Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.15) {
      const span = planarRoiSpan(r.scale);
      roi = panPlanarRoi(roi, (event.deltaX / Math.max(1, canvas.clientWidth)) * span, 0);
      applyTextureRoi();
      notify();
      return;
    }
    const factor = event.deltaY > 0 ? 1 / PLANAR_ZOOM_STEP : PLANAR_ZOOM_STEP;
    zoomBy(factor, { x: event.clientX, y: event.clientY });
  };

  const onPointerDown = (event: PointerEvent) => {
    const focused = roi.scale > PLANAR_ROI_MIN_SCALE + 1e-6;
    const wantPan = event.button === 1
      || event.button === 2
      || (event.button === 0 && (event.altKey || event.metaKey || focused));
    if (!wantPan) return;
    event.preventDefault();
    dragging = true;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) return;
    const span = planarRoiSpan(roi.scale);
    const side = Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight));
    const dU = -(event.clientX - lastClientX) / side * span;
    const dV = (event.clientY - lastClientY) / side * span;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    roi = panPlanarRoi(roi, dU, dV);
    applyTextureRoi();
    notify();
  };

  const endDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // already released
    }
    canvas.style.cursor = '';
  };

  const onDblClick = (event: MouseEvent) => {
    event.preventDefault();
    resetView();
  };

  const onContextMenu = (event: Event) => {
    if (roi.scale > PLANAR_ROI_MIN_SCALE + 1e-6) event.preventDefault();
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', onContextMenu);

  applyCamera();
  applyTextureRoi();

  return {
    getZoom: () => roi.scale,
    getRoi: () => ({ ...roi }),
    setRoi,
    zoomBy,
    resetView,
    applyCamera,
    applyTextureRoi,
    dispose: () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('dblclick', onDblClick);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.style.cursor = '';
    },
  };
}

function usePlanarRuntime(
  {
    controls,
    backgroundColor,
    resetToken, showGrid = false,
    onStatus,
    onMetrics,
    onViewChange,
  }: FlameViewportProps,
  handleRef: Ref<FlameViewportHandle | null>,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef(showGrid);
  useEffect(() => { gridRef.current = showGrid; }, [showGrid]);
  const controlsRef = useRef(controls);
  const backgroundRgbRef = useRef<ReturnType<typeof viewportColorToLinearRgb>>(
    INITIAL_BACKGROUND_RGB,
  );
  const resetTokenRef = useRef(resetToken);
  const statusRef = useRef(onStatus);
  const metricsRef = useRef(onMetrics);
  const onViewChangeRef = useRef(onViewChange);
  const viewControllerRef = useRef<PlanarViewController | null>(null);
  const readyRef = useRef(false);
  const captureGpuPassProfileRef = useRef<
    ((options?: CaptureGpuPassProfileOptions) => Promise<GpuPassProfileReport>) | null
  >(null);

  useEffect(() => { controlsRef.current = controls; }, [controls]);
  useEffect(() => {
    backgroundRgbRef.current = viewportColorToLinearRgb(backgroundColor);
  }, [backgroundColor]);
  useEffect(() => { resetTokenRef.current = resetToken; }, [resetToken]);
  useEffect(() => { statusRef.current = onStatus; }, [onStatus]);
  useEffect(() => { metricsRef.current = onMetrics; }, [onMetrics]);
  useEffect(() => { onViewChangeRef.current = onViewChange; }, [onViewChange]);

  useImperativeHandle(handleRef, () => ({
    isReady: () => readyRef.current && !!(viewControllerRef.current),
    getZoom: () => viewControllerRef.current?.getZoom() ?? PLANAR_ROI_MIN_SCALE,
    zoomBy: (factor: number) => viewControllerRef.current?.zoomBy(factor) ?? PLANAR_ROI_MIN_SCALE,
    zoomIn: () => viewControllerRef.current?.zoomBy(PLANAR_ZOOM_STEP) ?? PLANAR_ROI_MIN_SCALE,
    zoomOut: () => viewControllerRef.current?.zoomBy(1 / PLANAR_ZOOM_STEP) ?? PLANAR_ROI_MIN_SCALE,
    resetView: () => {
      viewControllerRef.current?.resetView();
    },
    getRoi: () => viewControllerRef.current?.getRoi() ?? { centerU: 0.5, centerV: 0.5, scale: 1 },
    setRoi: (roi) => {
      viewControllerRef.current?.setRoi(roi);
    },
    captureGpuPassProfile: (options) => {
      const run = captureGpuPassProfileRef.current;
      if (!run) {
        return Promise.reject(new Error('Planar2D n’est pas encore prêt pour le profilage GPU.'));
      }
      return run(options);
    },
    capturePng: () => new Promise<string>((resolve, reject) => {
      const canvas = canvasRef.current;
      if (!canvas || !readyRef.current) {
        reject(new Error('Planar2D n’est pas encore prêt pour une capture PNG.'));
        return;
      }
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Le navigateur n’a pas pu encoder le PNG 2D.'));
          return;
        }
        const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
        const fileName = `flame-lab-planar-${timestamp}.png`;
        downloadBlob(blob, fileName);
        resolve(fileName);
      }, 'image/png');
    }),
  }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const scope = new DisposableScope();
    let resizeObserver: ResizeObserver | null = null;
    let visibilityHandler: (() => void) | null = null;
    readyRef.current = false;
    const report = (status: RuntimeStatus) => {
      if (!scope.isDisposed) statusRef.current(status);
    };

    const initialize = async () => {
      report({ phase: 'initializing', message: 'Création du GPUDevice partagé…' });
      const runtime = await createGpuRuntime({
        onUnexpectedDeviceLoss: (message) => report({ phase: 'error', message: `GPUDevice perdu : ${message}` }),
        onUncapturedError: (message) => report({ phase: 'error', message: `Erreur WebGPU : ${message}` }),
      });
      const { capabilities, device } = runtime;
      scope.add(() => {
        // Drain in-flight encodes / timestamp maps before destroy so StrictMode
        // remounts and 2D↔3D switches cannot lose the device.
        const owned = device;
        void owned.queue.onSubmittedWorkDone()
          .catch(() => undefined)
          .finally(() => {
            try {
              owned.destroy();
            } catch {
              // Already lost or destroyed.
            }
          });
      });
      if (scope.isDisposed) return;

      type RendererOptions = ConstructorParameters<typeof THREE.WebGPURenderer>[0] & {
        device: GPUDevice;
      };
      // r188: `trackTimestamp` is gone; render timing goes through GPUTimer below.
      const renderer = new THREE.WebGPURenderer({
        canvas,
        device,
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
      } as RendererOptions);
      scope.add(() => {
        renderer.setAnimationLoop(null);
        renderer.dispose();
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = controlsRef.current.exposure;
      // Cool studio black matches Volume3D; avoids pure black crush on smoke.
      renderer.setClearColor(0x050508, 1);
      // Slightly higher DPR than volume (planar composite is a single blit).
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      await renderer.init();
      if (scope.isDisposed) return;

      const rendererDevice = (renderer.backend as unknown as { device?: GPUDevice }).device;
      if (rendererDevice !== device) {
        throw new Error('Invariant violé : Three.js et le solveur n’utilisent pas le même GPUDevice.');
      }

      report({ phase: 'initializing', message: 'Compilation MAC, BFECC, CFL et multigrille…' });
      // Mutable sim handle: placement can densify the MAC grid (focus re-solve).
      // SIMULATION_* stays 768 for numerics:check; densify uses planarResolutionForRoiScale.
      if (PLANAR_BASE_RESOLUTION !== SIMULATION_WIDTH || PLANAR_BASE_RESOLUTION !== SIMULATION_HEIGHT) {
        throw new Error(
          `Invariant : PLANAR_BASE_RESOLUTION (${PLANAR_BASE_RESOLUTION}) ≠ MAC de base ${SIMULATION_WIDTH}×${SIMULATION_HEIGHT}.`,
        );
      }
      const sim = {
        solver: await FlameMacSolver.create(
          device,
          SIMULATION_WIDTH,
          SIMULATION_HEIGHT,
          controlsRef.current,
          backgroundRgbRef.current,
        ),
        resolution: SIMULATION_WIDTH,
        texture: null as THREE.ExternalTexture | null,
      };
      scope.add(() => {
        sim.solver.dispose();
        sim.texture?.dispose();
      });
      if (scope.isDisposed) return;

      let gpuTimestampSampler: PlanarGpuTimestampSampler | null = null;
      let gpuTimingStatus: GpuTimingStatus = capabilities.timestampQuery
        ? 'warming'
        : 'unavailable';
      if (capabilities.timestampQuery) {
        try {
          gpuTimestampSampler = new PlanarGpuTimestampSampler(device, performance.now());
          scope.add(() => gpuTimestampSampler?.dispose());
        } catch {
          gpuTimingStatus = 'error';
        }
      }

      type PlanarCaptureJob = {
        remaining: number;
        sampleCount: number;
        samples: PlanarGpuPassSample[];
        resolve: (report: GpuPassProfileReport) => void;
        reject: (error: Error) => void;
        timeoutId: ReturnType<typeof setTimeout>;
      };
      let captureJob: PlanarCaptureJob | null = null;
      const finishCaptureJob = (error?: Error) => {
        if (!captureJob) return;
        clearTimeout(captureJob.timeoutId);
        const job = captureJob;
        captureJob = null;
        if (error) job.reject(error);
      };
      captureGpuPassProfileRef.current = (options) => {
        if (scope.isDisposed || !readyRef.current) {
          return Promise.reject(new Error('Planar2D n’est pas encore prêt pour le profilage GPU.'));
        }
        if (!gpuTimestampSampler || gpuTimingStatus === 'unavailable') {
          return Promise.reject(new Error(
            'Les timestamps GPU natifs sont indisponibles sur ce device (timestamp-query).',
          ));
        }
        if (captureJob) {
          return Promise.reject(new Error('Une capture GPU Planar2D est déjà en cours.'));
        }
        const sampleCount = planarGpuPassSampleCountFromOptions(options);
        return new Promise<GpuPassProfileReport>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            finishCaptureJob(new Error('Capture GPU Planar2D expirée (timestamps trop lents).'));
          }, 20_000);
          captureJob = {
            remaining: sampleCount,
            sampleCount,
            samples: [],
            resolve,
            reject,
            timeoutId,
          };
        });
      };
      scope.add(() => {
        finishCaptureJob(new Error('Viewport Planar2D détruit pendant la capture GPU.'));
        captureGpuPassProfileRef.current = null;
      });

      const displayTarget = createPlanarDisplayTarget(device);
      scope.add(() => displayTarget.dispose());

      const geometry = new THREE.PlaneGeometry(2, 2);
      scope.add(() => geometry.dispose());
      // One ExternalTexture for the session (C4). Rebind mid-session throws
      // "Texture already initialized" on Three r185 WebGPU.
      const displayTexture = new THREE.ExternalTexture(displayTarget.texture);
      displayTexture.name = 'flame-fluid/display';
      displayTexture.colorSpace = THREE.LinearSRGBColorSpace;
      displayTexture.minFilter = THREE.LinearFilter;
      displayTexture.magFilter = THREE.LinearFilter;
      displayTexture.generateMipmaps = false;
      displayTexture.flipY = false;
      displayTexture.wrapS = THREE.ClampToEdgeWrapping;
      displayTexture.wrapT = THREE.ClampToEdgeWrapping;
      sim.texture = displayTexture;
      const material = new THREE.MeshBasicMaterial({
        map: displayTexture,
        toneMapped: true,
        depthTest: false,
        depthWrite: false,
        // Slight warm lift so linear upscale does not look ashy on dark UI.
        color: 0xfff6ef,
      });
      scope.add(() => material.dispose());
      const quad = new THREE.Mesh(geometry, material);
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x050508);
      scene.add(quad);
      scope.add(() => {
        scene.remove(quad);
        scene.clear();
      });

      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      camera.position.z = 1;

      let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
      let rebuildGeneration = 0;
      let focusRebuildBusy = false;
      /** Latest resolution requested while a rebuild is in flight (or debounced). */
      let pendingFocusResolution: number | null = null;
      let requestedSimulationSeconds = 0;

      const blitSolverToDisplay = (force = false) => {
        if (scope.isDisposed || (!force && focusRebuildBusy)) return;
        copySolverOutputToDisplay(
          device,
          sim.solver.outputTexture,
          displayTarget.texture,
          sim.solver.width,
          sim.solver.height,
        );
      };

      const scheduleFocusRebuild = (desired: number) => {
        if (!isPlanarMacDensifyEnabled()) return;
        if (scope.isDisposed) return;
        // Always remember the latest target so mid-rebuild zoom is not dropped.
        pendingFocusResolution = desired;
        if (focusRebuildBusy) return;
        if (rebuildTimer) clearTimeout(rebuildTimer);
        rebuildTimer = setTimeout(() => {
          rebuildTimer = null;
          const target = pendingFocusResolution;
          pendingFocusResolution = null;
          if (target != null) void rebuildSolverForPlacement(target);
        }, RESOLUTION_REBUILD_DEBOUNCE_MS);
      };

      const viewController = createPlanarViewController(
        canvas,
        camera,
        () => sim.texture,
        () => sim.resolution,
        (view) => {
          sim.solver.viewRoi = view.roi;
          // Always the live MAC after rebuild — never the would-be densify target.
          onViewChangeRef.current?.({
            zoom: view.zoom,
            resolution: sim.resolution,
          });
          scheduleFocusRebuild(view.resolution);
        },
      );
      viewControllerRef.current = viewController;
      scope.add(() => {
        if (rebuildTimer) clearTimeout(rebuildTimer);
        viewController.dispose();
        if (viewControllerRef.current === viewController) {
          viewControllerRef.current = null;
        }
        readyRef.current = false;
      });

      blitSolverToDisplay();
      viewController.applyTextureRoi();

      const rebuildSolverForPlacement = async (nextResolution: number) => {
        if (scope.isDisposed || nextResolution === sim.resolution) {
          // Still apply any newer pending target (e.g. user zoomed past then back).
          if (pendingFocusResolution != null && pendingFocusResolution !== sim.resolution) {
            const queued = pendingFocusResolution;
            pendingFocusResolution = null;
            void rebuildSolverForPlacement(queued);
          }
          return;
        }
        focusRebuildBusy = true;
        const generation = ++rebuildGeneration;
        const previousResolution = sim.resolution;
        report({
          phase: 'ready',
          message: `Placement focus · recalcul MAC ${nextResolution}²…`,
        });
        try {
          // Drain in-flight encodes before destroy — avoids device loss on
          // dispose-while-submit during densify zoom.
          try {
            await device.queue.onSubmittedWorkDone();
          } catch {
            // Device may already be lost; fall through to create attempt.
          }
          if (scope.isDisposed || generation !== rebuildGeneration) return;

          // Free the old grid BEFORE allocating the denser one (no 2× peak).
          // Display ExternalTexture stays bound to the stable blit target.
          // Avoid ExternalTexture.dispose() here (Three WebGPU re-init hazard).
          const previousSolver = sim.solver;
          previousSolver.dispose();

          let nextSolver: FlameMacSolver | null = null;
          let usedResolution = nextResolution;
          try {
            nextSolver = await FlameMacSolver.create(
              device,
              nextResolution,
              nextResolution,
              controlsRef.current,
              backgroundRgbRef.current,
            );
          } catch (primaryError) {
            // Recreate at the previous (or base) resolution so the sim never dies.
            const fallback = previousResolution > 0
              ? previousResolution
              : SIMULATION_WIDTH;
            usedResolution = fallback;
            try {
              nextSolver = await FlameMacSolver.create(
                device,
                fallback,
                fallback,
                controlsRef.current,
                backgroundRgbRef.current,
              );
              const detail = primaryError instanceof Error
                ? primaryError.message
                : 'allocation densifiée impossible';
              report({
                phase: 'ready',
                message: `Densify MAC ${nextResolution}² refusé (${detail}) · reprise ${fallback}²`,
              });
            } catch (fallbackError) {
              if (!scope.isDisposed) {
                report({
                  phase: 'error',
                  message: fallbackError instanceof Error
                    ? `Focus 2D stoppé : ${fallbackError.message}`
                    : 'Focus 2D stoppé : impossible de recréer le solveur MAC.',
                });
                // No live solver left — halt the frame loop safely.
                try {
                  renderer.setAnimationLoop(null);
                } catch {
                  // ignore
                }
                readyRef.current = false;
              }
              return;
            }
          }

          if (scope.isDisposed || generation !== rebuildGeneration) {
            nextSolver.dispose();
            return;
          }

          nextSolver.viewRoi = viewController.getRoi();
          nextSolver.compose(controlsRef.current, 0, backgroundRgbRef.current);
          sim.solver = nextSolver;
          sim.resolution = usedResolution;
          requestedSimulationSeconds = 0;
          // Honest reset: FlameMacSolver.create() already reset+compose.
          // Not a conservative field remap (PLANAR_DENSIFY_FIELD_POLICY).
          blitSolverToDisplay(true);
          viewController.applyTextureRoi();
          if (usedResolution === nextResolution) {
            report({
              phase: 'ready',
              message:
                `Focus ${viewController.getZoom().toFixed(2)}× · MAC ${usedResolution}²`
                + ` · champs réinitialisés (${PLANAR_DENSIFY_FIELD_POLICY})`,
            });
          }
          onViewChangeRef.current?.({
            zoom: viewController.getZoom(),
            resolution: usedResolution,
          });
        } catch (error) {
          if (!scope.isDisposed) {
            report({
              phase: 'error',
              message: error instanceof Error
                ? error.message
                : 'Échec du recalcul de résolution focus.',
            });
          }
        } finally {
          focusRebuildBusy = false;
          // Chain the latest zoom target if it changed during this rebuild.
          if (
            !scope.isDisposed
            && pendingFocusResolution != null
            && pendingFocusResolution !== sim.resolution
          ) {
            const queued = pendingFocusResolution;
            pendingFocusResolution = null;
            void rebuildSolverForPlacement(queued);
          } else {
            pendingFocusResolution = null;
          }
        }
      };

      const gpuResources = createGpuResourceTelemetryTracker();
      let previousCanvasSize = '';
      const resize = () => {
        if (scope.isDisposed) return;
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(1, Math.floor(rect.width));
        const height = Math.max(1, Math.floor(rect.height));
        viewController.applyCamera();
        const nextCanvasSize = `${width}×${height}@${renderer.getPixelRatio().toFixed(3)}`;
        if (nextCanvasSize !== previousCanvasSize) {
          gpuResources.recordResize(previousCanvasSize
            ? `viewport ${previousCanvasSize} → ${nextCanvasSize}`
            : `initialisation viewport ${nextCanvasSize}`);
          previousCanvasSize = nextCanvasSize;
        }
        renderer.setSize(width, height, false);
      };
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
      scope.add(() => resizeObserver?.disconnect());
      resize();

      await renderer.compileAsync(scene, camera);
      if (scope.isDisposed) return;

      readyRef.current = true;
      report({
        phase: 'ready',
        message: `${sim.solver.pressureLevelCount} niveaux multigrille · MAC ${sim.resolution}² · placement UV (molette)`,
      });

      let previousMilliseconds: number | undefined;
      let accumulator = 0;
      // This CPU clock is the fixed-step time requested from the solver. The
      // exact integrated dt is CFL-clamped in GPU shaders and is not read back.
      // requestedSimulationSeconds is shared with focus rebuild (declared above).
      let appliedResetToken = resetTokenRef.current;
      let lastMetricUpdate = performance.now();
      let lastDispatches = 0;
      let suspended = document.hidden;
      let fpsWindowStart = performance.now();
      let framesInWindow = 0;
      let lastFps = 0;
      let overloadFrames = 0;
      let droppedSimulationSeconds = 0;
      let recentFrames = 0;
      let recentOverloadFrames = 0;
      let recentDroppedSimulationSeconds = 0;
      const frameCpuSamples: number[] = [];
      const frameIntervalSamples: number[] = [];
      const simulationCpuSamples: number[] = [];
      const renderCpuSamples: number[] = [];
      const substepSamples: number[] = [];
      const dispatchesPerFrameSamples: number[] = [];
      const submissionsPerFrameSamples: number[] = [];
      const gpuComputeSamples: number[] = [];
      const gpuRenderSamples: number[] = [];
      let lastGpuComputeMs = 0;
      let lastGpuRenderMs = 0;
      let gpuTimingGeneration = 0;
      let gpuTimingFailed = gpuTimingStatus === 'error';
      let gpuRenderResolvePending = false;
      let nextGpuRenderResolveAt = performance.now() + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;
      // r188 replaced renderer.resolveTimestampsAsync(RENDER) with GPUTimer
      // (not yet in @types/three 0.187): one timed frame every resolve interval.
      const GpuTimer = (THREE as unknown as { GPUTimer?: new (renderer: THREE.WebGPURenderer) => GpuRenderTimer }).GPUTimer;
      const gpuRenderTimer = capabilities.timestampQuery && GpuTimer ? new GpuTimer(renderer) : null;

      const percentile = (samples: number[], ratio: number) => {
        if (samples.length === 0) return 0;
        const sorted = samples.toSorted((a, b) => a - b);
        const index = Math.min(
          sorted.length - 1,
          Math.max(0, Math.ceil(sorted.length * ratio) - 1),
        );
        return sorted[index] ?? 0;
      };
      const pushSample = (samples: number[], value: number) => {
        if (!Number.isFinite(value) || value < 0) return;
        samples.push(value);
        if (samples.length > 120) samples.shift();
      };

      visibilityHandler = () => {
        suspended = document.hidden;
        previousMilliseconds = undefined;
        accumulator = 0;
        if (suspended) noteFrameIntervalGap('hidden');
        else resumeFrameIntervalRecording();
      };
      document.addEventListener('visibilitychange', visibilityHandler);
      scope.add(() => {
        if (visibilityHandler) {
          document.removeEventListener('visibilitychange', visibilityHandler);
        }
        noteFrameIntervalGap('backend-switch');
      });

      resumeFrameIntervalRecording();
      renderer.setAnimationLoop((timeMilliseconds: number) => {
        if (scope.isDisposed) return;
        const frameCpuStart = performance.now();
        sim.solver.showGrid = gridRef.current;
        const currentControls = controlsRef.current;
        renderer.toneMappingExposure = currentControls.exposure;

        if (!focusRebuildBusy && resetTokenRef.current !== appliedResetToken) {
          sim.solver.reset(currentControls, backgroundRgbRef.current);
          appliedResetToken = resetTokenRef.current;
          accumulator = 0;
          requestedSimulationSeconds = 0;
          previousMilliseconds = timeMilliseconds;
          overloadFrames = 0;
          droppedSimulationSeconds = 0;
          recentFrames = 0;
          recentOverloadFrames = 0;
          recentDroppedSimulationSeconds = 0;
          frameCpuSamples.length = 0;
          simulationCpuSamples.length = 0;
          renderCpuSamples.length = 0;
          substepSamples.length = 0;
          dispatchesPerFrameSamples.length = 0;
          submissionsPerFrameSamples.length = 0;
          gpuComputeSamples.length = 0;
          gpuRenderSamples.length = 0;
          lastGpuComputeMs = 0;
          lastGpuRenderMs = 0;
          gpuTimingGeneration += 1;
          gpuTimingFailed = false;
          gpuTimingStatus = capabilities.timestampQuery && gpuTimestampSampler
            ? 'warming'
            : capabilities.timestampQuery ? 'error' : 'unavailable';
          gpuTimestampSampler?.reset(timeMilliseconds);
          nextGpuRenderResolveAt = timeMilliseconds + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;
          lastMetricUpdate = timeMilliseconds;
        }

        if (suspended) {
          previousMilliseconds = timeMilliseconds;
          accumulator = 0;
          return;
        }

        const rawRealDelta = previousMilliseconds === undefined
          ? 0
          : Math.max(0, (timeMilliseconds - previousMilliseconds) * 0.001);
        const realDelta = Math.min(rawRealDelta, 0.05);
        if (previousMilliseconds !== undefined) {
          pushSample(frameIntervalSamples, rawRealDelta * 1000);
        }
        previousMilliseconds = timeMilliseconds;

        let substeps = 0;
        let dispatchesThisFrame = 0;
        let submissionsThisFrame = 0;
        let droppedThisFrame = currentControls.paused
          ? 0
          : Math.max(0, rawRealDelta - realDelta) * currentControls.simulationSpeed;
        const forceGpuCapture = Boolean(
          captureJob
          && gpuTimestampSampler
          && !focusRebuildBusy
          && gpuTimestampSampler.canCapture,
        );
        if (forceGpuCapture) {
          gpuTimestampSampler?.beginForcedFrame();
        } else {
          gpuTimestampSampler?.beginFrame(timeMilliseconds);
        }
        const simulationCpuStart = performance.now();
        measureRuntimeScope('planar.simulation-submit', () => {
          if (focusRebuildBusy) {
            accumulator = 0;
            return;
          }
          if (currentControls.paused) {
            accumulator = 0;
            dispatchesThisFrame = sim.solver.compose(
              currentControls,
              requestedSimulationSeconds,
              backgroundRgbRef.current,
              gpuTimestampSampler ?? undefined,
            );
            submissionsThisFrame = 1;
          } else {
            accumulator += realDelta * currentControls.simulationSpeed;
            while (accumulator >= FIXED_TIME_STEP && substeps < MAX_SUBSTEPS) {
              requestedSimulationSeconds += FIXED_TIME_STEP;
              accumulator -= FIXED_TIME_STEP;
              substeps += 1;
            }
            if (substeps > 0) {
              const firstElapsed = requestedSimulationSeconds
                - (substeps - 1) * FIXED_TIME_STEP;
              const frame = sim.solver.runFrame(
                substeps,
                FIXED_TIME_STEP,
                firstElapsed,
                currentControls,
                backgroundRgbRef.current,
                gpuTimestampSampler ?? undefined,
              );
              lastDispatches = frame.dispatches;
              dispatchesThisFrame += frame.dispatches;
              submissionsThisFrame += frame.submissions;
            }
            if (substeps === MAX_SUBSTEPS) {
              const leftover = accumulator - FIXED_TIME_STEP;
              if (leftover > 0) {
                droppedThisFrame += leftover;
              }
              accumulator = Math.min(accumulator, FIXED_TIME_STEP);
            }
          }
        });
        const computeTimestampPromise = gpuTimestampSampler?.resolveFrame() ?? null;
        if (computeTimestampPromise) {
          submissionsThisFrame += 1;
          const generation = gpuTimingGeneration;
          const capturedDispatches = dispatchesThisFrame;
          const capturedSimSeconds = requestedSimulationSeconds;
          const collecting = forceGpuCapture;
          void computeTimestampPromise.then((milliseconds) => {
            if (
              scope.isDisposed
              || generation !== gpuTimingGeneration
              || gpuTimingFailed
              || !Number.isFinite(milliseconds)
              || milliseconds === null
              || milliseconds < 0
            ) return;
            lastGpuComputeMs = milliseconds;
            pushSample(gpuComputeSamples, milliseconds);
            gpuTimingStatus = 'active';
            if (!collecting || !captureJob) return;
            captureJob.samples.push({
              computeMs: milliseconds,
              dispatches: capturedDispatches,
              simulatedSeconds: capturedSimSeconds,
            });
            if (captureJob.samples.length < captureJob.sampleCount) return;
            const job = captureJob;
            captureJob = null;
            clearTimeout(job.timeoutId);
            job.resolve(buildPlanarGpuPassProfile({
              samples: job.samples,
              sampleCount: job.sampleCount,
              gridResolution: sim.resolution,
              pressureLevels: sim.solver.pressureLevelCount,
              canvasWidth: canvas.clientWidth,
              canvasHeight: canvas.clientHeight,
              pixelRatio: renderer.getPixelRatio(),
              adapterVendor: capabilities.adapterVendor ?? null,
              adapterArchitecture: capabilities.adapterArchitecture ?? null,
              adapterDevice: capabilities.adapterDevice ?? null,
            }));
          }).catch(() => {
            if (!scope.isDisposed && generation === gpuTimingGeneration) {
              gpuTimingFailed = true;
              gpuTimingStatus = 'error';
            }
            if (collecting) {
              finishCaptureJob(new Error('Échec de lecture des timestamps GPU Planar2D.'));
            }
          });
        }
        if (droppedThisFrame > 0) {
          droppedSimulationSeconds += droppedThisFrame;
          recentDroppedSimulationSeconds += droppedThisFrame;
          overloadFrames += 1;
          recentOverloadFrames += 1;
        }
        recentFrames += 1;
        const simulationCpuMs = performance.now() - simulationCpuStart;
        pushSample(simulationCpuSamples, simulationCpuMs);
        pushSample(substepSamples, substeps);
        pushSample(dispatchesPerFrameSamples, dispatchesThisFrame);
        pushSample(submissionsPerFrameSamples, submissionsThisFrame);

        const renderCpuStart = performance.now();
        const timeGpuRender = gpuRenderTimer !== null
          && !gpuTimingFailed
          && !gpuRenderResolvePending
          && renderCpuStart >= nextGpuRenderResolveAt;
        let gpuRenderTiming: ReturnType<GpuRenderTimer['end']> | null = null;
        measureRuntimeScope('planar.render', () => {
          blitSolverToDisplay();
          if (timeGpuRender) gpuRenderTimer.begin();
          try {
            renderer.render(scene, camera);
          } finally {
            if (timeGpuRender) gpuRenderTiming = gpuRenderTimer.end();
          }
        });
        const renderCpuMs = performance.now() - renderCpuStart;
        pushSample(renderCpuSamples, renderCpuMs);

        framesInWindow += 1;
        const now = performance.now();
        if (gpuRenderTiming !== null) {
          gpuRenderResolvePending = true;
          nextGpuRenderResolveAt = now + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;
          const generation = gpuTimingGeneration;
          void (gpuRenderTiming as ReturnType<GpuRenderTimer['end']>)
            .then((timing) => timing?.delta)
            .then((milliseconds) => {
              if (
                scope.isDisposed
                || generation !== gpuTimingGeneration
                || gpuTimingFailed
                || !Number.isFinite(milliseconds)
                || milliseconds === undefined
                || milliseconds < 0
              ) return;
              lastGpuRenderMs = milliseconds;
              pushSample(gpuRenderSamples, milliseconds);
              gpuTimingStatus = 'active';
            })
            .catch(() => {
              if (!scope.isDisposed && generation === gpuTimingGeneration) {
                gpuTimingFailed = true;
                gpuTimingStatus = 'error';
              }
            })
            .finally(() => {
              gpuRenderResolvePending = false;
            });
        }
        if (now - fpsWindowStart >= 500) {
          lastFps = (framesInWindow * 1000) / Math.max(1, now - fpsWindowStart);
          framesInWindow = 0;
          fpsWindowStart = now;
        }
        const frameCpuMs = performance.now() - frameCpuStart;
        pushSample(frameCpuSamples, frameCpuMs);
        if (rawRealDelta > 0) {
          recordRenderedFrameInterval({
            intervalMs: rawRealDelta * 1000,
            frameCpuMs,
            simulationCpuMs: simulationCpuMs,
            renderCpuMs,
            backend: 'planar2d',
            paused: currentControls.paused,
          });
        }

        if (timeMilliseconds - lastMetricUpdate >= 500) {
          gpuResources.observe(renderer.info.memory, 'ressources Three Planar2D');
          const metricWindowSeconds = Math.max(
            0.001,
            (timeMilliseconds - lastMetricUpdate) * 0.001,
          );
          metricsRef.current({
            dispatchesPerStep: lastDispatches,
            dispatchesPerFrameP95: percentile(dispatchesPerFrameSamples, 0.95),
            submissionsPerFrameP95: percentile(submissionsPerFrameSamples, 0.95),
            substeps,
            substepsP95: percentile(substepSamples, 0.95),
            // Backward-compatible alias. Consumers should prefer the explicit
            // requested/integrated pair below for Planar2D.
            simulatedSeconds: requestedSimulationSeconds,
            requestedSimulationSeconds,
            integratedSimulationSeconds: null,
            simulationTimeMethod: 'cpu-requested-fixed-step-v1',
            pressureLevels: sim.solver.pressureLevelCount,
            cflReductionLevels: sim.solver.cflReductionLevelCount,
            fps: lastFps,
            frameCpuMs,
            frameCpuP50Ms: percentile(frameCpuSamples, 0.5),
            frameCpuP95Ms: percentile(frameCpuSamples, 0.95),
            frameIntervalMs: frameIntervalSamples.at(-1) ?? 0,
            frameIntervalP50Ms: percentile(frameIntervalSamples, 0.5),
            frameIntervalP95Ms: percentile(frameIntervalSamples, 0.95),
            simulationCpuMs,
            simulationCpuP95Ms: percentile(simulationCpuSamples, 0.95),
            renderCpuMs,
            renderCpuP95Ms: percentile(renderCpuSamples, 0.95),
            gpuTimingStatus,
            gpuComputeMs: lastGpuComputeMs,
            gpuComputeP50Ms: percentile(gpuComputeSamples, 0.5),
            gpuComputeP95Ms: percentile(gpuComputeSamples, 0.95),
            gpuRenderMs: lastGpuRenderMs,
            gpuRenderP50Ms: percentile(gpuRenderSamples, 0.5),
            gpuRenderP95Ms: percentile(gpuRenderSamples, 0.95),
            gpuTimingSamples: Math.max(gpuComputeSamples.length, gpuRenderSamples.length),
            overloadFrames,
            droppedSimulationSeconds,
            recentOverloadRatio: recentOverloadFrames / Math.max(1, recentFrames),
            recentDroppedSimulationSeconds,
            metricWindowSeconds,
            canvasWidth: canvas.clientWidth,
            canvasHeight: canvas.clientHeight,
            pixelRatio: renderer.getPixelRatio(),
            gridResolution: sim.resolution,
            viewScale: viewController.getZoom(),
            capabilities,
            gpuResources: gpuResources.snapshot(),
          });
          lastMetricUpdate = timeMilliseconds;
          recentFrames = 0;
          recentOverloadFrames = 0;
          recentDroppedSimulationSeconds = 0;
        }
      });
    };

    void initialize().catch((error: unknown) => {
      if (scope.isDisposed) return;
      report({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Erreur WebGPU inconnue.',
      });
      scope.dispose();
    });

    return () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (visibilityHandler) {
        document.removeEventListener('visibilitychange', visibilityHandler);
        visibilityHandler = null;
      }
      scope.dispose();
    };
  }, []);

  return canvasRef;
}

/** Thin React shell; the WebGPU lifecycle stays isolated in usePlanarRuntime. */
export const FlameViewport = forwardRef<FlameViewportHandle, FlameViewportProps>(
  function FlameViewport(props, ref) {
    const canvasRef = usePlanarRuntime(props, ref);
    return (
      <canvas
        ref={canvasRef}
        className="flame-canvas"
        aria-label="Simulation 2D — molette zoom, glisser pour pan, double-clic recadrer"
      />
    );
  },
);
