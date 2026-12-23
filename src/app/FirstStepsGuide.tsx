import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { ToolId } from '../core/tools.ts';
import { FIRST_STEPS, nextStep, openFirstSteps, stepText, watchFirstSteps } from './firstSteps.ts';
import { Icon } from './Icon.tsx';

const LOOK_MS = 200;

/** C206: one step at a time over the controls. Everything else keeps working while it is open; once all is tried, closing puts the tool down so that a drag turns around the fire. */
export function FirstStepsGuide({ coreRef, tool, onTool, onStep, onCabin, onClose }: {
  coreRef: RefObject<FlameEngine | null>; tool: ToolId; onTool: (tool: ToolId) => void;
  onStep: (step: string | null) => void; onCabin: () => void; onClose: () => void;
}) {
  const [state, setState] = useState(() => openFirstSteps(coreRef.current?.logFeed?.count ?? 0));
  const last = useRef(0);
  useEffect(() => {
    last.current = performance.now();
    const timer = setInterval(() => {
      const core = coreRef.current, now = performance.now(), dt = (now - last.current) / 1000;
      last.current = now;
      if (core) setState((current) => watchFirstSteps(current, dt, core.toolInUse ?? null, core.logFeed?.count ?? 0));
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [coreRef]);
  const step = nextStep(state), inHand = step !== null && step === tool;
  useEffect(() => { onStep(step); return () => onStep(null); }, [step, onStep]);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const { text, button } = stepText(step, inHand, touch);
  return <div className="first-steps surface" role="group" aria-label="Premiers pas">
    <span className="first-steps-marks" aria-hidden="true">{FIRST_STEPS.map((entry) => <i key={entry} data-done={state.done.includes(entry) || undefined} />)}</span>
    <span className="first-steps-text" role="status" aria-live="polite">{text}</span>
    {button && <button type="button" className="first-steps-go" onClick={() => { if (step === null) onCabin(); else if (step !== 'buche') onTool(step); }}>{button}</button>}
    <button type="button" className="first-steps-close" aria-label="Fermer les premiers pas" title="Fermer" onClick={() => { if (step === null) onTool('none'); onClose(); }}><Icon name="close" size={16} /></button>
  </div>;
}
