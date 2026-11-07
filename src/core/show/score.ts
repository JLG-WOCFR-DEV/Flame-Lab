/**
 * C62 show scores: effects written on musical beats, as plain data carried by
 * a recipe. No DOM, no GPU, no clock. All effects are visual: neither the
 * cadence nor an extinction validates real pyrotechnic behaviour.
 *
 * validateScore() throws in French before any GPU allocation. Polyphony is
 * checked statically: going over the free brush slots is a score error, never
 * a silent truncation. Times become whole simulated steps, so a score played
 * twice lands on the same steps.
 */
import type { Vec3 } from '../sim/emitters.ts';

export const SHOW_SCORE_VERSION = 1;

export const SHOW_LIMITS = {
  minBpm: 40,
  maxBpm: 200,
  maxBeatsPerBar: 16,
  maxSeconds: 300,
  maxCues: 256,
  maxTableaux: 32,
  maxEnvelopeSeconds: 5,
} as const;

/** Same ramps as the continuous tools. */
export const SHOW_DEFAULT_ATTACK = 0.08;
export const SHOW_DEFAULT_RELEASE = 0.16;

interface ShowCueBase {
  /** One voice plays one cue at a time. */
  readonly voice: string;
  /** Start, in beats from the top of the score. */
  readonly beat: number;
  /** Held length in beats, before the release. */
  readonly beats: number;
  /** Ramp up and down, in seconds of simulated time. */
  readonly attack?: number;
  readonly release?: number;
}

/** Fixed fuel source. */
export interface ShowFlameCue extends ShowCueBase {
  readonly effect: 'flame';
  readonly at: Vec3;
  readonly radius: number;
  readonly softness: number;
  readonly fuelRate: number;
  readonly heat: number;
  readonly speed?: number;
  readonly velocityResponse?: number;
  readonly flicker?: number;
}

/** Wind gust, a `force` brush. */
export interface ShowGustCue extends ShowCueBase {
  readonly effect: 'gust';
  readonly at: Vec3;
  readonly radius: number;
  readonly softness: number;
  readonly direction: Vec3;
  readonly strength: number;
}

/** Cut to black, a `quench` box. */
export interface ShowCutCue extends ShowCueBase {
  readonly effect: 'cut';
  readonly at: Vec3;
  readonly halfExtents: Vec3;
  readonly softness: number;
  readonly strength: number;
}

export type ShowCue = ShowFlameCue | ShowGustCue | ShowCutCue;

export interface ShowTableau {
  readonly id: string;
  readonly label: string;
  /** Start, in beats. The first tableau starts at beat 0. */
  readonly beat: number;
}

export interface ShowScore {
  readonly version: number;
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Length of the score, in beats. */
  readonly beats: number;
  readonly tableaux: readonly ShowTableau[];
  readonly cues: readonly ShowCue[];
}

/** World box a score must stay in, same frame as the recipe brushes. */
export interface ShowDomain {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** The recipe box: centred on the origin at floor level. */
export function showDomain(worldSize: Vec3): ShowDomain {
  return {
    min: [-worldSize[0] / 2, 0, -worldSize[2] / 2],
    max: [worldSize[0] / 2, worldSize[1], worldSize[2] / 2],
  };
}

/** One cue in whole simulated steps: active on start <= step < stop. */
export interface ShowCueSteps {
  readonly start: number;
  readonly holdEnd: number;
  readonly stop: number;
}

export const beatSeconds = (bpm: number): number => 60 / bpm;

export function cueSteps(cue: ShowCue, bpm: number, dt: number): ShowCueSteps {
  const seconds = beatSeconds(bpm);
  const start = Math.round(cue.beat * seconds / dt);
  const holdEnd = Math.max(start + 1, Math.round((cue.beat + cue.beats) * seconds / dt));
  return { start, holdEnd, stop: holdEnd + Math.round((cue.release ?? SHOW_DEFAULT_RELEASE) / dt) };
}

export const scoreSteps = (score: ShowScore, dt: number): number => Math.round(score.beats * beatSeconds(score.bpm) / dt);

function fail(message: string): never {
  throw new RangeError(`Partition invalide : ${message}`);
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} doit être un nombre fini.`);
  return value;
}

function positive(value: unknown, label: string): number {
  if (finite(value, label) <= 0) fail(`${label} doit être strictement positif.`);
  return value as number;
}

function notNegative(value: unknown, label: string): number {
  if (finite(value, label) < 0) fail(`${label} ne peut pas être négatif.`);
  return value as number;
}

function vector(value: unknown, label: string): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) fail(`${label} doit avoir trois composantes.`);
  value.forEach((component, index) => finite(component, `${label}[${index}]`));
  return value as unknown as Vec3;
}

function inside(point: Vec3, domain: ShowDomain, label: string): void {
  for (let axis = 0; axis < 3; axis += 1) {
    if (point[axis] < domain.min[axis] || point[axis] > domain.max[axis]) fail(`${label} sort du domaine.`);
  }
}

function checkEnvelope(value: unknown, label: string): void {
  if (value === undefined) return;
  if (notNegative(value, label) > SHOW_LIMITS.maxEnvelopeSeconds) fail(`${label} dépasse ${SHOW_LIMITS.maxEnvelopeSeconds} s.`);
}

function checkCue(cue: ShowCue, index: number, score: ShowScore, domain: ShowDomain): void {
  const label = `repère ${index + 1}`;
  if (cue === null || typeof cue !== 'object') fail(`${label} n'est pas un objet.`);
  if (typeof cue.voice !== 'string' || cue.voice.length === 0) fail(`${label} sans voix.`);
  notNegative(cue.beat, `${label}, temps de départ`);
  positive(cue.beats, `${label}, durée`);
  checkEnvelope(cue.attack, `${label}, attaque`);
  checkEnvelope(cue.release, `${label}, relâche`);
  const at = vector(cue.at, `${label}, position`);
  inside(at, domain, `${label}, position`);
  positive(cue.softness, `${label}, bord`);
  switch (cue.effect) {
    case 'flame':
      positive(cue.radius, `${label}, rayon`);
      notNegative(cue.fuelRate, `${label}, débit`);
      notNegative(cue.heat, `${label}, chaleur`);
      if (cue.speed !== undefined) notNegative(cue.speed, `${label}, vitesse`);
      if (cue.velocityResponse !== undefined) notNegative(cue.velocityResponse, `${label}, réponse`);
      if (cue.flicker !== undefined && (finite(cue.flicker, `${label}, scintillement`) < 0 || cue.flicker > 1)) fail(`${label}, scintillement hors de 0 à 1.`);
      break;
    case 'gust': {
      positive(cue.radius, `${label}, rayon`);
      notNegative(cue.strength, `${label}, force`);
      const [x, y, z] = vector(cue.direction, `${label}, direction`);
      if (Math.hypot(x, y, z) < 1e-9) fail(`${label}, direction nulle.`);
      break;
    }
    case 'cut':
      notNegative(cue.strength, `${label}, force`);
      vector(cue.halfExtents, `${label}, demi-tailles`).forEach((extent, axis) => positive(extent, `${label}, demi-taille ${axis}`));
      break;
    default:
      fail(`${label}, effet inconnu.`);
  }
  if (cue.beat + cue.beats > score.beats) fail(`${label} finit après la partition.`);
}

