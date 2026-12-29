/** CPU accompaniment of visual activity. No fields, renderer or readback. */
import { FireAudioPlayer, fireNoise, type FireAudioActivity, type FireAudioPreferences, type FireAudioStatus } from '../../shared/fireAudio.ts';
import type { FlameEngine, FlameCoreMetrics, ToolAim } from '../../core/engine/FlameEngine.ts';
import { FX_GAIN, FX_LOOPS, LIMIT_REACH, limiterCurve, synthFx, synthLoop, type FxLoop, type FxSound } from './fxSounds.ts';

export const AUDIO_SAMPLE_MS = 100;
export const AUDIO_STALE_MS = 250;
export const MAX_BOOMS = 4;
export const BOOM_SECONDS = 0.5;
const BOOM_GAIN = 0.6;
/** Effect one-shots at once (detonations, backdrafts, ignitions, powders): extra ones are dropped. */
export const MAX_FX_VOICES = 4;
/** C232a: volume a clip is recorded at, whatever the listening volume. */
export const CLIP_VOLUME = 1.5;
/** Room left above the loudest sound: the compressed track rises a little over what it is given. */
export const CLIP_ROOM = 0.75;
type FxCounters = Pick<NonNullable<FlameCoreMetrics['fx']>, 'blasts' | 'backdrafts' | 'ignitions' | 'powders' | 'logs' | 'falls' | 'matches' | 'sparks' | 'saps' | 'jets' | 'cuts'>;

/**
 * New effect sounds since the previous counters: a backdraft also counts a
 * detonation in the core, so it replaces one blast. At most `max` sounds.
 */
export function fxEvents(previous: FxCounters, next: FxCounters, max = MAX_FX_VOICES): FxSound[] {
  const delta = (key: keyof FxCounters) => Math.max(0, Math.min(max, (Number.isFinite(next[key]) ? next[key]! : 0) - (previous[key] ?? 0)));
  const backdrafts = delta('backdrafts');
  const events: FxSound[] = [
    ...Array<FxSound>(backdrafts).fill('backdraft'),
    ...Array<FxSound>(Math.max(0, delta('blasts') - backdrafts)).fill('blast'),
    ...Array<FxSound>(delta('ignitions')).fill('ignite'),
    ...Array<FxSound>(delta('powders')).fill('powder'),
    ...Array<FxSound>(delta('logs')).fill('log'),
    ...Array<FxSound>(delta('falls')).fill('crash'),
    ...Array<FxSound>(delta('matches')).fill('match'),
    ...Array<FxSound>(delta('sparks')).fill('spark'),
    ...Array<FxSound>(delta('saps')).fill('sap'),
    ...Array<FxSound>(delta('jets')).fill('jet'),
    ...Array<FxSound>(delta('cuts')).fill('cut'),
  ];
  return events.slice(0, max);
}

/** Loop levels 0–1: a few burning puddles already crackle; steam as given. */
export function fxLevels(fx: FlameCoreMetrics['fx'] | undefined): Record<FxLoop, number> {
  if (!fx) return { trail: 0, steam: 0, breath: 0, pour: 0, pilot: 0 };
  return { trail: bound(fx.trail / 12, 1), steam: bound(fx.steam, 2), breath: bound(fx.breath ?? 0, 1), pour: bound(fx.pour ?? 0, 1), pilot: bound(fx.pilot ?? 0, 1) };
}
const isLoop = (kind: FxSound | FxLoop): kind is FxLoop => (FX_LOOPS as readonly string[]).includes(kind);
const bound = (value: number, max: number) => Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;

/** C216: the core gives the fire against its own scene. A candle at rest is not a campfire: a breath of it, hardly a crackle. */
const SCENE_FIRE: Partial<Record<FlameCoreMetrics['preset'], number>> = { bougie: 0.04 };

/** Core fire 0–2 becomes the existing player's 0–8; the jet stays 0–1. */
export function studioAudioActivity(activity: FlameCoreMetrics['activity'] | null, audible = true, preset?: FlameCoreMetrics['preset']): FireAudioActivity {
  return audible && activity ? { fire: bound(activity.fire, 2) * 4 * ((preset && SCENE_FIRE[preset]) ?? 1), jet: bound(activity.jet, 1) } : { fire: 0, jet: 0 };
}

