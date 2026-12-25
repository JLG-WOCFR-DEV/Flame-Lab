import { useEffect, useRef, type RefObject } from 'react';
import { Vector3 } from 'three/webgpu';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { SpellCastResult } from '../core/spells/book.ts';
import { spellInfo, type SpellId } from '../core/spells/grimoire.ts';
import { SPELL_KEYS, castWhereItFits, floorHit, spellAim, toNdc, type AimView } from './spellAim.ts';
import { acceptsStudioShortcut } from './keyboardShortcuts.ts';

/** A press that moves less than this (CSS px) and lasts less than CLICK_MS moves the target; a longer drag orbits. */
const CLICK_SLOP = 6;
const CLICK_MS = 450;

/**
 * C73 spells input, orbit recipes only. Six buttons cast the spells (the
 * panel calls the returned ref); keys 1 to 6 do the same. Spells go to the
 * target: the centre of the view at first, moved by a click in the scene or
 * by the arrows. Dragging still orbits the camera. Nothing is drawn by hand.
 * No GPU access, no readback: camera matrices and pickWorld only.
 */
export function useGrimoireInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, active: boolean, ready: boolean,
  shortcutsEnabled: boolean, onFeedback?: (message: string, refused: boolean) => void, onCast?: (result: SpellCastResult) => void) {
  const castRef = useRef<((id: SpellId) => void) | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready || !active || core.firstPerson || typeof core.castSpell !== 'function') return;
    const say = (message: string, refused = false) => { if (typeof onFeedback === 'function') onFeedback(message, refused); };
    const marker = canvas.parentElement?.querySelector<HTMLElement>('.spell-target') ?? null;
    const direction = new Vector3();
    let aim = { x: 0, y: 0 };
    let press: { id: number; x: number; y: number; t: number } | null = null;
    core.setToolInput(null);

    const rect = () => canvas.getBoundingClientRect();
    const place = () => {
      marker?.style.setProperty('left', `${(aim.x + 1) * 50}%`);
      marker?.style.setProperty('top', `${(1 - aim.y) * 50}%`);
    };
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
    const cast = (id: SpellId) => {
      const label = spellInfo(id).label;
      const target = spellAim(id, aim, view());
      if (!target) { say(`${label} : la cible est hors de la scène.`, true); return; }
      const { min, size } = core.solverForTools.bounds;
      const result = castWhereItFits<SpellCastResult>(id, target, [min.x + size.x / 2, min.y, min.z + size.z / 2], (at) => core.castSpell!(id, at));
      if (typeof onCast === 'function') onCast(result);
      say(result.ok ? `${label} lancé.` : result.message, !result.ok);
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp };
    };
    const up = (event: PointerEvent) => {
      const start = press;
      press = null;
      if (!start || start.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP || event.timeStamp - start.t > CLICK_MS) return;
      aim = toNdc({ x: event.clientX, y: event.clientY }, rect());
      place();
      say('Cible déplacée.');
    };
    const cancel = () => { press = null; };
    const arrows = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || !event.key.startsWith('Arrow')) return;
      event.preventDefault();
      aim = { x: Math.max(-1, Math.min(1, aim.x + (event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0))),
        y: Math.max(-1, Math.min(1, aim.y + (event.key === 'ArrowDown' ? -0.05 : event.key === 'ArrowUp' ? 0.05 : 0))) };
      place();
      say(`Cible : ${Math.round((aim.x + 1) * 50)} % depuis la gauche, ${Math.round((1 - aim.y) * 50)} % depuis le haut.`);
    };
    const keys = (event: KeyboardEvent) => {
      const id = SPELL_KEYS[event.key];
      if (!id || event.shiftKey || (!shortcutsEnabled && event.target !== canvas) || !acceptsStudioShortcut(event)) return;
      event.preventDefault();
      cast(id);
    };
    castRef.current = cast;
    place();
    marker?.setAttribute('data-on', '');
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('keydown', arrows, true);
    window.addEventListener('keydown', keys);
    return () => {
      press = null;
      marker?.removeAttribute('data-on');
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('keydown', arrows, true);
      window.removeEventListener('keydown', keys);
      castRef.current = null;
    };
  }, [canvasRef, coreRef, active, ready, shortcutsEnabled, onFeedback, onCast]);
  return castRef;
}
