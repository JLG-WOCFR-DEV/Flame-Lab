export const VARIATION_LAB_SCHEMA_VERSION = 1 as const;
export const VARIATION_LAB_METHOD = 'fixed-seed-camera-time-parameter-variations-v1' as const;

export interface VariationParameter {
  key: string;
  minimum: number;
  maximum: number;
}

export interface ParameterVariation {
  id: string;
  index: number;
  overrides: Record<string, number>;
}

export interface ParameterVariationManifest {
  schemaVersion: typeof VARIATION_LAB_SCHEMA_VERSION;
  method: typeof VARIATION_LAB_METHOD;
  seed: number;
  simulationTime: number;
  camera: {
    position: readonly [number, number, number];
    quaternion: readonly [number, number, number, number];
    fov: number;
  };
  parameters: VariationParameter[];
  variations: ParameterVariation[];
}

export interface ParameterVariationManifestInput {
  seed?: number;
  count?: number;
  simulationTime: number;
  camera: ParameterVariationManifest['camera'];
  parameters: readonly VariationParameter[];
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function shuffledStrata(count: number, random: () => number): number[] {
  const values = Array.from({ length: count }, (_, index) => index);
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [values[index], values[target]] = [values[target], values[index]];
  }
  return values;
}

export function createParameterVariationManifest(
  input: ParameterVariationManifestInput,
): ParameterVariationManifest {
  const seed = Math.round(Number.isFinite(input.seed) ? Number(input.seed) : 0x464c414d) >>> 0;
  const count = Math.round(Math.min(64, Math.max(1, Number(input.count) || 8)));
  const random = mulberry32(seed);
  const parameters = input.parameters.map((parameter) => ({
    key: parameter.key,
    minimum: Math.min(parameter.minimum, parameter.maximum),
    maximum: Math.max(parameter.minimum, parameter.maximum),
  }));
  const strata = parameters.map(() => shuffledStrata(count, random));
  const variations = Array.from({ length: count }, (_, index) => {
    const overrides: Record<string, number> = {};
    parameters.forEach((parameter, parameterIndex) => {
      const unit = (strata[parameterIndex][index] + 0.5) / count;
      overrides[parameter.key] = parameter.minimum
        + (parameter.maximum - parameter.minimum) * unit;
    });
    return {
      id: `variation-${String(index + 1).padStart(2, '0')}`,
      index,
      overrides,
    };
  });
  return {
    schemaVersion: VARIATION_LAB_SCHEMA_VERSION,
    method: VARIATION_LAB_METHOD,
    seed,
    simulationTime: Math.max(0, Number(input.simulationTime) || 0),
    camera: {
      position: [...input.camera.position],
      quaternion: [...input.camera.quaternion],
      fov: input.camera.fov,
    },
    parameters,
    variations,
  };
}
