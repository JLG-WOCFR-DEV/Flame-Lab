import type { FlameEngine, SimulationPlayback, ToolAim } from '../core/engine/FlameEngine.ts';
import type { FlamePreset, PresetId } from '../core/presets.ts';
import { windAtTime, type WindGust } from '../core/sim/windGust.ts';
import { createToolSession } from '../core/tools.ts';
import { INITIAL_PYRO_VJ, samplePyroVj, type PyroVjFrame } from './audio/pyroVj.ts';
import { windPresetPatch, windPresetsFor } from './windPresets.ts';

type Cue = Readonly<{ at: number; label: string; wind: 0 | 1 | 2 | 3; aim?: ToolAim }>;
interface SpectacleScore {
  readonly duration: number;
  readonly cues: readonly Cue[];
}

const opening: readonly Cue[] = [
  { at: 0, label: 'Feu établi', wind: 0 },
  { at: 5, label: 'Brise', wind: 1 },
  { at: 10, label: 'Rafales', wind: 2 },
  { at: 16, label: 'Tempête', wind: 3 },
  { at: 22, label: 'Accalmie', wind: 0 },
];
const windOnly: SpectacleScore = { duration: 30, cues: opening };
const smoke: SpectacleScore = { ...windOnly, cues: [{ ...opening[0], label: 'Panache établi' }, ...opening.slice(1)] };
const towardBed: ToolAim['cameraForward'] = [0, -0.5, -1];
const leftOfBed: ToolAim['point'] = [-0.4, 0.02, 0];

const brazier: SpectacleScore = {
  duration: 44,
  cues: [
    ...opening,
    { at: 25, label: 'Arrosage et vapeur', wind: 0, aim: { tool: 'eau', active: true, point: leftOfBed, cameraForward: towardBed } },
    { at: 26.6, label: 'Braises sous la cendre', wind: 0 },
    { at: 28.5, label: 'Soufflet', wind: 0, aim: { tool: 'souffle', active: true, point: leftOfBed, cameraForward: [0, 1, 0] } },
    { at: 31, label: 'Retour au feu établi', wind: 0 },
  ],
};

const logs: SpectacleScore = {
  duration: 34,
  cues: [
    ...opening,
    { at: 25, label: 'Soufflet', wind: 0, aim: { tool: 'souffle', active: true, point: [0, 0.22, 0], cameraForward: towardBed } },
    { at: 28, label: 'Retour au feu établi', wind: 0 },
  ],
};

const scores: Readonly<Record<PresetId, SpectacleScore | null>> = {
  brasier: brazier, bois: logs, bougie: windOnly, torche: windOnly, fumee: smoke,
  lance: windOnly, cabane: windOnly, arene: windOnly, couloir: null, festival: null,
  tornade: windOnly, chalumeau: null, explosion: null, jet: null,
};
// Smaller sources are swept away sooner. Scale their whole progression so
// Brise, Rafales and Tempête still build in strength.
const windGain: Partial<Record<PresetId, number>> = { torche: 0.22, fumee: 0.62, arene: 0.65 };

export function spectacleScore(preset: PresetId, paddle: boolean): SpectacleScore | null {
  if (preset === 'brasier' && paddle) return windOnly;
  return scores[preset];
}

type SpectacleEngine = Pick<FlameEngine, 'flow' | 'setFlow' | 'setGust' | 'setSimulationPlayback'>;

function spectacleWinds(core: SpectacleEngine, recipe: FlamePreset) {
  return windPresetsFor(recipe).map((preset) => {
    // Keep an inclined flame visible. The studio's C122 preset stays intact.
    const gain = (windGain[recipe.id] ?? 1) * (preset.label === 'Tempête' ? 0.45 : 1);
    return windPresetPatch({ ...preset, strength: preset.strength * gain, intensity: preset.intensity * gain },
      [1, 0, 0], Boolean(core.setGust));
  });
}