/** Count press edges, never pointer moves, held keys or release tails. */
export function createShotCounter() {
  let pressed = false;
  let count = 0;
  return {
    get count() { return count; },
    observe(input: Pick<ToolAim, 'tool' | 'active'> | null) {
      const next = input?.tool === 'explosion' && input.active;
      if (next && !pressed) count = count === Number.MAX_SAFE_INTEGER ? 1 : count + 1;
      pressed = next === true;
      return count;
    },
  };
}

/** One lazy shared context for the unchanged fire player and bounded booms. */
export class StudioAudioAdapter {
  private readonly fire: FireAudioPlayer;
  private context: AudioContext | null = null;
  private boom: AudioBuffer | null = null;
  private readonly booms = new Map<AudioBufferSourceNode, GainNode>();
  private readonly shots = createShotCounter();
  private pending = 0;
  private preferences: FireAudioPreferences;
  private allowed = false;
  private gestured = false;
  private disposed = false;
  private lastSample = -Infinity;
  private lastProgress = -Infinity;
  private simulationTime: number | null = null;
  private activity: FireAudioActivity = { fire: 0, jet: 0 };
  private fxCounters: FxCounters | null = null;
  private pendingFx: FxSound[] = [];
  private readonly fxBuffers = new Map<FxSound | FxLoop, AudioBuffer>();
  private readonly fxVoices = new Map<AudioBufferSourceNode, GainNode>();
  private readonly loops = new Map<FxLoop, { source: AudioBufferSourceNode; gain: GainNode }>();
  private levels: Record<FxLoop, number> = fxLevels(undefined);
  /** C216: everything goes through one output, which bends the peaks instead of cutting them. */
  private output: { input: GainNode; shaper: WaveShaperNode } | null = null;
  private listener: ((stream: MediaStream) => void) | null = null;
  private tap: { gain: GainNode; shaper: WaveShaperNode; room: GainNode; stream: MediaStreamAudioDestinationNode } | null = null;

  constructor(preferences: FireAudioPreferences, onStatus: (status: FireAudioStatus) => void = () => {},
    factory: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' })) {
    this.preferences = preferences;
    this.fire = new FireAudioPlayer(onStatus, () => {
      this.context = factory();
      return this.context;
    }, Math.random, (context) => this.createOutput(context));
    this.setPreferences(preferences);
  }

  private createOutput(context: AudioContext): AudioNode {
    const input = context.createGain(), shaper = context.createWaveShaper();
    input.gain.value = 1 / LIMIT_REACH;
    shaper.curve = limiterCurve() as Float32Array<ArrayBuffer>;
    input.connect(shaper).connect(context.destination);
    this.output = { input, shaper };
    this.openTap();
    return input;
  }

  /** C232a: gives the studio's sound to a clip, now or as soon as it exists; null ends it. */
  record(listener: ((stream: MediaStream) => void) | null): void {
    this.closeTap();
    this.listener = listener;
    this.openTap();
  }

  private clipGain(): number { return this.preferences.volume > 0 ? CLIP_VOLUME / this.preferences.volume : 0; }

  private openTap(): void {
    const context = this.context;
    if (!this.listener || !this.output || !context || this.disposed) return;
    const gain = context.createGain(), shaper = context.createWaveShaper(), room = context.createGain(), stream = context.createMediaStreamDestination();
    gain.gain.value = this.clipGain();
    shaper.curve = this.output.shaper.curve;
    room.gain.value = CLIP_ROOM;
    this.output.input.connect(gain).connect(shaper).connect(room).connect(stream);
    this.tap = { gain, shaper, room, stream };
    this.listener(stream.stream);
  }

  private closeTap(): void {
    if (!this.tap) return;
    this.output?.input.disconnect(this.tap.gain);
    this.tap.gain.disconnect();
    this.tap.shaper.disconnect();
    this.tap.room.disconnect();
    this.tap = null;
  }

  setPreferences(preferences: FireAudioPreferences): void {
    if (this.disposed) return;
    this.preferences = { muted: preferences.muted, volume: bound(preferences.volume, 1) };
    this.fire.setPreferences({ ...this.preferences, muted: this.preferences.muted || this.preferences.volume === 0 });
    if (this.preferences.muted || this.preferences.volume === 0) this.suspend();
    for (const gain of this.booms.values()) gain.gain.setTargetAtTime(this.preferences.volume * BOOM_GAIN, this.context!.currentTime, 0.01);
    this.tap?.gain.gain.setTargetAtTime(this.clipGain(), this.context!.currentTime, 0.01);
    this.updateLoops();
  }

