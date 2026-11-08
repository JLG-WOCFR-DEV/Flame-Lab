/**
 * C62 show scores: effects written on musical beats, as plain data carried by
 * a recipe. No DOM, no GPU, no clock. All effects are visual: neither the
 * cadence, nor a trajectory, nor an extinction validates real pyrotechnic
 * behaviour.
 *
 * C63 adds moving effects (bolas, lance) and a lead per effect: the player
 * commands an effect early so that its measured visible response lands on the
 * written beat. Leads are measured at grid M with the festival combustion only.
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
  /** Bolas spin, turns per second: 4 turns/s on a 0.6 m arm is 15 m/s. */
  maxTurns: 4,
  /** Lance sweep, half amplitude in degrees. */
  maxSweep: 90,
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
  /**
   * C63: replaces part of the effect's lead, in seconds. A voice released on a
   * cut takes the cut's lead as its fall: both were measured together.
   */
  readonly lead?: Partial<ShowLead>;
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

/** Plane a bolas turns in: two world axes. 'xy' faces the festival camera. */
export type ShowPlane = 'xy' | 'xz' | 'yz';

/**
 * Two fuel heads on opposite ends of an invisible arm, turning about a hub.
 * The angle is a closed form of the step: spin ramps linearly from `turns` to
 * `turnsEnd` over the held part, then keeps `turnsEnd` during the release.
 * Each head is a capsule from its position one step earlier to its current
 * one, so a fast head leaves a continuous arc (`swept: false` gives spheres,
 * for comparison only). Two brush slots.
 */
export interface ShowBolasCue extends ShowCueBase {
  readonly effect: 'bolas';
  /** Hub, world. */
  readonly at: Vec3;
  readonly plane: ShowPlane;
  /** Hub to head, world. */
  readonly reach: number;
  readonly radius: number;
  readonly softness: number;
  readonly fuelRate: number;
  readonly heat: number;
  readonly flicker?: number;
  /** Turns per second at the start; negative turns the other way. */
  readonly turns: number;
  /** Turns per second at the end of the held part; default `turns`. */
  readonly turnsEnd?: number;
  /** Starting angle, in turns. */
  readonly phase?: number;
  /** Share of the head speed given to the fuel as a tangent target velocity, 0…1. */
  readonly follow?: number;
  readonly velocityResponse?: number;
  readonly swept?: boolean;
}

/**
 * Jet from a fixed nozzle, a fuel capsule like the Lance recipe nozzle. The aim
 * swings left and right about the camera axis (world z) as a sine of the step:
 * `sweep` degrees each side, one cycle every `sweepBeats`.
 */
export interface ShowLanceCue extends ShowCueBase {
  readonly effect: 'lance';
  /** Nozzle back end, world. */
  readonly at: Vec3;
  /** Aim at the middle of the sweep; must not be along z. */
  readonly direction: Vec3;
  /** Nozzle length, world. */
  readonly length: number;
  readonly radius: number;
  readonly softness: number;
  readonly fuelRate: number;
  readonly heat: number;
  readonly speed: number;
  readonly velocityResponse: number;
  readonly flicker?: number;
  readonly sweep?: number;
  readonly sweepBeats?: number;
  /** In cycles. */
  readonly sweepPhase?: number;
}

export type ShowCue = ShowFlameCue | ShowGustCue | ShowCutCue | ShowBolasCue | ShowLanceCue;
export type ShowEffect = ShowCue['effect'];

/** Brush slots one cue holds while it plays. */
export const cueBrushCount = (cue: ShowCue): number => (cue.effect === 'bolas' ? 2 : 1);

/**
 * C63 leads, in seconds of simulated time, measured by
 * scripts/refonte/c63-show-delays.mjs (journal C63): `rise` is the delay from
 * the command to half the peak response, `fall` from the release command to
 * half the peak again. The player starts a cue `rise` early and releases it
 * `fall` early. A cut darkens: its `rise` is the delay to half the light lost.
 * A gust is not luminous and keeps no lead. Valid for grid M and the festival
 * combustion only.
 */
