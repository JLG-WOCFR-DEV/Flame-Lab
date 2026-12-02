/** A source observation in seconds with normalized band energies (0…1). */
export interface PyroVjFrame {
  readonly at: number;
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
}

export type PyroVjWind = 0 | 1 | 2 | 3;
export type PyroVjTool = 'lance' | 'souffle' | 'explosion';

export interface PyroVjCommand {
  /** 0 releases the wind override. 1–3 are the existing C124 wind levels. */
  readonly wind: PyroVjWind;
  readonly tool: PyroVjTool | null;
}

interface PyroVjState {
  readonly frame: PyroVjFrame;
  readonly staleSteps: number;
  readonly cooldown: number;
  readonly hold: number;
  readonly command: PyroVjCommand;
}

const silence = { at: -Infinity, bass: 0, mid: 0, treble: 0 };
export const INITIAL_PYRO_VJ: PyroVjState = {
  frame: silence, staleSteps: 0, cooldown: 0, hold: 0, command: { wind: 0, tool: null },
};

const unit = (value: number) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
const energy = (bass: number, mid: number, treble: number) => 0.45 * bass + 0.35 * mid + 0.2 * treble;

/** Reduce one fixed simulation step. Reused observations cannot retrigger an attack. */
export function samplePyroVj(previous: PyroVjState, observation: PyroVjFrame | null, dt: number): PyroVjState {
  const fresh = observation && Number.isFinite(observation.at) && observation.at > previous.frame.at;
  const staleSteps = fresh ? 0 : previous.staleSteps + 1;
  let frame = previous.frame;
  let wind = previous.command.wind;
  let cooldown = Math.max(0, previous.cooldown - 1);
  let hold = Math.max(0, previous.hold - 1);
  let tool = hold ? previous.command.tool : null;
  if (fresh) {
    frame = { at: observation.at, bass: unit(observation.bass), mid: unit(observation.mid), treble: unit(observation.treble) };
    const level = energy(frame.bass, frame.mid, frame.treble);
    wind = level >= 0.62 ? 3 : level >= 0.36 ? 2 : level >= 0.18 ? 1 : 0;

    const reference = previous.staleSteps * dt >= 0.2 ? silence : previous.frame;
    const bassRise = Math.max(0, frame.bass - reference.bass);
    const attack = energy(bassRise, Math.max(0, frame.mid - reference.mid), Math.max(0, frame.treble - reference.treble));
    if (!cooldown) {
      if (frame.bass >= 0.55 && frame.treble >= 0.58 && attack >= 0.32) tool = 'explosion';
      else if (frame.bass >= 0.43 && bassRise >= 0.16) tool = 'lance';
      else if (attack >= 0.16) tool = 'souffle';
      if (tool) {
        hold = tool === 'explosion' ? 1 : Math.ceil(0.2 / dt);
        cooldown = Math.max(hold + 1, Math.ceil(0.3 / dt));
      }
    }
  } else if (staleSteps * dt >= 0.2) {
    wind = 0;
  }
  return { frame, staleSteps, cooldown, hold, command: { wind, tool } };
}
