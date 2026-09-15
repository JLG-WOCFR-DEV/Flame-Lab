import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  appendInteractionStrokePoint,
  createInteractionStroke,
  flamethrowerStreamLength,
  interactionPointForFlamethrower,
  normalizeInteractionDirection,
  quantizeWorldPoint,
  type InteractionStrokeV1,
  type VolumeInteractionHit,
  type VolumeInteractionSettings,
  type VolumeInteractionTool,
} from '../interactions/interactionStroke';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';

interface ViewportInteractionSurfaceProps {
  tool: VolumeInteractionTool;
  settings: VolumeInteractionSettings;
  disabled?: boolean;
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  onCommit: (stroke: InteractionStrokeV1) => void;
  onNotice: (notice: string) => void;
}

const TOOL_READY_NOTICE: Record<Exclude<VolumeInteractionTool, 'select'>, string> = {
  ignition: 'Cliquez et maintenez sur un objet, le sol ou une flaque pour l’allumer. ⌥ ou clic droit contrôle la caméra.',
  water: 'Tracez au sol pour laisser une flaque visuelle et refroidir. Pas d’extinction physique. ⌥ ou clic droit contrôle la caméra.',
  'liquid-fuel': 'Tracez au sol : le film apparaît sous le curseur. Allumez-le ensuite pour que la flamme avance. ⌥ ou clic droit contrôle la caméra.',
  flamethrower: 'Cliquez et maintenez vers le sol ou un objet. Le jet part de la vue et allume le carburant à l’impact. ⌥ ou clic droit contrôle la caméra.',
};

const TOOL_LIVE_NOTICE: Record<Exclude<VolumeInteractionTool, 'select'>, string> = {
  ignition: 'Chaleur locale en cours… Échap annule le geste et revient à Sélection.',
  water: 'Flaque visuelle en cours… Échap annule le geste et revient à Sélection.',
  'liquid-fuel': 'Dépôt de carburant en cours… Échap annule le geste et revient à Sélection.',
  flamethrower: 'Jet en cours… Échap annule le geste et revient à Sélection.',
};

function strokePointForHit(
  tool: Exclude<VolumeInteractionTool, 'select'>,
  hit: VolumeInteractionHit,
): readonly [number, number, number] {
  if (tool !== 'flamethrower') return hit.point;
  return interactionPointForFlamethrower(hit.origin, hit.direction, hit.point);
}

function withStrokeAim(
  stroke: InteractionStrokeV1,
  tool: Exclude<VolumeInteractionTool, 'select'>,
  hit: VolumeInteractionHit,
): InteractionStrokeV1 {
  const direction = normalizeInteractionDirection(hit.direction) ?? stroke.direction;
  if (tool !== 'flamethrower') {
    return direction ? { ...stroke, direction } : stroke;
  }
  const nozzle = strokePointForHit(tool, hit);
  return {
    ...stroke,
    ...(direction ? { direction } : {}),
    streamLength: flamethrowerStreamLength(nozzle, hit.point),
  };
}

function commitLiveStroke(
  tool: Exclude<VolumeInteractionTool, 'select'>,
  hit: VolumeInteractionHit,
  stroke: InteractionStrokeV1,
  onCommit: (stroke: InteractionStrokeV1) => void,
): void {
  const point = quantizeWorldPoint(strokePointForHit(tool, hit));
  if (!point) return;
  const aimed = withStrokeAim({ ...stroke, points: [point] }, tool, hit);
  onCommit({
    ...aimed,
    points: [point],
    sustain: true,
  });
}