/** Seconds in the score map to the engine's fixed steps, independently of its age. */
export function startStudioSpectacle(
  core: SpectacleEngine, recipe: FlamePreset, score: SpectacleScore, gust: WindGust | undefined,
  onCue: (label: string) => void, onStop: () => void,
): SimulationPlayback {
  const initialWind = core.flow.wind;
  const winds = spectacleWinds(core, recipe);
  let step = 0;
  let cueIndex = 0;
  let schedule: { starts: number[]; end: number } | undefined;
  let lastWind: typeof initialWind | undefined;
  let stopped = false;
  const playback: SimulationPlayback = {
    tools: createToolSession(),
    sample(dt) {
      if (stopped) return null;
      const { starts, end } = schedule ??= {
        starts: score.cues.map((cue) => Math.round(cue.at / dt)),
        end: Math.round(score.duration / dt),
      };
      const current = step++;
      if (current >= end) {
        playback.stop();
        return null;
      }
      const next = starts[cueIndex + 1];
      if (next !== undefined && current >= next) {
        cueIndex++;
        onCue(score.cues[cueIndex].label);
      }
      const cue = score.cues[cueIndex];
      const { wind, gust: pulse } = winds[cue.wind];
      // The gust phase belongs to its cue. The authored gust resumes on the
      // original simulation clock as soon as the temporary wind is released.
      const effective = windAtTime(wind, pulse, (current - starts[cueIndex]) * dt);
      if (!lastWind) core.setGust?.();
      if (effective.some((value, axis) => value !== lastWind?.[axis])) {
        core.setFlow({ wind: effective });
        lastWind = effective;
      }
      return cue.aim ?? null;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      core.setSimulationPlayback?.(null);
      if (lastWind) {
        core.setFlow({ wind: initialWind });
        core.setGust?.(gust);
      }
      onStop();
    },
  };
  core.setSimulationPlayback?.(playback);
  onCue(score.cues[0].label);
  return playback;
}

/** Reuse C124's fixed-step input and wind levels for a live or recorded source. */
export function startStudioPyroVj(
  core: SpectacleEngine, recipe: FlamePreset, gust: WindGust | undefined,
  read: (simulatedSeconds: number) => PyroVjFrame | null,
): SimulationPlayback {
  const authored = { wind: core.flow.wind, gust };
  const winds = spectacleWinds(core, recipe);
  const source = recipe.brushes.reduce<FlamePreset['brushes'][number] | undefined>((best, brush) =>
    brush.enabled && brush.kind === 'fuel' && (!best || brush.fuelRate > best.fuelRate) ? brush : best, undefined);
  const point: ToolAim['point'] = source
    ? [source.a[0], source.a[1] + recipe.worldHeight * 0.035, source.a[2]]
    : [0, recipe.worldHeight * 0.195, 0];
  const aim = {
    souffle: { tool: 'souffle', active: true, point, cameraForward: [1, 0, 0] },
    lance: { tool: 'lance', active: true, point, cameraForward: [0, 1, 0] },
    explosion: { tool: 'explosion', active: true, point, cameraForward: [0, 1, 0] },
  } satisfies Record<string, ToolAim>;
  let state = INITIAL_PYRO_VJ;
  let step = 0;
  let stopped = false;
  const applyWind = (next: typeof authored) => {
    core.setFlow({ wind: next.wind });
    core.setGust?.(next.gust);
  };
  const playback: SimulationPlayback = {
    tools: createToolSession(),
    sample(dt) {
      if (stopped) return null;
      const lastWind = state.command.wind;
      state = samplePyroVj(state, read(step++ * dt), dt);
      if (state.command.wind !== lastWind) applyWind(state.command.wind === 0 ? authored : winds[state.command.wind]);
      return state.command.tool ? aim[state.command.tool] : null;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      core.setSimulationPlayback?.(null);
      if (state.command.wind) applyWind(authored);
    },
  };
  core.setSimulationPlayback?.(playback);
  return playback;
}