export interface ShowLead {
  readonly rise: number;
  readonly fall: number;
}

export const SHOW_LEADS: Readonly<Record<ShowEffect, ShowLead>> = {
  flame: { rise: 0.235, fall: 0.175 },
  gust: { rise: 0, fall: 0 },
  cut: { rise: 0.048, fall: 0 },
  bolas: { rise: 0.318, fall: 0.249 },
  lance: { rise: 0.149, fall: 0.119 },
};

const NO_LEAD: ShowLead = { rise: 0, fall: 0 };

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
  /** Apply SHOW_LEADS; default true. False plays the commands as written (delay probes). */
  readonly lead?: boolean;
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

/** Lead the player applies to a cue of `score`. */
export function cueLead(cue: Pick<ShowCue, 'effect' | 'lead'>, score: Pick<ShowScore, 'lead'>): ShowLead {
  if (score.lead === false) return NO_LEAD;
  const lead = SHOW_LEADS[cue.effect] ?? NO_LEAD;
  return cue.lead ? { rise: cue.lead.rise ?? lead.rise, fall: cue.lead.fall ?? lead.fall } : lead;
}

/** Steps of a cue, commanded `lead` early. `start` can be negative: the score refuses it. */
export function cueSteps(cue: ShowCue, bpm: number, dt: number, lead: ShowLead = NO_LEAD): ShowCueSteps {
  const seconds = beatSeconds(bpm);
  const start = Math.round(cue.beat * seconds / dt) - Math.round(lead.rise / dt);
  const holdEnd = Math.max(start + 1, Math.round((cue.beat + cue.beats) * seconds / dt) - Math.round(lead.fall / dt));
  return { start, holdEnd, stop: holdEnd + Math.round((cue.release ?? SHOW_DEFAULT_RELEASE) / dt) };
}

/** World axes of a bolas plane. */
export const PLANE_AXES: Readonly<Record<ShowPlane, readonly [Vec3, Vec3]>> = {
  xy: [[1, 0, 0], [0, 1, 0]],
  xz: [[1, 0, 0], [0, 0, 1]],
  yz: [[0, 1, 0], [0, 0, 1]],
};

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

/** Every point within `reach` of `centre` along `axes` stays in the domain. */
function reachInside(centre: Vec3, reach: number, axes: readonly Vec3[], domain: ShowDomain, label: string): void {
  for (const axis of axes) {
    for (const sign of [-1, 1]) {
      inside([centre[0] + sign * reach * axis[0], centre[1] + sign * reach * axis[1], centre[2] + sign * reach * axis[2]], domain, label);
    }
  }
}

const unit = (value: unknown, label: string) => {
  if (value !== undefined && (finite(value, label) < 0 || (value as number) > 1)) fail(`${label} hors de 0 à 1.`);
};

