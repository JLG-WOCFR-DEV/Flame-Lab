import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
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
  retargetInteractionStroke,
  type InteractionStrokeV1,
  type VolumeInteractionHit,
  type VolumeInteractionSettings,
  type VolumeInteractionTool,
  type VolumeInteractionKind,
} from '../interactions/interactionStroke';
import {breathRequestForDrag,type BreathImpulseRequest} from '../interactions/breathGesture';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';
import { useViewportInteractionPreview } from './ViewportInteractionPreview';

interface ViewportInteractionSurfaceProps {
  tool: Exclude<VolumeInteractionTool, 'match'>;
  settings: VolumeInteractionSettings;
  disabled?: boolean;
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  onCommit: (stroke: InteractionStrokeV1) => void;
  onBreath?: (request:BreathImpulseRequest)=>void;
  onNotice: (notice: string) => void;
}

const TOOL_READY_NOTICE: Record<Exclude<VolumeInteractionTool, 'select' | 'match'>, string> = {
  ignition: 'Cliquez et maintenez sur un objet, le sol ou une flaque pour l’allumer. ⌥ ou clic droit contrôle la caméra.',
  water: 'Visez une source chaude : flaque et vapeur visuelles. Étouffe visuellement — pas une extinction physique. ⌥ ou clic droit contrôle la caméra.',
  breath:'Cliquez-glissez dans la profondeur de la sélection, puis relâchez pour souffler. Impulsion visuelle de 0,4 s ; Alt ou clic droit contrôle la caméra.',
  'liquid-fuel': 'Tracez au sol : le film apparaît sous le curseur. Allumez-le ensuite pour que la flamme avance. ⌥ ou clic droit contrôle la caméra.',
  flamethrower: 'Cliquez et maintenez vers le sol ou un objet. Le jet part de la vue, reste collimaté, puis s’écrase à l’impact. ⌥ ou clic droit contrôle la caméra.',
};

const TOOL_LIVE_NOTICE: Record<Exclude<VolumeInteractionTool, 'select' | 'match'>, string> = {
  ignition: 'Chaleur locale en cours… Échap annule le geste et revient à Sélection.',
  water: 'Eau et vapeur visuelles… Échap annule le geste et revient à Sélection.',
  breath:'Glissez pour orienter le souffle, puis relâchez. Échap annule le geste.',
  'liquid-fuel': 'Dépôt de carburant en cours… Échap annule le geste et revient à Sélection.',
  flamethrower: 'Jet en cours… Échap annule le geste et revient à Sélection.',
};

function strokePointForHit(
  tool: VolumeInteractionKind,
  hit: VolumeInteractionHit,
): readonly [number, number, number] {
  if (tool !== 'flamethrower') return hit.point;
  return interactionPointForFlamethrower(hit.origin, hit.direction, hit.point);
}