  /** Called by onMetrics, but only accepts one CPU sample per 100 ms. */
  sample(metrics: Pick<FlameCoreMetrics, 'activity' | 'simulationTime' | 'fx'> & { readonly preset?: FlameCoreMetrics['preset'] }, now: number): void {
    if (this.disposed || !Number.isFinite(now) || now - this.lastSample < AUDIO_SAMPLE_MS) return;
    this.lastSample = now;
    if (!Number.isFinite(metrics.simulationTime) || metrics.simulationTime === this.simulationTime) return;
    this.simulationTime = metrics.simulationTime;
    this.lastProgress = now;
    this.activity = studioAudioActivity(metrics.activity, true, metrics.preset);
    const fx = metrics.fx;
    if (fx) {
      const counters = { blasts: fx.blasts, backdrafts: fx.backdrafts, ignitions: fx.ignitions, powders: fx.powders, logs: fx.logs ?? 0, falls: fx.falls ?? 0, matches: fx.matches ?? 0, sparks: fx.sparks ?? 0, saps: fx.saps ?? 0, jets: fx.jets ?? 0, cuts: fx.cuts ?? 0 };
      // Effects seen while silent are skipped, never replayed later.
      if (this.fxCounters && this.allowed && this.gestured) this.pendingFx = [...this.pendingFx, ...fxEvents(this.fxCounters, counters)].slice(0, MAX_FX_VOICES);
      this.fxCounters = counters;
    }
    this.levels = fxLevels(fx);
  }

  /** UI timer only; silent while stopped, warming, hidden, muted or stale. */
  tick(now: number, enabled: boolean): void {
    if (this.disposed) return;
    const age = now - this.lastProgress;
    const allowed = enabled && age >= 0 && age <= AUDIO_STALE_MS && !this.preferences.muted && this.preferences.volume > 0;
    if (!allowed) { this.suspend(); return; }
    const resume = !this.allowed;
    this.allowed = true;
    this.fire.setAllowed(true);
    if (resume && this.gestured) void this.activate();
    this.fire.update(this.activity);
    this.flushShots();
    this.flushFx();
    this.updateLoops();
  }

  private buffer(kind: FxSound | FxLoop, context: AudioContext): AudioBuffer {
    let buffer = this.fxBuffers.get(kind);
    if (!buffer) {
      const data = isLoop(kind) ? synthLoop(kind, context.sampleRate) : synthFx(kind, context.sampleRate);
      buffer = context.createBuffer(1, data.length, context.sampleRate);
      buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.fxBuffers.set(kind, buffer);
    }
    return buffer;
  }

