/**
 * C249: the air and the fuel a fire is given, from published measurements (journal C249).
 * Processor only: factors on values already sent to the kernels. In ordinary air, without
 * wind, every factor is exactly 1 and the historical values are sent.
 * Visual effect: the laws give the ratios between two fires, not a calibrated fire.
 */

/** Oxygen of ordinary air, in percent of the volume. */
export const AIR_OXYGEN = 21;
/** Below this, hydrocarbons no longer burn; wood stops flaming sooner (Rasbash & Langford: 13.2 to 19 %). */
export const OXYGEN_LIMIT = 11;
export const WOOD_OXYGEN_LIMIT = 14;
/** The measured line stops at 21 %: beyond, it is prolonged and held here. */
export const RATE_MAX = 2;

/**
 * Temperature rise of the flame against that in ordinary air, by oxygen (%): adiabatic flame of
 * propane at constant pressure, chemical equilibrium (Cantera 3, GRI-Mech 3.0, 298 K, 1 atm).
 */
export const FLAME_RISE: readonly (readonly [number, number])[] = [
  [11, 0.643], [13, 0.734], [15, 0.816], [16, 0.853], [17, 0.888], [18, 0.92], [19, 0.949], [21, 1],
  [23, 1.043], [25, 1.08], [30, 1.15], [35, 1.201], [40, 1.24], [100, 1.421],
];

export interface AirParams { readonly oxygen: number; readonly pressure: number; readonly oxygenLimit: number }
/** Factors: gas given by the fuel, heat of the reaction, its speed, soot. */
export interface AirEffect { readonly gas: number; readonly heat: number; readonly speed: number; readonly soot: number }
export const ORDINARY_AIR: AirEffect = Object.freeze({ gas: 1, heat: 1, speed: 1, soot: 1 });

export function flameRise(oxygen: number): number {
  const table = FLAME_RISE;
  if (oxygen <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i += 1) {
    const [x0, y0] = table[i - 1], [x1, y1] = table[i];
    if (oxygen <= x1) return y0 + (y1 - y0) * (oxygen - x0) / (x1 - x0);
  }
  return table[table.length - 1][1];
}

/** Share of the ordinary burning rate: 0.1·O₂ − 1.1 (Peatross & Beyler 1997, fig. 4), out below the limit of the fuel. */
export function oxygenRate(oxygen: number, limit: number): number {
  const alight = Math.min(1, Math.max(0, (oxygen - limit) / 0.5));
  return alight * Math.min(RATE_MAX, Math.max(0, 0.1 * oxygen - 1.1));
}

/**
 * Height of the flame above a bed of diameter D (m) for a heat release Q (kW): Heskestad, in the form that keeps the
 * air. The air a flame must draw in grows as 21/O₂ and as the gas thins: L = 0.235·Q^0.4·(21/O₂)^0.6·p^−0.4 − 1.02·D.
 */
export function flameHeight(Q: number, D: number, oxygen = AIR_OXYGEN, pressure = 1): number {
  return 0.235 * Q ** 0.4 * (AIR_OXYGEN / oxygen) ** 0.6 * pressure ** -0.4 - 1.02 * D;
}

/** Tilt (degrees from the vertical) of a bed fire in a wind (m/s): American Gas Association, `burning` in kg/s/m². */
export function windTilt(wind: number, burning: number, D: number): number {
  const star = Math.abs(wind) / Math.cbrt(9.81 * burning * D / 1.2);
  return star > 1 ? Math.acos(1 / Math.sqrt(star)) * 180 / Math.PI : 0;
}

export function airEffect({ oxygen, pressure, oxygenLimit }: AirParams): AirEffect {
  if (oxygen === AIR_OXYGEN && pressure === 1) return ORDINARY_AIR;
  return {
    // Thin air: burning rate as p^1.3, smoke opacity ÷2.2 from 970 to 710 mbar, so soot as p^1.2 (Wieser 1997).
    gas: oxygenRate(oxygen, oxygenLimit) * pressure ** 1.3,
    heat: flameRise(oxygen),
    // Slower where a flame must reach further for its air; the exponent is set on the bench (c249-lois.mjs).
    speed: (oxygen / AIR_OXYGEN) ** 0.6 * pressure ** 0.4,
    soot: pressure ** 1.2,
  };
}

/**
 * Wind mixes the air in. Gas crosses the flame in a time that shrinks as 1/wind: every rate must grow in proportion
 * of the wind, or the flame would only be stretched. `level` is that of windFeed.ts, w / (w + 3).
 */
export function windMixing(level: number, windMix: number): { readonly rate: number; readonly cooling: number; readonly turbulence: number; readonly vorticity: number } {
  const extra = Math.max(0, windMix) * level / Math.max(0.05, 1 - level);
  return { rate: 1 + extra, cooling: 1 + 0.4 * extra, turbulence: 1 + 1.5 * extra, vorticity: 1 + 0.5 * extra };
}
