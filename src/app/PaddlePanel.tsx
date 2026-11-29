import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { Plane, Raycaster, Vector2, Vector3 } from 'three/webgpu';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { Vec3 } from '../core/sim/emitters.ts';
import { toNdc } from './spellAim.ts';

type Paddle = NonNullable<FlameEngine['paddle']>;
const DEGREES = 180 / Math.PI;

export function PaddlePanel({ canvasRef, core, paddle, paused, allowDrag, shortcutsEnabled, onEdit }: {
  onEdit: () => void;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  core: FlameEngine; paddle: Paddle; paused: boolean; allowDrag: boolean; shortcutsEnabled: boolean;
}) {
  const savePose = useEffectEvent(onEdit);
  const [depth, setDepth] = useState(() => Math.round(100 * paddle.target[2] / paddle.depthLimit));
  const [angle, setAngle] = useState(() => Math.round(paddle.targetAngle * DEGREES));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || paused || !allowDrag) return;
    const events = new AbortController();
    const capture = { capture: true, signal: events.signal };
    const ray = new Raycaster();
    const pointer = new Vector2();
    const plane = new Plane();
    const direction = new Vector3();
    const offset = new Vector3();
    const hit = new Vector3();
    let held: number | null = null;

    const point = (event: PointerEvent) => {
      const { x, y } = toNdc({ x: event.clientX, y: event.clientY }, canvas.getBoundingClientRect());
      ray.setFromCamera(pointer.set(x, y), core.camera);
    };
    const syncControls = () => {
      setDepth(Math.round(100 * paddle.target[2] / paddle.depthLimit));
      setAngle(Math.round(paddle.targetAngle * DEGREES));
    };
    const release = () => {
      const id = held;
      if (id === null) return;
      held = null;
      core.controls.enabled = true;
      delete canvas.dataset.paddleGrab;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    };
    const cancel = () => {
      if (held === null) return;
      paddle.setTarget(paddle.mesh.position.toArray(), paddle.mesh.rotation.z);
      syncControls();
      release();
    };
    const down = (event: PointerEvent) => {
      if (held !== null) { event.stopImmediatePropagation(); return; }
      if (event.button !== 0 || !event.isPrimary || !core.controls.enabled) return;
      point(event);
      if (ray.intersectObject(paddle.mesh, true).length === 0) return;
      core.camera.getWorldDirection(direction);
      plane.setFromNormalAndCoplanarPoint(direction, paddle.mesh.position);
      if (!ray.ray.intersectPlane(plane, hit)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      core.controls.enabled = false;
      offset.copy(paddle.mesh.position).sub(hit);
      held = event.pointerId;
      canvas.setPointerCapture(held);
      canvas.dataset.paddleGrab = 'held';
    };
    const move = (event: PointerEvent) => {
      if (held !== null && event.pointerId !== held) { event.stopImmediatePropagation(); return; }
      point(event);
      if (held === null) {
        if (ray.intersectObject(paddle.mesh, true).length > 0) canvas.dataset.paddleGrab = 'hover';
        else delete canvas.dataset.paddleGrab;
        return;
      }
      event.stopImmediatePropagation();
      if (!ray.ray.intersectPlane(plane, hit)) return;
      paddle.setTarget(hit.add(offset).toArray());
      syncControls();
    };
    const up = (event: PointerEvent) => {
      if (held === null) return;
      event.stopImmediatePropagation();
      if (event.pointerId === held) { release(); savePose(); }
    };
    const interrupted = (event: PointerEvent) => {
      if (event.pointerId === held) cancel();
    };
    const clearHover = () => { if (held === null) delete canvas.dataset.paddleGrab; };
    const visibility = () => { if (document.hidden) cancel(); };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape' && held !== null) {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
        return;
      }
      if (!shortcutsEnabled || event.shiftKey) return;
      const target: [number, number, number] = [...paddle.target];
      const step = core.solverForTools.grid.worldSize[1] * 0.025;
      let angle = paddle.targetAngle;
      switch (event.key.toLowerCase()) {
        case 'arrowleft': target[0] -= step; break;
        case 'arrowright': target[0] += step; break;
        case 'arrowup': target[1] += step; break;
        case 'arrowdown': target[1] -= step; break;
        case 'pageup': target[2] -= step; break;
        case 'pagedown': target[2] += step; break;
        case 'q': angle += 5 / DEGREES; break;
        case 'e': angle -= 5 / DEGREES; break;
        default: return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      paddle.setTarget(target, angle);
      savePose();
      syncControls();
    };
    canvas.addEventListener('pointerdown', down, capture);
    canvas.addEventListener('pointermove', move, capture);
    canvas.addEventListener('pointerup', up, capture);
    canvas.addEventListener('pointercancel', interrupted, capture);
    canvas.addEventListener('lostpointercapture', interrupted, capture);
    canvas.addEventListener('pointerleave', clearHover, capture);
    canvas.addEventListener('keydown', keydown, capture);
    canvas.addEventListener('blur', cancel, capture);
    window.addEventListener('blur', cancel, { signal: events.signal });
    document.addEventListener('visibilitychange', visibility, { signal: events.signal });
    return () => {
      events.abort();
      cancel();
      delete canvas.dataset.paddleGrab;
    };
  }, [canvasRef, core, paddle, paused, allowDrag, shortcutsEnabled]);

  return <fieldset className="paddle-panel surface" id="paddle-panel" disabled={paused}>
    <legend className="sr-only">Réglages de la palette</legend>
    {core.setMetalShape && <label>Pièce métallique
      <select key={paddle.mesh.uuid} defaultValue={paddle.pose.shape ?? 'palette'}
        onChange={event => { core.setMetalShape?.(event.target.value === 'barre' ? 'barre' : 'palette'); onEdit(); }}>
        <option value="palette">Palette</option><option value="barre">Barre de métal</option>
      </select>
    </label>}
    <label>Profondeur
      <input type="range" min={-100} max={100} value={depth} aria-valuetext={`${depth} %`}
        onChange={(event) => {
          const value = event.currentTarget.valueAsNumber;
          const point: Vec3 = [paddle.target[0], paddle.target[1], value * paddle.depthLimit / 100];
          paddle.setTarget(point);
          setDepth(value);
          onEdit();
        }} />
    </label>
    <label>Inclinaison
      <input type="range" min={-60} max={60} value={angle} aria-valuetext={`${angle}°`}
        onChange={(event) => {
          const value = event.currentTarget.valueAsNumber;
          paddle.setTarget(paddle.target, value / DEGREES);
          setAngle(value);
          onEdit();
        }} />
    </label>
  </fieldset>;
}