export function ViewportInteractionSurface({
  tool,
  settings,
  disabled = false,
  volumeRef,
  onCommit,
  onNotice,
}: ViewportInteractionSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const ownerPointerRef = useRef<number | null>(null);
  const strokeRef = useRef<InteractionStrokeV1 | null>(null);
  const committedPointCountRef = useRef(0);
  const strokeSerialRef = useRef(0);
  const previewFrameRef = useRef<number | null>(null);
  const pendingPreviewRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const secondaryCameraGestureRef = useRef<{
    pointerId: number;
    surface: HTMLDivElement;
    lastClientX: number;
    lastClientY: number;
  } | null>(null);

  const hidePreview = useCallback(() => {
    const preview = previewRef.current;
    if (preview) preview.hidden = true;
  }, []);

  const cancelOwnedGesture = useCallback(() => {
    const owner = ownerPointerRef.current;
    const surface = surfaceRef.current;
    ownerPointerRef.current = null;
    strokeRef.current = null;
    committedPointCountRef.current = 0;
    volumeRef.current?.releaseInteractionSustain();
    if (owner !== null && surface?.hasPointerCapture(owner)) {
      try {
        surface.releasePointerCapture(owner);
      } catch {
        // The browser may already have released capture during device/window loss.
      }
    }
  }, [volumeRef]);

  const finishSecondaryCameraGesture = useCallback(() => {
    const gesture = secondaryCameraGestureRef.current;
    if (!gesture) return;
    secondaryCameraGestureRef.current = null;
    gesture.surface.dataset.cameraOverride = 'false';
    if (gesture.surface.hasPointerCapture(gesture.pointerId)) {
      try {
        gesture.surface.releasePointerCapture(gesture.pointerId);
      } catch {
        // The browser may already have released capture during cancellation.
      }
    }
  }, []);

  const renderPreview = useCallback((clientX: number, clientY: number) => {
    const surface = surfaceRef.current;
    const preview = previewRef.current;
    const viewport = volumeRef.current;
    if (!surface || !preview || !viewport?.isReady()) {
      hidePreview();
      return null;
    }
    const bounds = surface.getBoundingClientRect();
    const hit = viewport.pickInteractionTarget(clientX, clientY);
    const size = Math.round(30 + settings.radius * 48);
    preview.hidden = false;
    preview.dataset.valid = hit ? 'true' : 'false';
    preview.style.width = `${size}px`;
    preview.style.height = `${size}px`;
    preview.style.transform = `translate3d(${clientX - bounds.left - size / 2}px, ${clientY - bounds.top - size / 2}px, 0)`;
    return hit;
  }, [hidePreview, settings.radius, volumeRef]);

  const schedulePreview = useCallback((clientX: number, clientY: number) => {
    pendingPreviewRef.current = { clientX, clientY };
    if (previewFrameRef.current !== null) return;
    previewFrameRef.current = window.requestAnimationFrame(() => {
      previewFrameRef.current = null;
      const pending = pendingPreviewRef.current;
      pendingPreviewRef.current = null;
      if (pending) renderPreview(pending.clientX, pending.clientY);
    });
  }, [renderPreview]);

  useEffect(() => {
    cancelOwnedGesture();
    finishSecondaryCameraGesture();
    hidePreview();
    if (previewFrameRef.current !== null) {
      window.cancelAnimationFrame(previewFrameRef.current);
      previewFrameRef.current = null;
    }
    pendingPreviewRef.current = null;
    if (tool !== 'select' && !disabled) onNotice(TOOL_READY_NOTICE[tool]);
    return () => {
      cancelOwnedGesture();
      finishSecondaryCameraGesture();
      if (previewFrameRef.current !== null) window.cancelAnimationFrame(previewFrameRef.current);
      previewFrameRef.current = null;
      pendingPreviewRef.current = null;
    };
  }, [cancelOwnedGesture, disabled, finishSecondaryCameraGesture, hidePreview, onNotice, tool]);

  const publishReadyNotice = useEffectEvent(() => {
    if (tool !== 'select' && !disabled) onNotice(TOOL_READY_NOTICE[tool]);
  });

  useEffect(() => {
    const cancel = () => {
      cancelOwnedGesture();
      finishSecondaryCameraGesture();
      hidePreview();
    };
    const handleBlur = () => {
      cancel();
      publishReadyNotice();
    };
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('blur', handleBlur);
      cancel();
    };
  }, [cancelOwnedGesture, finishSecondaryCameraGesture, hidePreview]);

  useEffect(() => {
    if (tool === 'select' || disabled) return undefined;
    const setCameraOverride = (enabled: boolean) => {
      const surface = surfaceRef.current;
      if (!surface) return;
      if (enabled) {
        cancelOwnedGesture();
        finishSecondaryCameraGesture();
        hidePreview();
        surface.dataset.cameraOverride = 'true';
        surface.style.pointerEvents = 'none';
      } else {
        const secondaryActive = secondaryCameraGestureRef.current !== null;
        surface.dataset.cameraOverride = secondaryActive ? 'secondary' : 'false';
        surface.style.pointerEvents = '';
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Alt') setCameraOverride(true);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Alt' || !event.altKey) setCameraOverride(false);
    };
    const handleBlur = () => setCameraOverride(false);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      setCameraOverride(false);
    };
  }, [cancelOwnedGesture, disabled, finishSecondaryCameraGesture, hidePreview, tool]);

  if (tool === 'select' || disabled) return null;

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 2) {
      cancelOwnedGesture();
      hidePreview();
      const surface = event.currentTarget;
      surface.dataset.cameraOverride = 'secondary';
      try {
        surface.setPointerCapture(event.pointerId);
      } catch {
        surface.dataset.cameraOverride = 'false';
        return;
      }
      secondaryCameraGestureRef.current = {
        pointerId: event.pointerId,
        surface,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
      };
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.button !== 0 || event.altKey || ownerPointerRef.current !== null) return;
    const hit = renderPreview(event.clientX, event.clientY);
    if (!hit) {
      onNotice('Visez le sol du domaine, un objet, ou l’intérieur du volume.');
      return;
    }
    strokeSerialRef.current += 1;
    const id = `interaction-${String(strokeSerialRef.current).padStart(6, '0')}`;
    const nozzleOrHit = strokePointForHit(tool, hit);
    const stroke = createInteractionStroke({
      id,
      kind: tool,
      startedAtSimulationTime: hit.simulationTime,
      targetEmitterId: hit.emitterId,
      radius: settings.radius,
      amountPerSecond: settings.amountPerSecond,
      point: nozzleOrHit,
      direction: hit.direction,
      streamLength: tool === 'flamethrower'
        ? flamethrowerStreamLength(nozzleOrHit, hit.point)
        : undefined,
      sustain: true,
    });
    if (!stroke) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    ownerPointerRef.current = event.pointerId;
    strokeRef.current = stroke;
    committedPointCountRef.current = stroke.points.length;
    onCommit(stroke);
    onNotice(TOOL_LIVE_NOTICE[tool]);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const secondary = secondaryCameraGestureRef.current;
    if (secondary?.pointerId === event.pointerId) {
      const deltaX = event.clientX - secondary.lastClientX;
      const deltaY = event.clientY - secondary.lastClientY;
      secondary.lastClientX = event.clientX;
      secondary.lastClientY = event.clientY;
      volumeRef.current?.panCameraByViewportDelta(
        deltaX,
        deltaY,
        Math.max(1, secondary.surface.clientHeight),
      );
      event.preventDefault();
      return;
    }
    if (ownerPointerRef.current !== event.pointerId) {
      schedulePreview(event.clientX, event.clientY);
      return;
    }
    const hit = renderPreview(event.clientX, event.clientY);
    const stroke = strokeRef.current;
    if (!hit || !stroke) return;
    const aimed = withStrokeAim(stroke, tool, hit);
    const appended = appendInteractionStrokePoint(aimed, strokePointForHit(tool, hit));
    strokeRef.current = appended.stroke;
    committedPointCountRef.current = appended.stroke.points.length;
    commitLiveStroke(tool, hit, appended.stroke, onCommit);
  };

  const finishGesture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (secondaryCameraGestureRef.current?.pointerId === event.pointerId) {
      finishSecondaryCameraGesture();
      return;
    }
    if (ownerPointerRef.current !== event.pointerId) return;
    ownerPointerRef.current = null;
    strokeRef.current = null;
    committedPointCountRef.current = 0;
    volumeRef.current?.releaseInteractionSustain();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onNotice(TOOL_READY_NOTICE[tool]);
  };

  const previewStyle = { '--interaction-preview-radius': settings.radius } as CSSProperties;
  return (
    <div
      ref={surfaceRef}
      className="viewport-interaction-surface"
      data-tool={tool}
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishGesture}
      onPointerCancel={finishGesture}
      onLostPointerCapture={finishGesture}
      onContextMenu={(event) => event.preventDefault()}
      onPointerLeave={() => {
        if (ownerPointerRef.current === null && secondaryCameraGestureRef.current === null) hidePreview();
      }}
    >
      <div ref={previewRef} className="viewport-interaction-preview" style={previewStyle} hidden />
    </div>
  );
}