/** Checks everything a player relies on. Returns the score for chaining. */
export function validateScore(score: ShowScore, domain: ShowDomain, room: number, dt: number): ShowScore {
  if (score === null || typeof score !== 'object') fail("ce n'est pas un objet.");
  if (score.version !== SHOW_SCORE_VERSION) fail(`version ${String(score.version)} inconnue.`);
  const bpm = finite(score.bpm, 'tempo');
  if (bpm < SHOW_LIMITS.minBpm || bpm > SHOW_LIMITS.maxBpm) fail(`tempo hors de ${SHOW_LIMITS.minBpm} à ${SHOW_LIMITS.maxBpm}.`);
  if (!Number.isInteger(score.beatsPerBar) || score.beatsPerBar < 1 || score.beatsPerBar > SHOW_LIMITS.maxBeatsPerBar) fail('mesure invalide.');
  const beats = positive(score.beats, 'longueur');
  if (beats * beatSeconds(bpm) > SHOW_LIMITS.maxSeconds) fail(`plus de ${SHOW_LIMITS.maxSeconds} s.`);

  if (!Array.isArray(score.tableaux) || score.tableaux.length === 0) fail('aucun tableau.');
  if (score.tableaux.length > SHOW_LIMITS.maxTableaux) fail(`plus de ${SHOW_LIMITS.maxTableaux} tableaux.`);
  const tableauIds = new Set<string>();
  score.tableaux.forEach((tableau, index) => {
    if (typeof tableau.id !== 'string' || tableau.id.length === 0 || typeof tableau.label !== 'string') fail(`tableau ${index + 1} sans nom.`);
    if (tableauIds.has(tableau.id)) fail(`tableau ${tableau.id} en double.`);
    tableauIds.add(tableau.id);
    notNegative(tableau.beat, `tableau ${tableau.id}, temps de départ`);
    if (index === 0 ? tableau.beat !== 0 : tableau.beat <= score.tableaux[index - 1].beat) fail('tableaux hors de leur ordre.');
    if (tableau.beat >= beats) fail(`tableau ${tableau.id} après la partition.`);
  });

  if (!Array.isArray(score.cues) || score.cues.length === 0) fail('aucun repère.');
  if (score.cues.length > SHOW_LIMITS.maxCues) fail(`plus de ${SHOW_LIMITS.maxCues} repères.`);
  score.cues.forEach((cue, index) => checkCue(cue, index, score, domain));

  const total = scoreSteps(score, dt);
  const spans = score.cues.map((cue) => ({ voice: cue.voice, ...cueSteps(cue, bpm, dt) }));
  const byVoice = new Map<string, { start: number; stop: number }[]>();
  for (const span of spans) {
    if (span.stop > total) fail(`la voix ${span.voice} se relâche après la partition.`);
    const list = byVoice.get(span.voice) ?? [];
    if (list.some((other) => span.start < other.stop && other.start < span.stop)) fail(`la voix ${span.voice} joue deux repères à la fois.`);
    list.push(span);
    byVoice.set(span.voice, list);
  }
  const edges = spans.flatMap((span) => [[span.start, 1], [span.stop, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0;
  for (const [, change] of edges) {
    active += change;
    if (active > room) fail(`${active} brosses en même temps pour ${room} places.`);
  }
  return score;
}
