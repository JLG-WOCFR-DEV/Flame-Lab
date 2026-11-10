import { useEffect, useRef, type RefObject } from 'react';
import { Vector3 } from 'three/webgpu';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { SpellCastResult } from '../core/spells/book.ts';
import { spellInfo, type SpellId } from '../core/spells/grimoire.ts';
import {
  GESTURE_LABEL, GESTURE_SETTINGS, SPELL_KEYS, createGestureRecognizer, floorHit, spellAim, toNdc,
  type AimView, type GestureResult, type StrokePoint,
} from './gestures.ts';
import { acceptsStudioShortcut } from './keyboardShortcuts.ts';

/** How long the drawn trace stays after the release (ms). */
const TRACE_LINGER = 700;

/**
 * C68 grimoire input, orbit recipes only. The pointer draws a gesture on the
 * scene; the trace is shown in a DOM overlay (`.grimoire-trace`), never in the
 * volume. A recognised gesture casts its spell through the core's castSpell;
 * a refused one casts nothing and says why. Keys 1 to 6 cast the same spells
 * at the keyboard aim (arrows) or at the pointer, whichever moved last.
 * No GPU access, no readback: camera matrices and pickWorld only.
 */
export function useGrimoireInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, active: boolean, ready: boolean,
  shortcutsEnabled: boolean, onFeedback?: (message: string) => void, onCast?: (result: SpellCastResult) => void) {
  // The panel's buttons cast at the current aim, like the keys.
  const castRef = useRef<((id: SpellId) => void) | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready || !active || core.firstPerson || typeof core.castSpell !== 'function') return;
    const say = (message: string) => { if (typeof onFeedback === 'function') onFeedback(message); };
    const recognizer = createGestureRecognizer();
    const overlay = canvas.parentElement?.querySelector<SVGSVGElement>('.grimoire-trace') ?? null;
    const line = overlay?.querySelector('polyline') ?? null;
    const ring = overlay?.querySelector('circle') ?? null;
    const indicator = canvas.parentElement?.querySelector<HTMLElement>('.keyboard-aim') ?? null;
    let pointer: number | null = null;
    let points: StrokePoint[] = [];
    let aim = { x: 0, y: 0 };
    let expireTimer: ReturnType<typeof setTimeout> | undefined;
    let lingerTimer: ReturnType<typeof setTimeout> | undefined;
    const direction = new Vector3();
    core.controls.enabled = false;
    core.setToolInput(null);

    const rect = () => canvas.getBoundingClientRect();
    const view = (): AimView => {
      const { min, size } = core.solverForTools.bounds;
      const low: [number, number, number] = [min.x, min.y, min.z];
      const high: [number, number, number] = [min.x + size.x, min.y + size.y, min.z + size.z];
      const p = core.camera.position;
      return {
        origin: [p.x, p.y, p.z],
        air: (ndc) => core.pickWorld(ndc.x, ndc.y),
        ground: (ndc) => {
          direction.set(ndc.x, ndc.y, 0.5).unproject(core.camera).sub(core.camera.position).normalize();
          return floorHit([p.x, p.y, p.z], [direction.x, direction.y, direction.z], min.y, low, high);
        },
      };
    };
    const cast = (id: SpellId, ndc: { x: number; y: number }, how: string, along?: { from: { x: number; y: number }; to: { x: number; y: number } }) => {
      const box = rect();
      const target = spellAim(id, ndc, view(), along && { from: toNdc(along.from, box), to: toNdc(along.to, box) });
      const label = spellInfo(id).label;
      if (!target) { say(`${label} : visée hors de la scène, aucun sort lancé.`); return; }
      const result = core.castSpell!(id, target);
      if (typeof onCast === 'function') onCast(result);
      say(result.ok ? `Sort lancé ${how} : ${label} (${result.slots} ${result.slots > 1 ? 'places' : 'place'}).` : result.message);
    };

    const draw = (state: 'drawing' | 'ok' | 'refused' | 'idle') => {
      if (!overlay) return;
      overlay.dataset.state = state;
      if (state === 'idle') { line?.setAttribute('points', ''); ring?.setAttribute('r', '0'); }
    };
    const linger = (state: 'ok' | 'refused') => {
      draw(state);
      clearTimeout(lingerTimer);
      lingerTimer = setTimeout(() => draw('idle'), TRACE_LINGER);
    };
    const resolve = (result: GestureResult | null) => {
      if (result === null) return;
      if (!result.ok) { linger('refused'); say(result.message); return; }
      linger('ok');
      const ndc = toNdc(result.at, rect());
      cast(result.spell, ndc, `par ${GESTURE_LABEL[result.gesture]}`, result.along);
    };
    const local = (event: PointerEvent): StrokePoint => {
      const box = rect();
      return { x: event.clientX - box.left, y: event.clientY - box.top, t: event.timeStamp };
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pointer !== null || !event.isPrimary) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      clearTimeout(lingerTimer);
      points = [local(event)];
      aim = toNdc({ x: event.clientX, y: event.clientY }, rect());
      draw('drawing');
      line?.setAttribute('points', `${points[0].x},${points[0].y}`);
      // The fireball's charge ring grows while the press holds still (CSS, off under reduced motion).
      ring?.setAttribute('cx', String(points[0].x));
      ring?.setAttribute('cy', String(points[0].y));
      ring?.setAttribute('r', '22');
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) {
        // Hover: the keys cast at the pointer.
        if (pointer === null && event.pointerType === 'mouse') aim = toNdc({ x: event.clientX, y: event.clientY }, rect());
        return;
      }
      if (event.pointerType === 'touch') event.preventDefault();
      const point = local(event);
      points.push(point);
      if (Math.hypot(point.x - points[0].x, point.y - points[0].y) / Math.min(rect().width, rect().height) > GESTURE_SETTINGS.still) ring?.setAttribute('r', '0');
      line?.setAttribute('points', points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
    };
    const finish = (event: PointerEvent, cancelled: boolean) => {
      if (event.pointerId !== pointer) return;
      const captured = pointer;
      pointer = null;
      if (canvas.hasPointerCapture(captured)) canvas.releasePointerCapture(captured);
      if (cancelled) { points = []; draw('idle'); return; }
      points.push(local(event));
      const box = rect();
      const result = recognizer.stroke(points, Math.min(box.width, box.height));
      points = [];
      ring?.setAttribute('r', '0');
      if (result === null) {
        // A tap waits for its second tap; alone, it is refused once the delay is over.
        linger('ok');
        clearTimeout(expireTimer);
        expireTimer = setTimeout(() => resolve(recognizer.expire(performance.now())), GESTURE_SETTINGS.doubleGapMs + 20);
        return;
      }
      clearTimeout(expireTimer);
      resolve(result);
    };
    const up = (event: PointerEvent) => finish(event, false);
    const cancel = (event: PointerEvent) => finish(event, true);
    const contextMenu = (event: Event) => event.preventDefault();

    const arrows = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || !event.key.startsWith('Arrow')) return;
      event.preventDefault();
      aim = { x: Math.max(-1, Math.min(1, aim.x + (event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0))),
        y: Math.max(-1, Math.min(1, aim.y + (event.key === 'ArrowDown' ? -0.05 : event.key === 'ArrowUp' ? 0.05 : 0))) };
      indicator?.style.setProperty('left', `${(aim.x + 1) * 50}%`);
      indicator?.style.setProperty('top', `${(1 - aim.y) * 50}%`);
      say(`Visée : ${Math.round((aim.x + 1) * 50)} % depuis la gauche, ${Math.round((1 - aim.y) * 50)} % depuis le haut.`);
    };
    const keys = (event: KeyboardEvent) => {
      const id = SPELL_KEYS[event.key];
      if (!id || event.shiftKey || (!shortcutsEnabled && event.target !== canvas) || !acceptsStudioShortcut(event)) return;
      event.preventDefault();
      cast(id, aim, `à la touche ${event.key}`);
    };
    castRef.current = (id) => cast(id, aim, 'au bouton');
    const visibility = () => { if (document.hidden && pointer !== null) { pointer = null; points = []; draw('idle'); } };
    indicator?.style.setProperty('left', '50%');
    indicator?.style.setProperty('top', '50%');
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('lostpointercapture', cancel);
    canvas.addEventListener('contextmenu', contextMenu);
    canvas.addEventListener('keydown', arrows);
    window.addEventListener('keydown', keys);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      clearTimeout(expireTimer);
      clearTimeout(lingerTimer);
      recognizer.clear();
      if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
      pointer = null;
      draw('idle');
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('lostpointercapture', cancel);
      canvas.removeEventListener('contextmenu', contextMenu);
      canvas.removeEventListener('keydown', arrows);
      window.removeEventListener('keydown', keys);
      document.removeEventListener('visibilitychange', visibility);
      core.controls.enabled = true;
      castRef.current = null;
    };
  }, [canvasRef, coreRef, active, ready, shortcutsEnabled, onFeedback, onCast]);
  return castRef;
}