function checkCue(cue: ShowCue, index: number, score: ShowScore, domain: ShowDomain): void {
  const label = `repère ${index + 1}`;
  if (cue === null || typeof cue !== 'object') fail(`${label} n'est pas un objet.`);
  if (typeof cue.voice !== 'string' || cue.voice.length === 0) fail(`${label} sans voix.`);
  notNegative(cue.beat, `${label}, temps de départ`);
  positive(cue.beats, `${label}, durée`);
  checkEnvelope(cue.attack, `${label}, attaque`);
  checkEnvelope(cue.release, `${label}, relâche`);
  if (cue.lead !== undefined) {
    if (cue.lead === null || typeof cue.lead !== 'object') fail(`${label}, avance invalide.`);
    checkEnvelope(cue.lead.rise, `${label}, avance de montée`);
    checkEnvelope(cue.lead.fall, `${label}, avance de chute`);
  }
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
      unit(cue.flicker, `${label}, scintillement`);
      break;
    case 'bolas': {
      const axes = PLANE_AXES[cue.plane];
      if (!axes) fail(`${label}, plan inconnu.`);
      positive(cue.reach, `${label}, bras`);
      positive(cue.radius, `${label}, rayon`);
      notNegative(cue.fuelRate, `${label}, débit`);
      notNegative(cue.heat, `${label}, chaleur`);
      unit(cue.flicker, `${label}, scintillement`);
      unit(cue.follow, `${label}, entraînement`);
      if (cue.velocityResponse !== undefined) notNegative(cue.velocityResponse, `${label}, réponse`);
      if (cue.phase !== undefined) finite(cue.phase, `${label}, phase`);
      for (const [value, name] of [[cue.turns, 'rotation'], [cue.turnsEnd ?? cue.turns, 'rotation finale']] as const) {
        if (Math.abs(finite(value, `${label}, ${name}`)) > SHOW_LIMITS.maxTurns) fail(`${label}, ${name} au-delà de ${SHOW_LIMITS.maxTurns} tours/s.`);
      }
      reachInside(at, cue.reach, axes, domain, `${label}, tête`);
      break;
    }
    case 'lance': {
      const [x, y] = vector(cue.direction, `${label}, direction`);
      if (Math.hypot(x, y) < 1e-6) fail(`${label}, visée le long de l'axe de la caméra.`);
      positive(cue.length, `${label}, longueur`);
      positive(cue.radius, `${label}, rayon`);
      notNegative(cue.fuelRate, `${label}, débit`);
      notNegative(cue.heat, `${label}, chaleur`);
      notNegative(cue.speed, `${label}, vitesse`);
      notNegative(cue.velocityResponse, `${label}, réponse`);
      unit(cue.flicker, `${label}, scintillement`);
      const sweep = cue.sweep === undefined ? 0 : notNegative(cue.sweep, `${label}, balayage`);
      if (sweep > SHOW_LIMITS.maxSweep) fail(`${label}, balayage au-delà de ${SHOW_LIMITS.maxSweep}°.`);
      if (sweep > 0) positive(cue.sweepBeats, `${label}, période du balayage`);
      if (cue.sweepPhase !== undefined) finite(cue.sweepPhase, `${label}, phase du balayage`);
      // Nozzle tip over the whole sweep: the arc ends and every axis it crosses.
      const aim = Math.atan2(y, x), half = sweep * Math.PI / 180, flat = Math.hypot(x, y), z = cue.direction[2];
      const norm = Math.hypot(flat, z), angles = [aim - half, aim + half];
      for (let quarter = Math.ceil((aim - half) / (Math.PI / 2)); quarter * Math.PI / 2 <= aim + half; quarter += 1) angles.push(quarter * Math.PI / 2);
      for (const angle of angles) {
        const reach = cue.length / norm;
        inside([at[0] + reach * flat * Math.cos(angle), at[1] + reach * flat * Math.sin(angle), at[2] + reach * z], domain, `${label}, buse`);
      }
      break;
    }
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
  const spans = score.cues.map((cue) => ({ voice: cue.voice, slots: cueBrushCount(cue), ...cueSteps(cue, bpm, dt, cueLead(cue, score)) }));
  const byVoice = new Map<string, { start: number; stop: number }[]>();
  for (const span of spans) {
    if (span.start < 0) fail(`la voix ${span.voice} démarre avant la partition avec son avance.`);
    if (span.stop > total) fail(`la voix ${span.voice} se relâche après la partition.`);
    const list = byVoice.get(span.voice) ?? [];
    if (list.some((other) => span.start < other.stop && other.start < span.stop)) fail(`la voix ${span.voice} joue deux repères à la fois.`);
    list.push(span);
    byVoice.set(span.voice, list);
  }
  // Leads included: the slots are counted on the steps the player really uses.
  const edges = spans.flatMap((span) => [[span.start, span.slots], [span.stop, -span.slots]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0;
  for (const [, change] of edges) {
    active += change;
    if (active > room) fail(`${active} brosses en même temps pour ${room} places.`);
  }
  return score;
}