function withStrokeAim(
  stroke: InteractionStrokeV1,
  tool: VolumeInteractionKind,
  hit: VolumeInteractionHit,
): InteractionStrokeV1 {
  stroke = retargetInteractionStroke(stroke, hit);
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
  tool: VolumeInteractionKind,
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
  onBreath,
  onNotice,
}: ViewportInteractionSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const { hidePreview, renderPreview, schedulePreview, preview } = useViewportInteractionPreview(
    surfaceRef, volumeRef, tool, settings.radius, disabled,
  );
  const ownerPointerRef = useRef<number | null>(null);
  const strokeRef = useRef<InteractionStrokeV1 | null>(null);
  const committedPointCountRef = useRef(0);
  const strokeSerialRef = useRef(0);
  const breathRef=useRef<{point:readonly [number,number,number];x:number;y:number}|null>(null);
  const breathArrowRootRef=useRef<HTMLDivElement|null>(null);
  const breathArrowRef=useRef<SVGPathElement|null>(null);
  const breathHaloRef=useRef<SVGPathElement|null>(null);
  const secondaryCameraGestureRef = useRef<{
    pointerId: number;
    surface: HTMLDivElement;
    lastClientX: number;
    lastClientY: number;
  } | null>(null);

  const cancelOwnedGesture = useCallback(() => {
    const owner = ownerPointerRef.current;
    const surface = surfaceRef.current;
    ownerPointerRef.current = null;
    strokeRef.current = null;
    breathRef.current=null;
    if(breathArrowRootRef.current)breathArrowRootRef.current.hidden=true;
    committedPointCountRef.current = 0;
    volumeRef.current?.releaseInteractionSustain({ immediate: true });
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

  const publishReadyNotice = useEffectEvent(() => {
    if (tool !== 'select' && !disabled) onNotice(TOOL_READY_NOTICE[tool]);
  });

  useEffect(() => {
    cancelOwnedGesture();
    finishSecondaryCameraGesture();
    hidePreview();
    publishReadyNotice();
    return () => {
      cancelOwnedGesture();
      finishSecondaryCameraGesture();
    };
  }, [cancelOwnedGesture, disabled, finishSecondaryCameraGesture, hidePreview, tool]);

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
    if(tool==='breath'){
      event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);ownerPointerRef.current=event.pointerId;
      breathRef.current={point:hit.point,x:event.clientX,y:event.clientY};onNotice(TOOL_LIVE_NOTICE.breath);return;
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
      ...(tool==='water'?{waterResponse:'visual-water-steam-v1' as const}:{}),
      ...(tool === 'flamethrower' ? { flamethrowerEnvelope: 'smooth-flamethrower-v1' as const,
        cameraShake: settings.cameraShake === true } : {}),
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
    if(tool==='breath'&&breathRef.current){
      const start=breathRef.current,rect=event.currentTarget.getBoundingClientRect(),dx=event.clientX-start.x,dy=event.clientY-start.y,length=Math.hypot(dx,dy);
      if(length<1)return;
      const x=start.x-rect.left,y=start.y-rect.top,endX=event.clientX-rect.left,endY=event.clientY-rect.top,ux=dx/length,uy=dy/length;
      const path=`M${x},${y} L${endX},${endY} M${endX-ux*10-uy*5},${endY-uy*10+ux*5} L${endX},${endY} L${endX-ux*10+uy*5},${endY-uy*10-ux*5}`;
      breathArrowRef.current?.setAttribute('d',path);breathHaloRef.current?.setAttribute('d',path);
      if(breathArrowRootRef.current)breathArrowRootRef.current.hidden=false;return;
    }
    if(tool==='breath')return;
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
    const breath=breathRef.current;
    ownerPointerRef.current = null;
    strokeRef.current = null;
    committedPointCountRef.current = 0;
    breathRef.current=null;if(breathArrowRootRef.current)breathArrowRootRef.current.hidden=true;
    volumeRef.current?.releaseInteractionSustain({ immediate: event.type !== 'pointerup' });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if(tool==='breath'){
      if(event.type==='pointerup'&&breath){
        const end=volumeRef.current?.pickBreathTarget(event.clientX,event.clientY,breath.point);
        const request=end?breathRequestForDrag(breath.point,end.point,Math.hypot(event.clientX-breath.x,event.clientY-breath.y),settings):null;
        if(request)onBreath?.(request);else onNotice('Glissez un peu pour orienter le souffle.');
      }else onNotice(TOOL_READY_NOTICE.breath);
      return;
    }
    onNotice(TOOL_READY_NOTICE[tool]);
  };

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
      <div ref={breathArrowRootRef} className="viewport-interaction-breath-drag" hidden aria-hidden="true">
        <svg width="100%" height="100%"><path ref={breathHaloRef} className="viewport-interaction-preview__halo"/><path ref={breathArrowRef} className="viewport-interaction-preview__outline"/></svg>
      </div>
      {preview}
    </div>
  );
}