  private flushFx(): void {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.allowed || this.disposed) return;
    const queue = this.pendingFx;
    this.pendingFx = [];
    for (const kind of queue) {
      if (this.fxVoices.size >= MAX_FX_VOICES) break;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = this.buffer(kind, context);
      // Slight random pitch so a chain of bursts does not sound copied.
      source.playbackRate.value = kind === 'sap' ? 0.72 + Math.random() * 0.6 : 0.92 + Math.random() * 0.16;
      gain.gain.value = this.preferences.volume * FX_GAIN[kind];
      source.connect(gain).connect(this.output!.input);
      this.fxVoices.set(source, gain);
      source.onended = () => this.releaseVoice(source);
      source.start();
    }
  }

  private releaseVoice(source: AudioBufferSourceNode): void {
    source.onended = null;
    source.disconnect();
    this.fxVoices.get(source)?.disconnect();
    this.fxVoices.delete(source);
  }

  /** Loops follow their levels; a loop starts only when audible, one of each kind at most. */
  private updateLoops(): void {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.allowed || this.disposed) return;
    for (const kind of FX_LOOPS) {
      const level = this.levels[kind] * (this.preferences.muted ? 0 : this.preferences.volume) * FX_GAIN[kind];
      let loop = this.loops.get(kind);
      if (!loop && level <= 0) continue;
      if (!loop) {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = this.buffer(kind, context);
        source.loop = true;
        gain.gain.value = 0;
        source.connect(gain).connect(this.output!.input);
        source.start();
        loop = { source, gain };
        this.loops.set(kind, loop);
      }
      loop.gain.gain.setTargetAtTime(level, context.currentTime, 0.15);
    }
  }

  private stopLoops(): void {
    for (const { source, gain } of this.loops.values()) {
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    this.loops.clear();
  }

  gesture(trusted: boolean): void {
    if (!trusted || this.disposed) return;
    this.gestured = true;
    if (this.allowed) void this.activate();
  }

  private async activate(): Promise<void> {
    await this.fire.activate();
    if (this.disposed || !this.allowed) return;
    this.fire.update(this.activity);
    this.flushShots();
  }

  toolInput(input: Pick<ToolAim, 'tool' | 'active'> | null): void {
    const previous = this.shots.count;
    this.shots.observe(input);
    if (this.disposed || previous === this.shots.count || !this.allowed || !this.gestured) return;
    this.pending = Math.min(MAX_BOOMS, this.pending + 1);
    this.flushShots();
  }

  private flushShots(): void {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.allowed || this.disposed) return;
    while (this.pending > 0) {
      this.pending -= 1;
      // Drop excess shots; never defer them to another scene or resume.
      if (this.booms.size >= MAX_BOOMS) continue;
      if (!this.boom) {
        this.boom = context.createBuffer(1, Math.ceil(context.sampleRate * BOOM_SECONDS), context.sampleRate);
        const data = fireNoise(this.boom.length, true, 0x424f4f4d);
        for (let i = 0; i < data.length; i += 1) {
          const t = i / context.sampleRate;
          const envelope = Math.min(1, t / 0.003) * Math.exp(-t / 0.09) * Math.max(0, 1 - t / BOOM_SECONDS);
          data[i] = (data[i] * 0.65 + Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t / 0.1)))) * 0.6) * envelope;
        }
        this.boom.copyToChannel(data, 0);
      }
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = this.boom;
      gain.gain.value = this.preferences.volume * BOOM_GAIN;
      source.connect(gain).connect(this.output!.input);
      this.booms.set(source, gain);
      source.onended = () => this.releaseBoom(source);
      source.start();
    }
  }

  private releaseBoom(source: AudioBufferSourceNode): void {
    source.onended = null;
    source.disconnect();
    this.booms.get(source)?.disconnect();
    this.booms.delete(source);
  }

  private suspend(): void {
    this.allowed = false;
    this.pending = 0;
    this.pendingFx = [];
    for (const source of [...this.fxVoices.keys()]) { source.stop(); this.releaseVoice(source); }
    this.stopLoops();
    for (const [source, gain] of this.booms) {
      gain.gain.cancelScheduledValues(this.context!.currentTime);
      gain.gain.setValueAtTime(0, this.context!.currentTime);
      source.stop();
      this.releaseBoom(source);
    }
    this.fire.setAllowed(false);
  }

  pause(): void {
    this.lastProgress = -Infinity;
    this.suspend();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.suspend();
    this.closeTap();
    this.listener = null;
    this.fire.dispose();
    this.output?.input.disconnect();
    this.output?.shaper.disconnect();
    this.output = null;
    this.context = null;
    this.boom = null;
    this.fxBuffers.clear();
  }
}

/** Reversible observation of the public UI entry points; no core edits. */
export function attachStudioAudio(core: Pick<FlameEngine, 'setToolInput' | 'setPaused' | 'isPaused' | 'stop' | 'onMetrics'>, audio: StudioAudioAdapter,
  now: () => number = () => performance.now()): () => void {
  const originalInput = core.setToolInput;
  const originalStop = core.stop;
  const originalPaused = core.setPaused;
  const input = (aim: ToolAim | null) => { originalInput.call(core, aim); audio.toolInput(aim); };
  const stop = () => { audio.pause(); originalStop.call(core); };
  const setPaused = (paused: boolean) => { originalPaused.call(core, paused); if (core.isPaused) audio.pause(); };
  core.setToolInput = input;
  core.stop = stop;
  core.setPaused = setPaused;
  const unsubscribe = core.onMetrics((metrics) => {
    if (core.isPaused) audio.pause();
    else audio.sample(metrics, now());
  });
  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    unsubscribe();
    if (core.setToolInput === input) core.setToolInput = originalInput;
    if (core.stop === stop) core.stop = originalStop;
    if (core.setPaused === setPaused) core.setPaused = originalPaused;
    audio.pause();
  };
}
