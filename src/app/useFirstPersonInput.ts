import { useEffect, type RefObject } from 'react';
import { Vector3 } from 'three/webgpu';
import type { FirstPersonInput, FlameEngine } from '../core/engine/FlameEngine.ts';
import type { ToolId } from '../core/tools.ts';

/** Physical keys (event.code): ZQSD on AZERTY and WASD on QWERTY are the same codes. */
const FORWARD = ['ArrowUp', 'KeyW'], BACK = ['ArrowDown', 'KeyS'];
const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'];
const UP = ['PageUp'], DOWN = ['PageDown'];
const VIEW_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...UP, ...DOWN]);

/**
 * C66 first-person recipes: the pointer orients the view (offset from the
 * heading, no pointer lock), keys walk and turn, the primary button or Space
 * holds the selected tool, aimed at the centre of the view. V lights or puts
 * out the carried tool's pilot. The core walks on its own clock and keeps the
 * eye out of the solids; this hook only forwards intents. No GPU access.
 */
export function useFirstPersonInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, tool: ToolId, ready: boolean, onFeedback?: (message: string) => void, onPilotEdit?: (lit: boolean) => void) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready || !core.firstPerson || typeof core.setFirstPersonInput !== 'function') return;
    const params = core.firstPerson;
    const keys = new Set<string>();
    const view: FirstPersonInput = { yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 };
    const forward = new Vector3();
    let pointer: number | null = null;
    let keyHeld = false;
    core.controls.enabled = false;
    const label = tool === 'porte' ? 'Lance porté' : tool === 'lance' ? 'Lance-flammes' : tool === 'eau' ? 'Eau' : tool === 'etincelle' ? 'Étincelle'
      : tool === 'explosion' ? 'Explosion' : tool === 'gaz' ? 'Gaz' : 'Souffle';
    const send = () => {
      const held = (codes: readonly string[]) => codes.some((code) => keys.has(code));
      view.move = (held(FORWARD) ? 1 : 0) - (held(BACK) ? 1 : 0);
      view.turn = (held(RIGHT) ? 1 : 0) - (held(LEFT) ? 1 : 0);
      view.tilt = (held(UP) ? 1 : 0) - (held(DOWN) ? 1 : 0);
      core.setFirstPersonInput!(view);
    };
    // Every tool aims at the centre of the view; the carried tool computes its own nozzle.
    const aim = (active: boolean) => {
      if (tool === 'none') { core.setToolInput(null); return; }
      core.camera.getWorldDirection(forward);
      const point = core.pickWorld(0, 0) ?? [core.camera.position.x + forward.x, core.camera.position.y + forward.y, core.camera.position.z + forward.z];
      core.setToolInput({ tool, active, point, cameraForward: [forward.x, forward.y, forward.z] });
    };
    const look = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1));
      const y = Math.max(-1, Math.min(1, 1 - (event.clientY - rect.top) / rect.height * 2));
      view.yaw = x * params.lookYaw;
      view.pitch = y * params.lookPitch;
      send();
    };
    const releaseTrigger = () => {
      const captured = pointer;
      pointer = null;
      keyHeld = false;
      aim(false);
      if (captured !== null && canvas.hasPointerCapture(captured)) canvas.releasePointerCapture(captured);
    };
    const releaseAll = () => {
      keys.clear();
      send();
      releaseTrigger();
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pointer !== null || !event.isPrimary) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      look(event);
      if (tool === 'none') return;
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      aim(true);
    };
    const move = (event: PointerEvent) => {
      if (pointer !== null && event.pointerId !== pointer) return;
      if (event.pointerType === 'touch' && pointer === null) return;
      if (event.pointerType === 'touch') event.preventDefault();
      look(event);
      if (pointer !== null || keyHeld) aim(true);
    };
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) releaseTrigger(); };
    const contextMenu = (event: Event) => event.preventDefault();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (VIEW_KEYS.has(event.code)) {
        event.preventDefault();
        if (!keys.has(event.code)) { keys.add(event.code); send(); }
      } else if (event.code === 'Space') {
        event.preventDefault();
        if (tool !== 'none' && !keyHeld && pointer === null) {
          keyHeld = true;
          aim(true);
          onFeedback?.(`${label} : effet visuel activé.`);
        }
      } else if (event.code === 'KeyV' && tool === 'porte' && !event.repeat && typeof core.setCarriedPilot === 'function') {
        event.preventDefault();
        const lit = !core.carriedPilot;
        core.setCarriedPilot(lit);
        onPilotEdit?.(lit);
        onFeedback?.(lit ? 'Veilleuse allumée.' : 'Veilleuse éteinte : le gaz sort sans brûler.');
      }
    };
    const keyup = (event: KeyboardEvent) => {
      if (VIEW_KEYS.has(event.code) && keys.delete(event.code)) { event.preventDefault(); send(); }
      else if (event.code === 'Space' && keyHeld) {
        event.preventDefault();
        releaseTrigger();
        onFeedback?.(`${label} : appui terminé.`);
      }
    };
    const visibility = () => { if (document.hidden) releaseAll(); };
    const indicator = canvas.parentElement?.querySelector<HTMLElement>('.keyboard-aim');
    indicator?.style.setProperty('left', '50%');
    indicator?.style.setProperty('top', '50%');
    aim(false);
    send();
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('contextmenu', contextMenu);
    canvas.addEventListener('keydown', keydown);
    canvas.addEventListener('keyup', keyup);
    canvas.addEventListener('blur', releaseAll);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      releaseAll();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      canvas.removeEventListener('contextmenu', contextMenu);
      canvas.removeEventListener('keydown', keydown);
      canvas.removeEventListener('keyup', keyup);
      canvas.removeEventListener('blur', releaseAll);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', visibility);
      core.setFirstPersonInput?.(null);
      core.setToolInput(null);
    };
  }, [canvasRef, coreRef, tool, ready, onFeedback]);
}
